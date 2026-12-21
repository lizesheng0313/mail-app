//! In-app Microsoft binding window driven by the app's own WebView.
//!
//! The window is created for one binding session, loads only the fixed Microsoft
//! entry, and accepts the same fixed page operations as the native CDP driver.
//! No page script, URL or profile from the user or the server is executed, and
//! the remote page never receives app capabilities (the window has no ACL).
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};

const ENTRY: &str = "https://account.live.com/proofs/Add?mkt=zh-CN&apt=2";
const PREFIX: &str = "ms-binding-";
const TITLE: &str = "微软辅助绑定";
const ERROR: &str = "绑定窗口不可用";
const SLOW: &str = "打开微软页面已等待 20 秒，未收到加载结果";
const LOAD_TIMEOUT: Duration = Duration::from_secs(20);
const STEP_TIMEOUT: Duration = Duration::from_secs(20);
const HOSTS: [&str; 4] = [
    "account.live.com",
    "account.microsoft.com",
    "login.live.com",
    "login.microsoftonline.com",
];
const OPERATIONS: [&str; 7] = ["open", "navigate", "location", "inspect", "fill", "click", "focus"];

/// Mirrors the guard used by the native CDP driver. Credentials are only ever
/// filled from a Microsoft page.
const GUARD: &str = r#"if(location.protocol!=='https:'||!['account.live.com','login.live.com','account.microsoft.com','login.microsoftonline.com'].includes(location.hostname)||location.port&&location.port!=='443')throw Error('blocked');"#;
const QUERY: &str = r#"(s,i,text,name)=>{const visible=n=>!!(n.getClientRects().length)&&getComputedStyle(n).visibility!=='hidden';let nodes=Array.from(document.querySelectorAll(s)).slice(0,100);if(name)nodes=nodes.filter(n=>new RegExp(name,'i').test((n.innerText||n.value||n.getAttribute('aria-label')||'').trim()));const n=nodes[i];return {count:nodes.length,visible:!!n&&visible(n),enabled:!!n&&!n.disabled,text:s==='body'?(document.body?.innerText||'').slice(0,100000):'',maxlength:n?.getAttribute('maxlength')??null,input_type:n?.type??'',autocomplete:n?.getAttribute('autocomplete')??''}}"#;
const FILL: &str = r#"(s,i,text,name)=>{const n=document.querySelectorAll(s)[i];if(!n||!n.getClientRects().length||n.disabled||!['INPUT','TEXTAREA'].includes(n.tagName))throw Error('control');if(n.type==='password'&&!['login.live.com','login.microsoftonline.com'].includes(location.hostname))throw Error('host');n.focus();const set=Object.getOwnPropertyDescriptor(n.tagName==='INPUT'?HTMLInputElement.prototype:HTMLTextAreaElement.prototype,'value').set;set.call(n,text);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));return {filled:true}}"#;
const CLICK: &str = r#"(s,i,text,name)=>{let nodes=Array.from(document.querySelectorAll(s)).slice(0,100);if(name)nodes=nodes.filter(n=>new RegExp(name,'i').test((n.innerText||n.value||n.getAttribute('aria-label')||'').trim()));const n=nodes[i];if(!n||!n.getClientRects().length||n.disabled)throw Error('control');n.click();return {clicked:true}}"#;
const LOCATION: &str =
    r#"(()=>{try{return {ok:true,url:String(location.href)};}catch(e){return {ok:false,error:'blocked'};}})()"#;
/// Arguments are serialized, never interpolated as code.
const TEMPLATE: &str = r#"(()=>{try{__GUARD__return {ok:true,value:(__FN__)(...__ARGS__)};}catch(e){return {ok:false,error:String((e&&e.message)||e).slice(0,80)};}})()"#;

#[derive(Deserialize)]
pub struct Request {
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
                && u.host_str().is_some_and(|host| HOSTS.contains(&host))
        })
        .unwrap_or(false)
}

fn label(session: &str) -> String {
    format!("{PREFIX}{session}")
}

/// A label is only trusted as a binding window while its session is well formed.
fn binding_session(label: &str) -> Option<&str> {
    let session = label.strip_prefix(PREFIX)?;
    (session.len() == 32 && session.bytes().all(|b| b.is_ascii_hexdigit())).then_some(session)
}

/// The page reports its own location. Anything outside the fixed Microsoft pages
/// is refused instead of being reported to the caller.
fn checked_location(url: &str) -> Result<String, String> {
    if allowed(url) || url == "about:blank" {
        return Ok(url.to_string());
    }
    Err(ERROR.to_string())
}

