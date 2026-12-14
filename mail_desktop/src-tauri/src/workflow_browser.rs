use crate::workflow_files::BrowserDownload;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;

type Answer = Result<Value, String>;
type Job = (Vec<u8>, oneshot::Sender<Answer>);
type Key = (String, String);

struct Session {
    jobs: mpsc::Sender<Job>,
    _close: oneshot::Sender<()>,
}

#[derive(Default)]
pub struct Browsers(Mutex<HashMap<Key, Session>>);

#[derive(Deserialize)]
pub struct Step {
    owner: String,
    session: String,
    start: bool,
    action: String,
    parameters: Value,
    #[serde(default)]
    task_id: String,
    #[serde(default)]
    expires_at: u64,
}

fn driver(root: PathBuf) -> Command {
    let mut cmd = Command::new(root.join(if cfg!(windows) {
        "driver/node.exe"
    } else {
        "driver/node"
    }));
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.arg(root.join("worker.cjs"))
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .env_remove("DEBUG")
        .kill_on_drop(true);
    cmd
}

#[tauri::command]
pub async fn workflow_browser_status(app: AppHandle) -> Result<String, String> {
    let root = app
        .path()
        .resource_dir()
        .map_err(|_| "浏览器组件不存在")?
        .join("browser");
    let response = timeout(
        Duration::from_secs(8),
        driver(root).arg("--identify").output(),
    )
    .await
    .map_err(|_| "浏览器检测超时")?
    .map_err(|_| "浏览器组件不可用")?;
    match response.stdout.as_slice() {
        b"chrome" => Ok("Chrome".to_string()),
        b"msedge" => Ok("Edge".to_string()),
        _ => Err("当前默认浏览器不受支持".to_string()),
    }
}

async fn worker(root: PathBuf, mut jobs: mpsc::Receiver<Job>, mut stop: oneshot::Receiver<()>) {
    let Ok(mut child) = driver(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        if let Some((_, reply)) = jobs.recv().await {
            let _ = reply.send(Err("浏览器组件不可用，请更新桌面端".into()));
        }
        return;
    };
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap()).lines();
    let consume = async {
        while let Some((bytes, reply)) = jobs.recv().await {
            if input.write_all(&bytes).await.is_err() {
                break;
            }
            let Ok(Some(line)) = output.next_line().await else {
                break;
            };
            let result =
                serde_json::from_str::<Value>(&line).map_err(|_| "浏览器响应无效".to_string());
            if reply.send(result).is_err() {
                break;
            }
        }
    };
    tokio::select! {
        _ = consume => (),
        _ = &mut stop => (),
        _ = tokio::time::sleep(Duration::from_secs(320)) => (),
    }
    drop(input);
    if timeout(Duration::from_secs(3), child.wait()).await.is_err() {
        let _ = child.kill().await;
    }
}

fn dispatch(
    state: &Browsers,
    root: PathBuf,
    step: Step,
) -> Result<oneshot::Receiver<Answer>, String> {
    if step.owner.is_empty()
        || step.owner.len() > 512
        || step.session.len() != 32
        || !step.session.bytes().all(|b| b.is_ascii_hexdigit())
        || !step.parameters.is_object()
    {
        return Err("浏览器任务无效".into());
    }
    let mut bytes = serde_json::to_vec(&serde_json::json!({
        "action":step.action,"parameters":step.parameters
    }))
    .map_err(|_| "浏览器参数无效")?;
    if bytes.len() > 15 * 1024 * 1024 {
        return Err("浏览器任务过大".into());
    }
    bytes.push(b'\n');
    let mut sessions = state.0.lock().map_err(|_| "浏览器会话不可用")?;
    sessions.retain(|_, item| !item.jobs.is_closed());
    let key = (step.owner, step.session);
    if step.start {
        if sessions.contains_key(&key) {
            return Err("浏览器会话重复".into());
        }
        if sessions.len() >= 4 {
            return Err("本地浏览器正在忙".into());
        }
        let (jobs, receiver) = mpsc::channel(1);
        let (close, stop) = oneshot::channel();
        tauri::async_runtime::spawn(worker(root, receiver, stop));
        sessions.insert(
            key.clone(),
            Session {
                jobs,
                _close: close,
            },
        );
    }
    let (tx, rx) = oneshot::channel();
    let session = sessions.get(&key).ok_or("本地浏览器会话已关闭")?;
    session
        .jobs
        .try_send((bytes, tx))
        .map_err(|_| "浏览器任务已停止或正在执行")?;
    Ok(rx)
}

#[tauri::command]
pub async fn workflow_browser_step(
    app: AppHandle,
    state: State<'_, Browsers>,
    mut request: Step,
) -> Answer {
    let root = app
        .path()
        .resource_dir()
        .map_err(|_| "浏览器组件不存在")?
        .join("browser");
    let download = if request.action == "download_file" {
        let target = BrowserDownload::authorize(
            &request.owner,
            &request.task_id,
            request.expires_at,
            &request.parameters,
        )?;
        let key = (request.owner.clone(), request.session.clone());
        request.parameters = serde_json::json!({"selector": request.parameters["selector"]});
        Some((key, target))
    } else {
        None
    };
    let response = dispatch(&state, root, request)?;
    let mut result = response.await.map_err(|_| "本地浏览器会话已停止")??;
    if let Some((key, target)) = download {
        if result["success"] == true {
            if !state
                .0
                .lock()
                .map_err(|_| "浏览器会话不可用")?
                .contains_key(&key)
            {
                return Err("下载任务已停止".into());
            }
            return target.save(result["download"].take()).await;
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn close_workflow_browser(state: State<'_, Browsers>, owner: String, session: String) {
    if let Ok(mut sessions) = state.0.lock() {
        sessions.remove(&(owner, session));
    }
}
