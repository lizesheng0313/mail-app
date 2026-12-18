//! Fixed Microsoft binding controls over native CDP. No script/URL input or shared profile.
use futures::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, path::PathBuf, process::Stdio, sync::Mutex, time::Duration};
use tauri::State;
use tempfile::TempDir;
use tokio::{
    net::TcpStream,
    process::{Child, Command},
    sync::{mpsc, oneshot},
    time::{sleep, timeout, timeout_at, Instant},
};
use tokio_tungstenite::{connect_async, tungstenite::Message, MaybeTlsStream, WebSocketStream};

const TTL: u64 = 900_000;
const COMMAND_MS: u64 = 20_000;
type Answer = Result<Value, String>;
type Job = (Request, oneshot::Sender<Answer>);
type Key = (String, String);
struct Session {
    jobs: mpsc::Sender<Job>,
    _stop: oneshot::Sender<()>,
}
#[derive(Default)]
pub struct Bindings(Mutex<HashMap<Key, Session>>);
#[derive(Deserialize)]
pub struct Request {
    owner: String,
    session: String,
    start: bool,
    expires_at: u64,
    operation: String,
    #[serde(default)]
    selector: String,
    #[serde(default)]
    index: usize,
    #[serde(default)]
    text: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    url: String,
}
fn now() -> u64 {
    chrono::Utc::now().timestamp_millis() as u64
}
fn allowed(url: &str) -> bool {
    url::Url::parse(url)
        .map(|u| {
            u.scheme() == "https"
                && u.username().is_empty()
                && u.password().is_none()
                && u.port_or_known_default() == Some(443)
                && matches!(
                    u.host_str(),
                    Some(
                        "account.live.com"
                            | "login.live.com"
                            | "account.microsoft.com"
                            | "login.microsoftonline.com"
                    )
                )
        })
        .unwrap_or(false)
}
// A successful protocol response can still contain a navigation failure.
// Only fixed error codes may cross the desktop boundary.
fn navigation_receipt(result: &Value) -> Answer {
    if let Some(error) = result.get("errorText") {
        return Err(match error.as_str() {
            Some("net::ERR_TIMED_OUT" | "net::ERR_CONNECTION_TIMED_OUT") => "PAGE_OPEN_TIMEOUT",
            Some("net::ERR_NAME_NOT_RESOLVED") => "PAGE_DNS_FAILED",
            Some(reason) if reason.starts_with("net::ERR_CERT_") => "PAGE_CERT_FAILED",
            _ => "PAGE_OPEN_FAILED",
        }
        .into());
    }
    if result["isDownload"] == true || !result["frameId"].as_str().is_some_and(|s| !s.is_empty()) {
        return Err("PAGE_OPEN_FAILED".into());
    }
    Ok(json!({"success":true}))
}
fn executable(channel: &str) -> Result<PathBuf, String> {
    #[cfg(target_os = "macos")]
    let paths = if channel == "chrome" {
        vec![PathBuf::from(
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        )]
    } else {
        vec![PathBuf::from(
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        )]
    };
    #[cfg(windows)]
    let paths: Vec<PathBuf> = ["LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|root| {
            PathBuf::from(root).join(if channel == "chrome" {
                r"Google\Chrome\Application\chrome.exe"
            } else {
                r"Microsoft\Edge\Application\msedge.exe"
            })
        })
        .collect();
    #[cfg(not(any(windows, target_os = "macos")))]
    let paths = if channel == "chrome" {
        vec![
            PathBuf::from("/usr/bin/google-chrome"),
            PathBuf::from("/usr/bin/chromium"),
        ]
    } else {
        vec![PathBuf::from("/usr/bin/microsoft-edge")]
    };
    paths
        .into_iter()
        .find(|p| p.is_file())
        .ok_or("未找到本机 Chrome 或 Edge".into())
}
struct Driver {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
    child: Child,
    profile: TempDir,
    next: u64,
    main_frame: String,
}

async fn startup_phase<T>(
    deadline: Instant,
    phase: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    timeout_at(deadline, phase)
        .await
        .unwrap_or_else(|_| Err("BROWSER_START_TIMEOUT".into()))
}