fn validate(request: &Request) -> Result<(), String> {
    let session = request.session.as_str();
    if session.len() != 32
        || !session.bytes().all(|b| b.is_ascii_hexdigit())
        || !OPERATIONS.contains(&request.operation.as_str())
        || (request.operation == "open") != request.start
        || request.expires_at <= now()
        || request.expires_at > now() + 90_000
        || request.index >= 100
        || request.selector.len() > 512
        || request.text.len() > 512
        || request.name.len() > 200
        || request.url.len() > 4096
        || (request.operation == "open" && request.url != ENTRY)
        || (request.operation == "navigate" && !allowed(&request.url))
    {
        return Err(ERROR.to_string());
    }
    Ok(())
}

fn script(request: &Request) -> Option<String> {
    if request.operation == "location" {
        return Some(LOCATION.to_string());
    }
    let function = match request.operation.as_str() {
        "inspect" => QUERY,
        "fill" => FILL,
        "click" => CLICK,
        _ => return None,
    };
    let arguments = json!([request.selector, request.index, request.text, request.name]).to_string();
    Some(
        TEMPLATE
            .replace("__GUARD__", GUARD)
            .replace("__FN__", function)
            .replace("__ARGS__", &arguments),
    )
}

#[tauri::command]
pub async fn microsoft_window_step(
    app: AppHandle,
    caller: WebviewWindow,
    request: Request,
) -> Result<Value, String> {
    if caller.label() != "main" {
        return Err(ERROR.into());
    }
    validate(&request)?;
    if request.operation == "open" {
        return open(&app, &request).await;
    }
    let window = app
        .get_webview_window(&label(&request.session))
        .ok_or_else(|| ERROR.to_string())?;
    run(&window, &request).await
}

#[tauri::command]
pub fn microsoft_window_close(app: AppHandle, caller: WebviewWindow, session: String) {
    if caller.label() != "main" {
        return;
    }
    if let Some(window) = app.get_webview_window(&label(&session)) {
        let _ = window.destroy();
    }
}

async fn open(app: &AppHandle, request: &Request) -> Result<Value, String> {
    let label = label(&request.session);
    if app.get_webview_window(&label).is_some() {
        return Err(ERROR.into());
    }
    // A fresh window is a fresh in-private store, so every binding round starts
    // without the previous account's cookies.
    let (events, mut phases) = tokio::sync::mpsc::unbounded_channel::<&'static str>();
    #[cfg(windows)]
    let profile = std::sync::Mutex::new(Some(tempfile::tempdir().map_err(|_| ERROR.to_string())?));
    #[cfg(windows)]
    let profile_path = profile
        .lock()
        .map_err(|_| ERROR.to_string())?
        .as_ref()
        .unwrap()
        .path()
        .to_path_buf();
    let builder = WebviewWindowBuilder::new(
        app,
        &label,
        WebviewUrl::External(request.url.parse().map_err(|_| ERROR.to_string())?),
    )
    .title(TITLE)
    .inner_size(1000., 760.)
    .center()
    .resizable(true)
    .focused(true)
    .incognito(true)
    .devtools(false)
    .on_navigation(move |url| allowed(url.as_str()))
    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
    .on_download(|_, _| false)
    .on_page_load(move |_, payload| {
        if allowed(payload.url().as_str()) {
            let phase = match payload.event() {
                tauri::webview::PageLoadEvent::Started => "loading",
                _ => "ready",
            };
            let _ = events.send(phase);
        }
    });
    #[cfg(windows)]
    let builder = builder.data_directory(profile_path);
    let window = builder.build().map_err(|_| ERROR.to_string())?;
    #[cfg(windows)]
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            if let Some(profile) = profile.lock().ok().and_then(|mut profile| profile.take()) {
                let path = profile.keep();
                tauri::async_runtime::spawn(async move {
                    for _ in 0..20 {
                        if tokio::fs::remove_dir_all(&path).await.is_ok() || !path.exists() {
                            break;
                        }
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                });
            }
        }
    });
    let ready = tokio::time::timeout(LOAD_TIMEOUT, async move {
        while let Some(phase) = phases.recv().await {
            if phase == "ready" {
                return true;
            }
        }
        false
    })
    .await
    .unwrap_or(false);
    if !ready {
        let _ = window.destroy();
        return Err(SLOW.to_string());
    }
    Ok(json!({"success": true, "opened": true}))
}

