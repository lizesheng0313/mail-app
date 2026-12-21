use crate::workflow_files::BrowserDownload;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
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
    pub(crate) owner: String,
    pub(crate) session: String,
    pub(crate) start: bool,
    pub(crate) action: String,
    pub(crate) parameters: Value,
    #[serde(default)]
    display: Option<String>,
    #[serde(default)]
    task_id: String,
    #[serde(default)]
    pub(crate) expires_at: u64,
}

fn channel_for(value: &str) -> Result<&'static str, String> {
    let normalized = value.trim().to_ascii_lowercase();
    match normalized.split_whitespace().last().unwrap_or("") {
        "com.google.chrome" | "google-chrome.desktop" | "chromehtml" => Ok("chrome"),
        "com.microsoft.edgemac" | "microsoft-edge.desktop" | "msedgehtm" => Ok("msedge"),
        v if v.starts_with("chromehtml.") => Ok("chrome"),
        _ => Err("当前默认浏览器不受支持，支持 Chrome 和 Edge".into()),
    }
}

pub(crate) async fn default_channel() -> Result<&'static str, String> {
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut cmd = Command::new("/usr/bin/osascript");
        cmd.args(["-l", "JavaScript", "-e",
            r#"ObjC.import("AppKit"); const a=$.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("https://example.com/")); $.NSBundle.bundleWithURL(a).bundleIdentifier.js"#]);
        cmd
    };
    #[cfg(windows)]
    let mut cmd =
        {
            let system = std::env::var_os("SystemRoot").ok_or("无法识别系统默认浏览器")?;
            let mut cmd = Command::new(std::path::PathBuf::from(system).join("System32/reg.exe"));
            cmd.creation_flags(0x08000000).args(["query",
            r"HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
            "/v", "ProgId"]);
            cmd
        };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut cmd = {
        let mut cmd = Command::new("/usr/bin/xdg-settings");
        cmd.args(["get", "default-web-browser"]);
        cmd
    };
    let output = timeout(Duration::from_secs(6), cmd.kill_on_drop(true).output())
        .await
        .map_err(|_| "浏览器检测超时")?
        .map_err(|_| "无法识别系统默认浏览器")?;
    if !output.status.success() {
        return Err("无法识别系统默认浏览器".into());
    }
    channel_for(&String::from_utf8_lossy(&output.stdout))
}

#[tauri::command]
pub async fn workflow_browser_status(display: Option<String>) -> Result<String, String> {
    if display.as_deref().unwrap_or("embedded") == "embedded" {
        return Ok("WebView".into());
    }
    if display.as_deref() != Some("external") {
        return Err("浏览器打开方式无效".into());
    }
    Ok(if default_channel().await? == "chrome" {
        "Chrome"
    } else {
        "Edge"
    }
    .into())
}

async fn prepare_driver(app: AppHandle) -> Result<Command, String> {
    let channel = default_channel().await?;
    let script = app
        .path()
        .resource_dir()
        .map_err(|_| "浏览器组件不存在")?
        .join("browser/worker.cjs");
    if !script.is_file() {
        return Err("浏览器脚本不存在，请更新桌面端".into());
    }
    // The installation may finish and be reused even if this particular task is cancelled.
    let root = tokio::spawn(crate::browser_component::ensure(app))
        .await
        .map_err(|_| "浏览器组件准备失败")??;
    let mut cmd = Command::new(root.join(if cfg!(windows) { "node.exe" } else { "node" }));
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.arg(script)
        .arg(channel)
        .arg(root.join("package"))
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .env_remove("DEBUG")
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

async fn worker(
    app: AppHandle,
    expires_at: u64,
    mut jobs: mpsc::Receiver<Job>,
    mut stop: oneshot::Receiver<()>,
) {
    let remaining = expires_at.saturating_sub(chrono::Utc::now().timestamp_millis() as u64);
    let result = tokio::select! {
        biased;
        _ = &mut stop => return,
        _ = tokio::time::sleep(Duration::from_millis(remaining)) => Err("浏览器任务已过期".into()),
        result = prepare_driver(app) => result,
    };
    let started =
        result.and_then(|mut cmd| cmd.spawn().map_err(|_| "浏览器组件启动失败".to_string()));
    let mut child = match started {
        Ok(child) => child,
        Err(error) => {
            if let Some((_, reply)) = jobs.recv().await {
                let _ = reply.send(Err(error));
            }
            return;
        }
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
    app: AppHandle,
    step: Step,
) -> Result<oneshot::Receiver<Answer>, String> {
    if step.owner.is_empty()
        || step.owner.len() > 512
        || step.session.len() != 32
        || !step.session.bytes().all(|b| b.is_ascii_hexdigit())
        || step.expires_at <= chrono::Utc::now().timestamp_millis() as u64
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
        tauri::async_runtime::spawn(worker(app, step.expires_at, receiver, stop));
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
    caller: tauri::WebviewWindow,
    mut request: Step,
) -> Answer {
    if caller.label() != "main" {
        return Err("网页无权执行桌面工作流".into());
    }
    let key = (request.owner.clone(), request.session.clone());
    let external = state
        .0
        .lock()
        .map_err(|_| "浏览器会话不可用")?
        .contains_key(&key);
    let embedded = crate::workflow_webview::contains(&app, &request.owner, &request.session);
    let requested = request
        .display
        .as_deref()
        .or_else(|| request.parameters.get("display").and_then(Value::as_str));
    let mode = requested.unwrap_or(if external { "external" } else { "embedded" });
    if !["embedded", "external"].contains(&mode)
        || external && mode != "external"
        || embedded && mode != "embedded"
    {
        return Err("浏览器打开方式与本次会话不一致".into());
    }
    if mode == "embedded" {
        let download = if request.action == "download_file" {
            Some(BrowserDownload::authorize(
                &request.owner,
                &request.task_id,
                request.expires_at,
                &request.parameters,
            )?)
        } else {
            None
        };
        let mut result = crate::workflow_webview::execute(app.clone(), request).await?;
        if let Some(target) = download {
            if !crate::workflow_webview::contains(&app, &key.0, &key.1) {
                return Err("下载任务已停止".into());
            }
            return target.save(result["download"].take()).await;
        }
        return Ok(result);
    }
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
    let response = dispatch(&state, app, request)?;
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
pub fn close_workflow_browser(
    app: AppHandle,
    state: State<'_, Browsers>,
    caller: tauri::WebviewWindow,
    owner: String,
    session: String,
) {
    if caller.label() != "main" {
        return;
    }
    crate::workflow_webview::close(&app, &owner, &session);
    if let Ok(mut sessions) = state.0.lock() {
        sessions.remove(&(owner, session));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn supported_defaults_do_not_require_the_runtime() {
        for name in ["com.google.Chrome\n", "ProgId    REG_SZ    ChromeHTML.abc"] {
            assert_eq!(channel_for(name).unwrap(), "chrome");
        }
        for name in ["com.microsoft.edgemac", "ProgId    REG_SZ    MSEdgeHTM"] {
            assert_eq!(channel_for(name).unwrap(), "msedge");
        }
        assert!(channel_for("com.apple.Safari").is_err());
    }
}