impl Driver {
    async fn launch() -> Result<Self, String> {
        let deadline = Instant::now() + Duration::from_millis(COMMAND_MS);
        let channel = startup_phase(deadline, crate::workflow_browser::default_channel()).await?;
        let profile = tempfile::Builder::new()
            .prefix("mail-auxiliary-")
            .tempdir()
            .map_err(|_| "无法创建绑定会话")?;
        let mut command = Command::new(executable(channel)?);
        command
            .arg(format!("--user-data-dir={}", profile.path().display()))
            .args([
                "--remote-debugging-address=127.0.0.1",
                "--remote-debugging-port=0",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-sync",
                "--disable-background-mode",
                "--window-size=1000,760",
                "about:blank",
            ])
            .kill_on_drop(true)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut child = command.spawn().map_err(|_| "本机浏览器启动失败")?;
        let result = async {
            let port = loop {
                if child.try_wait().map_err(|_| "浏览器已关闭")?.is_some() {
                    return Err(String::from("浏览器已关闭"));
                }
                if let Ok(value) =
                    tokio::fs::read_to_string(profile.path().join("DevToolsActivePort")).await
                {
                    if let Some(port) = value
                        .lines()
                        .next()
                        .and_then(|v| v.parse::<u16>().ok())
                        .filter(|v| *v > 0)
                    {
                        break port;
                    }
                }
                sleep(Duration::from_millis(100)).await;
            };
            let client = reqwest::Client::builder()
                .no_proxy()
                .timeout(Duration::from_secs(5))
                .build()
                .map_err(|_| "本机浏览器连接失败")?;
            let list: Value = client
                .get(format!("http://127.0.0.1:{port}/json/list"))
                .send()
                .await
                .map_err(|_| "本机浏览器连接失败")?
                .json()
                .await
                .map_err(|_| "本机浏览器响应无效")?;
            let target = list
                .as_array()
                .and_then(|rows| {
                    rows.iter()
                        .find(|row| row["type"] == "page" && row["url"] == "about:blank")
                })
                .ok_or("本机浏览器窗口不存在")?;
            let endpoint = target["webSocketDebuggerUrl"]
                .as_str()
                .ok_or("本机浏览器连接无效")?;
            let parsed = url::Url::parse(endpoint).map_err(|_| "本机浏览器连接无效")?;
            if parsed.scheme() != "ws"
                || parsed.host_str() != Some("127.0.0.1")
                || parsed.port() != Some(port)
            {
                return Err("本机浏览器连接无效".into());
            }
            let (socket, _) = connect_async(endpoint)
                .await
                .map_err(|_| "本机浏览器连接失败")?;
            Ok(socket)
        };
        let socket = match startup_phase(deadline, result).await {
            Ok(socket) => socket,
            Err(error) => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Err(error);
            }
        };
        let mut driver = Self {
            socket,
            child,
            profile,
            next: 0,
            main_frame: String::new(),
        };
        let result = startup_phase(deadline, async {
            driver.call("Page.enable", json!({})).await?;
            driver.main_frame = driver.call("Page.getFrameTree", json!({})).await?["frameTree"]
                ["frame"]["id"]
                .as_str()
                .ok_or("本机窗口无效")?
                .to_string();
            // Pause document navigations so cross-site links cannot receive credentials.
            driver
                .call(
                    "Fetch.enable",
                    json!({"patterns":[{"resourceType":"Document","requestStage":"Request"}]}),
                )
                .await?;
            Ok(())
        })
        .await;
        if let Err(error) = result {
            driver.close().await;
            return Err(error);
        }
        Ok(driver)
    }
    async fn send(&mut self, method: &str, params: Value) -> Result<u64, String> {
        self.next += 1;
        self.socket
            .send(Message::Text(
                json!({"id":self.next,"method":method,"params":params})
                    .to_string()
                    .into(),
            ))
            .await
            .map_err(|_| "本机浏览器已断开")?;
        Ok(self.next)
    }
    async fn call(&mut self, method: &str, params: Value) -> Answer {
        let id = self.send(method, params).await?;
        loop {
            let message = self
                .socket
                .next()
                .await
                .ok_or("本机浏览器已关闭")?
                .map_err(|_| "本机浏览器已断开")?;
            let Message::Text(text) = message else {
                continue;
            };
            if text.len() > 2_000_000 {
                return Err("本机浏览器响应过大".into());
            }
            let value: Value = serde_json::from_str(&text).map_err(|_| "本机浏览器响应无效")?;
            if value["method"] == "Fetch.requestPaused" {
                let p = &value["params"];
                let good = p["frameId"].as_str() != Some(self.main_frame.as_str())
                    || p["request"]["url"].as_str().map(allowed).unwrap_or(false);
                let params = if good {
                    json!({"requestId":p["requestId"]})
                } else {
                    json!({"requestId":p["requestId"],"errorReason":"BlockedByClient"})
                };
                self.send(
                    if good {
                        "Fetch.continueRequest"
                    } else {
                        "Fetch.failRequest"
                    },
                    params,
                )
                .await?;
            }
            if value["id"].as_u64() == Some(id) {
                if value.get("error").is_some() {
                    return Err("本机页面操作失败".into());
                }
                return Ok(value["result"].clone());
            }
        }
    }
    async fn evaluate(&mut self, function: &str, args: Value) -> Answer {
        let guard = r#"if(location.protocol!=='https:'||!['account.live.com','login.live.com','account.microsoft.com','login.microsoftonline.com'].includes(location.hostname)||location.port&&location.port!=='443')throw Error('blocked');"#;
        let expression = format!("(()=>{{{guard}return ({function})(...{args})}})()");
        let result = self
            .call(
                "Runtime.evaluate",
                json!({"expression":expression,"returnByValue":true,"awaitPromise":false}),
            )
            .await?;
        if result.get("exceptionDetails").is_some() {
            return Err("微软页面暂不可操作".into());
        }
        Ok(result["result"]["value"].clone())
    }
    async fn execute(&mut self, request: &Request) -> Answer {
        if request.operation == "navigate" {
            if !allowed(&request.url) {
                return Err("仅支持微软安全与登录页面".into());
            }
            let result = self
                .call("Page.navigate", json!({"url":request.url}))
                .await?;
            return navigation_receipt(&result);
        }
        if request.operation == "focus" {
            self.call("Page.bringToFront", json!({})).await?;
            return Ok(json!({"success":true}));
        }
        if request.operation == "location" {
            let result = self
                .call(
                    "Runtime.evaluate",
                    json!({"expression":"location.href","returnByValue":true}),
                )
                .await?;
            let location = result["result"]["value"].as_str().unwrap_or("");
            return if allowed(location) {
                Ok(json!({"success":true,"url":location}))
            } else if location == "about:blank" {
                Ok(json!({"success":true,"url":"about:blank"}))
            } else {
                Err("微软页面暂不可操作".into())
            };
        }
        let args = json!([request.selector, request.index, request.text, request.name]);
        // Values are serialized arguments. The command cannot supply JavaScript.
        let query = r#"(s,i,text,name)=>{const visible=n=>!!(n.getClientRects().length)&&getComputedStyle(n).visibility!=='hidden';let nodes=Array.from(document.querySelectorAll(s)).slice(0,100);if(name)nodes=nodes.filter(n=>new RegExp(name,'i').test((n.innerText||n.value||n.getAttribute('aria-label')||'').trim()));const n=nodes[i];return {count:nodes.length,visible:!!n&&visible(n),enabled:!!n&&!n.disabled,text:s==='body'?(document.body?.innerText||'').slice(0,100000):'',maxlength:n?.getAttribute('maxlength')??null,input_type:n?.type??'',autocomplete:n?.getAttribute('autocomplete')??''}}"#;
        let function = match request.operation.as_str() {
            "inspect" => query,
            "fill" => {
                r#"(s,i,text,name)=>{const n=document.querySelectorAll(s)[i];if(!n||!n.getClientRects().length||n.disabled||!['INPUT','TEXTAREA'].includes(n.tagName))throw Error('control');if(n.type==='password'&&!['login.live.com','login.microsoftonline.com'].includes(location.hostname))throw Error('host');n.focus();const set=Object.getOwnPropertyDescriptor(n.tagName==='INPUT'?HTMLInputElement.prototype:HTMLTextAreaElement.prototype,'value').set;set.call(n,text);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));return {filled:true}}"#
            }
            "click" => {
                r#"(s,i,text,name)=>{let nodes=Array.from(document.querySelectorAll(s)).slice(0,100);if(name)nodes=nodes.filter(n=>new RegExp(name,'i').test((n.innerText||n.value||n.getAttribute('aria-label')||'').trim()));const n=nodes[i];if(!n||!n.getClientRects().length||n.disabled)throw Error('control');n.click();return {clicked:true}}"#
            }
            _ => return Err("绑定动作无效".into()),
        };
        let value = self.evaluate(function, args).await?;
        Ok(json!({"success":true,"value":value}))
    }
    async fn close(mut self) {
        let _ = timeout(
            Duration::from_secs(2),
            self.call("Browser.close", json!({})),
        )
        .await;
        if timeout(Duration::from_secs(3), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
            let _ = self.child.wait().await;
        }
        let _ = self.profile.close();
    }
}
async fn worker(mut jobs: mpsc::Receiver<Job>, mut stop: oneshot::Receiver<()>) {
    let mut driver = match Driver::launch().await {
        Ok(driver) => driver,
        Err(error) => {
            if let Some((_, reply)) = jobs.recv().await {
                let _ = reply.send(Err(error));
            }
            return;
        }
    };
    let deadline = tokio::time::sleep(Duration::from_millis(TTL));
    tokio::pin!(deadline);
    loop {
        tokio::select! {
            biased;
            _ = &mut stop => break,
            _ = &mut deadline => break,
            job = jobs.recv() => {
                let Some((request, reply)) = job else { break; };
                let remaining = request.expires_at.saturating_sub(now());
                if remaining == 0 { let _ = reply.send(Err("绑定任务已过期".into())); break; }
                let result = timeout(Duration::from_millis(remaining.min(COMMAND_MS)), driver.execute(&request))
                    .await.unwrap_or_else(|_| Err(if request.operation == "navigate" {
                        "PAGE_OPEN_TIMEOUT".into()
                    } else {
                        "本机浏览器操作超时".into()
                    }));
                let failed = result.is_err();
                if reply.send(result).is_err() || failed { break; }
            }
        }
    }
    driver.close().await;
}
fn validate(request: &Request) -> Result<(), String> {
    if request.owner.is_empty()
        || request.owner.len() > 512
        || request.session.len() != 32
        || !request.session.bytes().all(|b| b.is_ascii_hexdigit())
        || request.expires_at <= now()
        || request.expires_at > now() + 90000
        || request.index >= 100
        || request.selector.len() > 512
        || request.text.len() > 512
        || request.name.len() > 200
        || request.url.len() > 4096
        || (request.operation == "navigate" && !allowed(&request.url))
        || !matches!(
            request.operation.as_str(),
            "navigate" | "location" | "inspect" | "fill" | "click" | "focus"
        )
    {
        return Err("绑定任务无效或已过期".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn auxiliary_browser_step(state: State<'_, Bindings>, request: Request) -> Answer {
    validate(&request)?;
    let response = {
        let mut sessions = state.0.lock().map_err(|_| "绑定会话不可用")?;
        sessions.retain(|_, session| !session.jobs.is_closed());
        let key = (request.owner.clone(), request.session.clone());
        if request.start {
            if sessions.contains_key(&key) || sessions.len() >= 2 {
                return Err("本机已有绑定任务".into());
            }
            let (jobs, rx) = mpsc::channel(1);
            let (stop, signal) = oneshot::channel();
            tauri::async_runtime::spawn(worker(rx, signal));
            sessions.insert(key.clone(), Session { jobs, _stop: stop });
        }
        let (tx, rx) = oneshot::channel();
        sessions
            .get(&key)
            .ok_or("本机绑定会话已关闭")?
            .jobs
            .try_send((request, tx))
            .map_err(|_| "绑定会话正在执行")?;
        rx
    };
    response.await.map_err(|_| "本机绑定会话已停止")?
}
#[tauri::command]
pub fn close_auxiliary_browser(state: State<'_, Bindings>, owner: String, session: String) {
    if let Ok(mut sessions) = state.0.lock() {
        sessions.remove(&(owner, session));
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    const ENTRY: &str = "https://account.live.com/proofs/Add?mkt=zh-CN&apt=2";

    #[tokio::test]
    async fn startup_deadline_stops_unresponsive_initialization() {
        let deadline = Instant::now() + Duration::from_millis(10);
        assert_eq!(startup_phase(deadline, async { Ok(42) }).await.unwrap(), 42);
        let pending = std::future::pending::<Result<(), String>>();
        assert_eq!(
            startup_phase(deadline, pending).await.unwrap_err(),
            "BROWSER_START_TIMEOUT"
        );
    }

    #[test]
    fn navigation_requires_a_real_frame_and_no_network_error() {
        for (failure, code) in [
            ("net::ERR_NAME_NOT_RESOLVED", "PAGE_DNS_FAILED"),
            ("net::ERR_CERT_AUTHORITY_INVALID", "PAGE_CERT_FAILED"),
            ("net::ERR_CONNECTION_TIMED_OUT", "PAGE_OPEN_TIMEOUT"),
            ("net::ERR_TIMED_OUT", "PAGE_OPEN_TIMEOUT"),
            ("net::ERR_BLOCKED_BY_CLIENT", "PAGE_OPEN_FAILED"),
            ("unknown browser detail", "PAGE_OPEN_FAILED"),
        ] {
            let result = json!({"frameId":"frame","errorText":failure});
            assert_eq!(navigation_receipt(&result).unwrap_err(), code);
        }
        for failure in [
            json!({"frameId":"frame","isDownload":true}),
            json!({"frameId":""}),
            json!({}),
            Value::Null,
        ] {
            assert_eq!(
                navigation_receipt(&failure).unwrap_err(),
                "PAGE_OPEN_FAILED"
            );
        }
        assert_eq!(
            navigation_receipt(&json!({"frameId":"frame","isDownload":false})).unwrap(),
            json!({"success":true})
        );
    }

    #[tokio::test]
    #[ignore = "opens this computer's default browser without submitting an account"]
    async fn native_microsoft_login_smoke() {
        let start = Instant::now();
        let mut driver = Driver::launch().await.expect("native launch");
        let opened = Instant::now();
        let mut checks = 0;
        let mut seen_document = false;
        let mut navigated = None;
        // One navigation only. A successful response and visible content are distinct.
        let result = timeout(Duration::from_secs(40), async {
            let mut request = Request {
                owner: "smoke".into(),
                session: "a".repeat(32),
                start: true,
                expires_at: now() + COMMAND_MS,
                operation: "navigate".into(),
                url: ENTRY.into(),
                selector: String::new(),
                index: 0,
                text: String::new(),
                name: String::new(),
            };
            timeout(Duration::from_millis(COMMAND_MS), driver.execute(&request))
                .await
                .map_err(|_| "PAGE_OPEN_TIMEOUT")??;
            navigated = Some(opened.elapsed());
            request.operation = "location".into();
            request.start = false;
            request.url.clear();
            loop {
                checks += 1;
                let value = driver.execute(&request).await?;
                if value["url"].as_str().is_some_and(allowed) {
                    seen_document = true;
                    // No page text, account data or URL in the test output.
                    if driver
                        .evaluate("() => Boolean(document.body?.innerText?.trim())", json!([]))
                        .await?
                        == true
                    {
                        return Ok::<(), String>(());
                    }
                }
                sleep(Duration::from_secs(1)).await;
            }
        })
        .await;
        let elapsed = opened.elapsed();
        let path = driver.profile.path().to_path_buf();
        driver.close().await;
        eprintln!("public page: launch={:?}, navigation={navigated:?}, total_after_launch={elapsed:?}, checks={checks}, slow={}",
                  opened.duration_since(start), elapsed > Duration::from_secs(20));
        assert!(!path.exists(), "isolated profile was not removed");
        result
            .unwrap_or_else(|_| {
                Err(if seen_document {
                    "PAGE_BODY_EMPTY".into()
                } else {
                    "PAGE_NOT_REACHED".into()
                })
            })
            .expect("public page failed");
    }
    #[test]
    fn microsoft_hosts_are_exact_and_https_only() {
        assert!(allowed(ENTRY));
        for value in [
            "https://login.live.com.evil.test",
            "https://x@login.live.com",
            "http://login.live.com",
            "https://login.live.com:444",
            "file:///tmp/a",
            "https://evil.test",
        ] {
            assert!(!allowed(value));
        }
    }
    #[test]
    fn fixed_operations_reject_scripts_and_expiry() {
        let mut request = Request {
            owner: "owner".into(),
            session: "a".repeat(32),
            start: true,
            expires_at: now() + 10000,
            operation: "inspect".into(),
            selector: "body".into(),
            index: 0,
            text: String::new(),
            name: String::new(),
            url: String::new(),
        };
        assert!(validate(&request).is_ok());
        request.operation = "navigate".into();
        request.url = ENTRY.into();
        assert!(validate(&request).is_ok());
        request.url = "https://evil.test".into();
        assert!(validate(&request).is_err());
        request.operation = "evaluate".into();
        assert!(validate(&request).is_err());
        request.operation = "fill".into();
        request.expires_at = now() - 1;
        assert!(validate(&request).is_err());
    }
}