async fn run(window: &WebviewWindow, request: &Request) -> Result<Value, String> {
    if request.operation == "focus" {
        window.set_focus().map_err(|_| ERROR.to_string())?;
        return Ok(json!({"success": true}));
    }
    if request.operation == "navigate" {
        window
            .navigate(request.url.parse().map_err(|_| ERROR.to_string())?)
            .map_err(|_| ERROR.to_string())?;
        return Ok(json!({"success": true}));
    }
    let text = evaluate(window, script(request).ok_or_else(|| ERROR.to_string())?).await?;
    let payload: Value = serde_json::from_str(text.trim()).map_err(|_| ERROR.to_string())?;
    if payload["ok"] != json!(true) {
        return Err(ERROR.to_string());
    }
    if request.operation == "location" {
        let url = checked_location(payload["url"].as_str().unwrap_or_default())?;
        return Ok(json!({"success": true, "url": url}));
    }
    let value = payload.get("value").filter(|value| value.is_object()).cloned();
    value
        .map(|value| json!({"success": true, "value": value}))
        .ok_or_else(|| ERROR.to_string())
}

#[cfg(any(target_os = "macos", windows))]
pub(crate) async fn evaluate(window: &WebviewWindow, script: String) -> Result<String, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    window
        .as_ref()
        .with_webview(move |platform| platform_evaluate(&platform, &script, tx))
        .map_err(|_| ERROR.to_string())?;
    tokio::time::timeout(STEP_TIMEOUT, rx)
        .await
        .map_err(|_| ERROR.to_string())?
        .map_err(|_| ERROR.to_string())
}

#[cfg(not(any(target_os = "macos", windows)))]
pub(crate) async fn evaluate(_window: &WebviewWindow, _script: String) -> Result<String, String> {
    Err(ERROR.to_string())
}

/// Reads the JavaScript result back as JSON text, matching what the CDP driver
/// receives from `Runtime.evaluate` with `returnByValue`.
#[cfg(target_os = "macos")]
fn platform_evaluate(
    platform: &tauri::webview::PlatformWebview,
    script: &str,
    tx: tokio::sync::oneshot::Sender<String>,
) {
    use block2::RcBlock;
    use objc2::runtime::AnyObject;
    use objc2::AnyThread;
    use objc2_foundation::{
        NSData, NSJSONSerialization, NSJSONWritingOptions, NSString, NSError, NSUTF8StringEncoding,
    };
    // Safety: `with_webview` runs this on the main thread with the live WKWebView
    // of the binding window.
    unsafe {
        let view: &objc2_web_kit::WKWebView = &*platform.inner().cast();
        // The completion handler is a block that may be called once; take the
        // sender on the first call and ignore any later one.
        let reply = std::sync::Mutex::new(Some(tx));
        let handler = RcBlock::new(move |value: *mut AnyObject, _error: *mut NSError| {
            let text = if value.is_null() {
                String::new()
            } else {
                NSJSONSerialization::dataWithJSONObject_options_error(
                    &*value,
                    NSJSONWritingOptions::FragmentsAllowed,
                )
                .ok()
                .and_then(|data: objc2::rc::Retained<NSData>| {
                    NSString::initWithData_encoding(NSString::alloc(), &data, NSUTF8StringEncoding)
                })
                .map(|text| text.to_string())
                .unwrap_or_default()
            };
            if let Some(tx) = reply.lock().ok().and_then(|mut slot| slot.take()) {
                let _ = tx.send(text);
            }
        });
        view.evaluateJavaScript_completionHandler(&NSString::from_str(script), Some(&handler));
    }
}

/// WebView2 reports script exceptions as `null`, so the script itself reports
/// failures in its payload.
#[cfg(windows)]
fn platform_evaluate(
    platform: &tauri::webview::PlatformWebview,
    script: &str,
    tx: tokio::sync::oneshot::Sender<String>,
) {
    use webview2_com::ExecuteScriptCompletedHandler;
    use windows::core::HSTRING;
    // Safety: `with_webview` runs this on the UI thread with the live WebView2
    // controller of the binding window.
    unsafe {
        let Ok(core) = platform.controller().CoreWebView2() else {
            let _ = tx.send(String::new());
            return;
        };
        let _ = core.ExecuteScript(
            &HSTRING::from(script),
            &ExecuteScriptCompletedHandler::create(Box::new(move |_error, result| {
                let _ = tx.send(result);
                Ok(())
            })),
        );
    }
}

/// Closing the page by hand, or dropping the whole app, ends the binding round
/// instead of leaving a window the server still drives.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let label = window.label();
    if binding_session(label).is_some() {
        return;
    }
    if label != "main" || !matches!(event, WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }) {
        return;
    }
    let labels: Vec<String> = window
        .app_handle()
        .webview_windows()
        .keys()
        .filter(|label| binding_session(label).is_some())
        .cloned()
        .collect();
    for label in labels {
        if let Some(window) = window.app_handle().get_webview_window(&label) {
            let _ = window.destroy();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(operation: &str) -> Request {
        Request {
            session: "a".repeat(32),
            start: operation == "open",
            expires_at: now() + 10_000,
            operation: operation.into(),
            selector: "button".into(),
            index: 0,
            text: String::new(),
            name: String::new(),
            url: ENTRY.into(),
        }
    }

    #[test]
    fn fixed_microsoft_https_hosts_only() {
        assert!(allowed(ENTRY));
        assert!(allowed("https://login.live.com:443/"));
        for url in [
            "http://account.live.com/",
            "https://login.live.com.evil.test/",
            "https://user@login.live.com/",
            "https://account.live.com:444/",
            "https://evil.test/",
            "tauri://localhost/",
            "file:///tmp/",
            "about:blank",
        ] {
            assert!(!allowed(url), "{url} must be refused");
        }
    }

    #[test]
    fn the_page_location_is_reported_only_for_fixed_pages() {
        assert_eq!(checked_location(ENTRY).unwrap(), ENTRY);
        assert_eq!(checked_location("about:blank").unwrap(), "about:blank");
        for url in ["https://evil.test/", "http://account.live.com/", "", "javascript:alert(1)"] {
            assert!(checked_location(url).is_err(), "{url} must be refused");
        }
    }

    #[test]
    fn only_fixed_operations_of_the_binding_window_are_accepted() {
        for operation in ["location", "inspect", "fill", "click", "focus"] {
            assert!(validate(&request(operation)).is_ok(), "{operation} must be accepted");
        }
        let mut open = request("open");
        assert!(validate(&open).is_ok());
        open.url = "https://login.live.com/".into();
        assert!(validate(&open).is_err());
        open.url = ENTRY.into();
        open.start = false;
        assert!(validate(&open).is_err());

        let mut navigate = request("navigate");
        assert!(validate(&navigate).is_ok());
        navigate.url = "https://evil.test/".into();
        assert!(validate(&navigate).is_err());
        navigate.url = ENTRY.into();

        assert!(validate(&request("evaluate")).is_err());
        assert!(validate(&request("capture_screenshot")).is_err());
        let mut expired = request("inspect");
        expired.expires_at = now() - 1;
        assert!(validate(&expired).is_err());
        expired.expires_at = now() + 120_000;
        assert!(validate(&expired).is_err());
        let mut long = request("inspect");
        long.selector = "x".repeat(513);
        assert!(validate(&long).is_err());
        let mut session = request("inspect");
        session.session = "z".repeat(32);
        assert!(validate(&session).is_err());
    }

    #[test]
    fn page_values_are_serialized_as_arguments_and_never_run_as_code() {
        let mut target = request("fill");
        target.selector = r#"");document.title='x';//"#.into();
        target.text = r#"');fetch('https://evil.test');//"#.into();
        target.name = r#"%\-"#.into();
        let script = script(&target).unwrap();
        assert!(script.starts_with("(()=>{try{"));
        assert!(script.contains(GUARD));
        assert!(script.ends_with(")()"));
        // Every quote of the payload is escaped, so the arguments can only ever
        // be read as one JSON array. They are never spliced in as code.
        let arguments = script
            .split("(...[")
            .nth(1)
            .and_then(|rest| rest.split("])").next())
            .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&format!("[{arguments}]")).unwrap(),
            json!([target.selector, 0, target.text, target.name])
        );
        let quotes: usize = [&target.selector, &target.text, &target.name]
            .iter()
            .map(|value| value.matches('"').count())
            .sum();
        assert_eq!(arguments.matches("\\\"").count(), quotes);
    }

    #[test]
    fn locations_cover_every_supported_operation() {
        assert_eq!(script(&request("location")).unwrap(), LOCATION);
        assert_eq!(script(&request("inspect")).unwrap().matches(QUERY).count(), 1);
        assert_eq!(script(&request("click")).unwrap().matches(CLICK).count(), 1);
        assert!(script(&request("focus")).is_none());
        assert!(script(&request("open")).is_none());
    }

    #[test]
    fn only_binding_windows_belong_to_a_session() {
        let session = "b".repeat(32);
        assert_eq!(binding_session(&label(&session)), Some(session.as_str()));
        for other in ["main", "ms-binding-", "ms-binding-main", "ms-binding-zzzz"] {
            assert!(binding_session(other).is_none(), "{other} must not be a binding window");
        }
    }
}
