use crate::microsoft_window::evaluate;
use crate::workflow_browser::Step;
use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::{IpAddr, ToSocketAddrs};
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};
use tokio::sync::{oneshot, Notify};

type Key = (String, String);
const PREFIX: &str = "workflow-webview-";
const DOM: &str = include_str!("../browser/webview-actions.js");
const TRACK_REQUESTS: &str = r#"(()=>{if('__fmmPendingRequests' in window)return;let count=0;Object.defineProperty(window,'__fmmPendingRequests',{get:()=>count});const fetch=window.fetch;window.fetch=function(...args){count++;return fetch.apply(this,args).finally(()=>count--)};const send=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(...args){count++;this.addEventListener('loadend',()=>count--,{once:true});try{return send.apply(this,args)}catch(e){count--;throw e}};})()"#;
const ERROR: &str = "应用内浏览器操作失败";
const MAX_DOWNLOAD: u64 = 10 * 1024 * 1024;

#[derive(Default)]
pub struct Webviews(Mutex<HashMap<Key, Arc<Session>>>);

#[derive(Default)]
struct Load {
    generation: u64,
    ready: bool,
}

struct Tab {
    label: String,
    load: Arc<Mutex<Load>>,
}

struct Download {
    label: String,
    path: PathBuf,
    filename: String,
    url: Option<String>,
    reply: oneshot::Sender<Result<(String, PathBuf), String>>,
}

struct PageState {
    tabs: Vec<Tab>,
    selected: usize,
    history: Vec<String>,
    frames: Vec<Value>,
    frame_document: String,
    timeout: Duration,
    next_tab: u64,
    inspection_origin: Option<String>,
    before_interaction: Option<String>,
    width: f64,
    height: f64,
}

impl Default for PageState {
    fn default() -> Self {
        Self {
            tabs: vec![],
            selected: 0,
            history: vec![],
            frames: vec![],
            frame_document: String::new(),
            timeout: Duration::from_secs(15),
            next_tab: 0,
            inspection_origin: None,
            before_interaction: None,
            width: 1280.,
            height: 720.,
        }
    }
}

struct Session {
    prefix: String,
    pages: tokio::sync::Mutex<PageState>,
    labels: Mutex<Vec<String>>,
    popups: Mutex<Vec<String>>,
    download: Mutex<Option<Download>>,
    temporary: tempfile::TempDir,
    cancelled: AtomicBool,
    stopped: Notify,
}

fn now() -> u64 {
    chrono::Utc::now().timestamp_millis() as u64
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn contains(app: &AppHandle, owner: &str, session: &str) -> bool {
    app.state::<Webviews>()
        .0
        .lock()
        .ok()
        .is_some_and(|sessions| {
            sessions
                .get(&(owner.into(), session.into()))
                .is_some_and(|s| !s.cancelled.load(Ordering::SeqCst))
        })
}

pub fn close(app: &AppHandle, owner: &str, session: &str) {
    let entry = app
        .state::<Webviews>()
        .0
        .lock()
        .ok()
        .and_then(|mut sessions| sessions.remove(&(owner.into(), session.into())));
    if let Some(entry) = entry {
        entry.cancelled.store(true, Ordering::SeqCst);
        entry.stopped.notify_waiters();
        if let Ok(mut pending) = entry.download.lock() {
            pending.take();
        }
        let labels = entry
            .labels
            .lock()
            .map(|labels| labels.clone())
            .unwrap_or_default();
        for label in labels {
            if let Some(window) = app.get_webview_window(&label) {
                let _ = window.destroy();
            }
        }
    }
}

fn public_ip(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => {
            let [a, b, _, _] = ip.octets();
            !ip.is_private()
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_multicast()
                && a != 0
                && a < 224
                && !(a == 100 && (64..=127).contains(&b))
                && !(a == 198 && (b == 18 || b == 19))
        }
        IpAddr::V6(ip) => ip.segments()[0] & 0xe000 == 0x2000,
    }
}

fn web_url(value: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(value).map_err(|_| "网页地址无效")?;
    if !["http", "https"].contains(&url.scheme())
        || !url.username().is_empty()
        || url.password().is_some()
        || value.len() > 4096
    {
        return Err("仅支持 HTTP 和 HTTPS 公网网页".into());
    }
    let host = url
        .host_str()
        .ok_or("网页地址无效")?
        .trim_matches(['[', ']']);
    if host.eq_ignore_ascii_case("localhost")
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.parse::<IpAddr>().is_ok_and(|ip| !public_ip(ip))
    {
        return Err("不支持本地或私有网络地址".into());
    }
    Ok(url)
}

async fn public_url(value: &str) -> Result<url::Url, String> {
    let url = web_url(value)?;
    let host = url.host_str().unwrap().trim_matches(['[', ']']);
    let addresses = tokio::time::timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((host, url.port_or_known_default().unwrap())),
    )
    .await
    .map_err(|_| "网页域名解析超时")?
    .map_err(|_| "网页域名解析失败")?
    .collect::<Vec<_>>();
    if addresses.is_empty() || addresses.iter().any(|a| !public_ip(a.ip())) {
        return Err("不支持本地或私有网络地址".into());
    }
    Ok(url)
}

fn navigation_allowed(url: &url::Url, cache: &Mutex<HashMap<String, Instant>>) -> bool {
    if ["about:blank", "about:srcdoc"].contains(&url.as_str()) {
        return true;
    }
    let target = if url.scheme() == "blob" {
        web_url(&url.origin().ascii_serialization())
    } else {
        web_url(url.as_str())
    };
    let Ok(target) = target else {
        return false;
    };
    let host = target
        .host_str()
        .unwrap()
        .trim_matches(['[', ']'])
        .to_string();
    if let Ok(address) = host.parse::<IpAddr>() {
        return public_ip(address);
    }
    if cache
        .lock()
        .ok()
        .and_then(|cache| cache.get(&host).copied())
        .is_some_and(|at| at.elapsed() < Duration::from_secs(60))
    {
        return true;
    }
    // The navigation callback also covers iframe requests on macOS. Validate in
    // place so an iframe is never incorrectly redirected into the main frame.
    let (tx, rx) = std::sync::mpsc::channel();
    let (name, port) = (host.clone(), target.port_or_known_default().unwrap());
    std::thread::spawn(move || {
        let allowed = (name.as_str(), port)
            .to_socket_addrs()
            .ok()
            .is_some_and(|addresses| {
                let addresses = addresses.collect::<Vec<_>>();
                !addresses.is_empty() && addresses.iter().all(|address| public_ip(address.ip()))
            });
        let _ = tx.send(allowed);
    });
    if rx.recv_timeout(Duration::from_secs(3)).unwrap_or(false) {
        if let Ok(mut cache) = cache.lock() {
            cache.insert(host, Instant::now());
        }
        true
    } else {
        false
    }
}

fn number(p: &Value, key: &str, default: f64, min: f64, max: f64) -> Result<f64, String> {
    let value = match p.get(key) {
        Some(value) => value.as_f64().ok_or("浏览器参数无效")?,
        None => default,
    };
    if !value.is_finite() || value < min || value > max {
        return Err("浏览器参数超出范围".into());
    }
    Ok(value)
}

pub async fn execute(app: AppHandle, request: Step) -> Result<Value, String> {
    if request.owner.is_empty()
        || request.owner.len() > 512
        || !valid_id(&request.session)
        || !request.parameters.is_object()
        || request.expires_at <= now()
        || request.expires_at > now() + 310_000
        || serde_json::to_vec(&request.parameters)
            .map_err(|_| ERROR)?
            .len()
            > 15 * 1024 * 1024
    {
        return Err("浏览器任务无效或已过期".into());
    }
    let entry = {
        let state = app.state::<Webviews>();
        let mut sessions = state.0.lock().map_err(|_| ERROR)?;
        let key = (request.owner.clone(), request.session.clone());
        if request.start {
            if sessions.contains_key(&key) {
                return Err("浏览器会话重复".into());
            }
            if sessions.len() >= 4 {
                return Err("本地浏览器正在忙".into());
            }
            let entry = Arc::new(Session {
                prefix: format!(
                    "{PREFIX}{:x}",
                    Sha256::digest(format!("{}|{}", request.owner, request.session).as_bytes())
                ),
                pages: tokio::sync::Mutex::new(PageState::default()),
                labels: Mutex::new(vec![]),
                popups: Mutex::new(vec![]),
                download: Mutex::new(None),
                temporary: tempfile::tempdir().map_err(|_| "无法创建浏览器临时目录")?,
                cancelled: AtomicBool::new(false),
                stopped: Notify::new(),
            });
            sessions.insert(key, entry.clone());
            let (timer_app, owner, session) =
                (app.clone(), request.owner.clone(), request.session.clone());
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(315)).await;
                close(&timer_app, &owner, &session);
            });
            entry
        } else {
            sessions
                .get(&key)
                .cloned()
                .ok_or("应用内浏览器会话已关闭")?
        }
    };
    let mut pages = entry
        .pages
        .try_lock()
        .map_err(|_| "浏览器正在执行其他动作")?;
    if entry.cancelled.load(Ordering::SeqCst) {
        return Err("浏览器任务已停止".into());
    }
    let result = tokio::select! {
        result = run(&app, &entry, &mut pages, &request) => result,
        _ = entry.stopped.notified() => Err("浏览器任务已停止".into()),
        _ = tokio::time::sleep(Duration::from_millis(request.expires_at.saturating_sub(now()))) => Err("浏览器任务已超时".into()),
    };
    let result = result.and_then(|value| {
        if entry.cancelled.load(Ordering::SeqCst) {
            return Err("浏览器任务已停止".into());
        }
        if serde_json::to_vec(&value).map_err(|_| ERROR)?.len() > 96000
            && request.action != "capture_screenshot"
            && request.action != "download_file"
        {
            return Err("网页结果过大".into());
        }
        Ok(value)
    });
    if result.is_err() {
        close(&app, &request.owner, &request.session);
    }
    result
}

#[cfg(target_os = "macos")]
type SharedConfiguration = objc2::rc::Retained<objc2_web_kit::WKWebViewConfiguration>;
#[cfg(not(target_os = "macos"))]
type SharedConfiguration = ();

async fn create_tab(
    app: &AppHandle,
    entry: &Arc<Session>,
    pages: &mut PageState,
    width: f64,
    height: f64,
) -> Result<usize, String> {
    pages
        .tabs
        .retain(|tab| app.get_webview_window(&tab.label).is_some());
    if pages.tabs.len() >= 8 {
        return Err("最多同时打开 8 个标签页".into());
    }
    let label = format!("{}-{}", entry.prefix, pages.next_tab);
    pages.next_tab += 1;
    let load = Arc::new(Mutex::new(Load::default()));
    entry.labels.lock().map_err(|_| ERROR)?.push(label.clone());
    let load_events = load.clone();
    let origin = pages.inspection_origin.clone();
    let (build_app, build_label, build_entry) = (app.clone(), label.clone(), entry.clone());
    let build =
        move |_configuration: Option<SharedConfiguration>| -> Result<WebviewWindow, String> {
            let (app, label, entry) = (&build_app, &build_label, &build_entry);
            if entry.cancelled.load(Ordering::SeqCst) {
                return Err("浏览器任务已停止".into());
            }
            let navigation_cache = Mutex::new(HashMap::<String, Instant>::new());
            let navigation_entry = entry.clone();
            let (popups, downloads) = (entry.clone(), entry.clone());
            let builder = WebviewWindowBuilder::new(
                app,
                label,
                WebviewUrl::External("about:blank".parse().unwrap()),
            )
            .title("工作流")
            .inner_size(width, height)
            .center()
            .resizable(true)
            .incognito(true)
            .devtools(false)
            .initialization_script(TRACK_REQUESTS)
            .on_navigation(move |url| {
                if ["about:blank", "about:srcdoc"].contains(&url.as_str()) {
                    return true;
                }
                if navigation_entry.cancelled.load(Ordering::SeqCst) {
                    return false;
                }
                if !navigation_allowed(url, &navigation_cache)
                    || origin
                        .as_ref()
                        .is_some_and(|expected| &url.origin().ascii_serialization() != expected)
                {
                    return false;
                }
                true
            })
            .on_new_window(move |url, _| {
                if web_url(url.as_str()).is_ok() {
                    if let Ok(mut queue) = popups.popups.lock() {
                        if queue.len() < 8 {
                            queue.push(url.to_string());
                        }
                    }
                }
                tauri::webview::NewWindowResponse::Deny
            })
            .on_download(move |view, event| {
                let Ok(mut pending) = downloads.download.lock() else {
                    return false;
                };
                match event {
                    tauri::webview::DownloadEvent::Requested { url, destination } => {
                        let Some(task) = pending.as_mut() else {
                            return false;
                        };
                        if task.label != view.label() || task.url.is_some() {
                            return false;
                        }
                        task.filename = destination
                            .file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .to_string();
                        task.url = Some(url.to_string());
                        *destination = task.path.clone();
                        true
                    }
                    tauri::webview::DownloadEvent::Finished { url, success, .. } => {
                        if pending.as_ref().is_some_and(|task| {
                            task.label == view.label() && task.url.as_deref() == Some(url.as_str())
                        }) {
                            let task = pending.take().unwrap();
                            let _ = task.reply.send(if success {
                                Ok((task.filename, task.path))
                            } else {
                                Err("文件下载失败".into())
                            });
                        }
                        true
                    }
                    _ => false,
                }
            })
            .on_page_load(move |_, event| {
                if let Ok(mut load) = load_events.lock() {
                    if matches!(event.event(), tauri::webview::PageLoadEvent::Started) {
                        load.generation += 1;
                        load.ready = false;
                    } else {
                        load.ready = true;
                    }
                }
            });
            #[cfg(target_os = "macos")]
            let builder = if let Some(configuration) = _configuration {
                builder.with_webview_configuration(configuration)
            } else {
                builder
            };
            #[cfg(windows)]
            let builder = builder.data_directory(entry.temporary.path().join("webview-profile"));
            let window = builder.build().map_err(|_| "应用内浏览器窗口创建失败")?;
            if entry.cancelled.load(Ordering::SeqCst) {
                let _ = window.destroy();
                return Err("浏览器任务已停止".into());
            }
            Ok(window)
        };
    #[cfg(target_os = "macos")]
    let window = if let Some(previous) = pages
        .tabs
        .get(pages.selected)
        .and_then(|tab| app.get_webview_window(&tab.label))
    {
        let (tx, rx) = oneshot::channel();
        previous
            .as_ref()
            .with_webview(move |platform| {
                // Both the configuration and the builder remain on the main thread.
                // Its private website data store is shared only by this workflow's tabs.
                let configuration = unsafe {
                    (&*platform.inner().cast::<objc2_web_kit::WKWebView>()).configuration()
                };
                let result = build(Some(configuration));
                if let Err(Ok(window)) = tx.send(result) {
                    let _ = window.destroy();
                }
            })
            .map_err(|_| ERROR)?;
        rx.await.map_err(|_| ERROR)??
    } else {
        build(None)?
    };
    #[cfg(not(target_os = "macos"))]
    let window = build(None)?;
    let _ = window;
    pages.tabs.push(Tab {
        label: label.clone(),
        load,
    });
    pages.selected = pages.tabs.len() - 1;
    pages.history.push(label);
    pages.frames.clear();
    Ok(pages.selected)
}

async fn dom(
    window: &WebviewWindow,
    action: &str,
    p: &Value,
    frames: &[Value],
    deadline: Instant,
) -> Result<Value, String> {
    loop {
        if Instant::now() >= deadline {
            return Err("等待网页控件超时".into());
        }
        let script = format!(
            "{DOM}\nJSON.stringify(workflowWebviewAction({}, {}, {}))",
            json!(action),
            p,
            json!(frames)
        );
        let text = tokio::time::timeout_at(deadline.into(), evaluate(window, script))
            .await
            .map_err(|_| "等待网页控件超时")?
            .map_err(|_| ERROR)?;
        // Native evaluate serializes a JavaScript string as JSON too.
        let encoded: Value = serde_json::from_str(&text).map_err(|_| ERROR)?;
        let value: Value =
            serde_json::from_str(encoded.as_str().ok_or(ERROR)?).map_err(|_| ERROR)?;
        if let Some(error) = value["error"].as_str() {
            return Err(match error {
                "selector" => "网页选择器无效",
                "parameters" => "网页动作参数无效",
                "control" => "目标控件不支持该操作",
                "frame" => "内嵌页面已失效或不支持跨域操作",
                "action" => "应用内窗口不支持该动作",
                _ => ERROR,
            }
            .into());
        }
        if value["pending"] != true {
            return value.get("value").cloned().ok_or_else(|| ERROR.into());
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

async fn navigate(
    window: &WebviewWindow,
    load: &Arc<Mutex<Load>>,
    url: &url::Url,
    wait: &str,
    deadline: Instant,
) -> Result<Value, String> {
    if !["load", "domcontentloaded", "networkidle", "commit"].contains(&wait) {
        return Err("页面等待方式无效".into());
    }
    let previous = dom(window, "info", &json!({}), &[], deadline).await.ok();
    let previous_id = previous
        .as_ref()
        .and_then(|info| info["document_id"].as_str())
        .map(str::to_owned);
    let same_document = previous
        .as_ref()
        .and_then(|info| info["current_url"].as_str())
        .and_then(|value| url::Url::parse(value).ok())
        .is_some_and(|mut current| {
            let changed = &current != url;
            let mut target = url.clone();
            current.set_fragment(None);
            target.set_fragment(None);
            changed && current == target
        });
    let before = load.lock().map_err(|_| ERROR)?.generation;
    window.navigate(url.clone()).map_err(|_| "网页打开失败")?;
    let mut idle = Instant::now();
    loop {
        if Instant::now() >= deadline {
            return Err("网页打开超时".into());
        }
        let (started, ready) = {
            let state = load.lock().map_err(|_| ERROR)?;
            (state.generation > before, state.ready)
        };
        if started || same_document {
            if let Ok(info) = dom(window, "info", &json!({}), &[], deadline).await {
                let committed = info["current_url"] != "about:blank"
                    && (previous_id.as_deref() != info["document_id"].as_str()
                        || same_document && info["current_url"].as_str() == Some(url.as_str()));
                if committed
                    && (wait == "commit"
                        || wait == "domcontentloaded" && info["ready"] != "loading"
                        || ready && info["ready"] == "complete")
                {
                    if wait != "networkidle"
                        || info["pending"] == 0 && idle.elapsed() >= Duration::from_millis(500)
                    {
                        return Ok(
                            json!({"current_url": info["current_url"], "title": info["title"], "wait_until": wait}),
                        );
                    }
                }
                if info["pending"] != 0 {
                    idle = Instant::now();
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

async fn run(
    app: &AppHandle,
    entry: &Arc<Session>,
    pages: &mut PageState,
    request: &Step,
) -> Result<Value, String> {
    let p = &request.parameters;
    let action = request.action.as_str();
    if action == "replace_page_resource" {
        return Err("应用内窗口不支持页面资源替换，请选择本机浏览器".into());
    }
    // Reject invalid targets before allocating a visible blank window.
    let target = match action {
        "open_browser" if p.get("url").map_or(true, |url| url == "") => None,
        "open_browser" | "navigate_to_url" | "open_tab" | "inspect_page" => {
            Some(public_url(p["url"].as_str().ok_or("缺少网页地址")?).await?)
        }
        _ => None,
    };
    if action == "inspect_page" {
        let url = target.as_ref().ok_or("缺少网页地址")?;
        if url.query().is_some()
            || url.fragment().is_some()
            || ![80, 443].contains(&url.port_or_known_default().unwrap())
        {
            return Err("页面识别地址无效".into());
        }
        pages.inspection_origin = Some(url.origin().ascii_serialization());
    }
    if action == "open_browser" {
        pages.timeout = Duration::from_secs_f64(number(p, "timeout_seconds", 15., 1., 60.)?);
    }
    let deadline = Instant::now()
        + if action == "wait_element" || action == "enter_frame" {
            Duration::from_secs_f64(number(
                p,
                "timeout",
                if action == "wait_element" {
                    10.
                } else {
                    pages.timeout.as_secs_f64()
                },
                0.1,
                90.,
            )?)
        } else {
            pages.timeout
        };
    let width = number(p, "viewport_width", pages.width, 320., 3840.)?;
    let height = number(p, "viewport_height", pages.height, 320., 2160.)?;
    if action == "open_browser" {
        pages.width = width;
        pages.height = height;
    }
    if pages.tabs.is_empty() {
        create_tab(app, entry, pages, width, height).await?;
    }
    if pages.selected >= pages.tabs.len() {
        return Err("当前标签页已关闭".into());
    }
    let mut window = app
        .get_webview_window(&pages.tabs[pages.selected].label)
        .ok_or("应用内浏览器窗口已关闭")?;
    if !pages.frames.is_empty() {
        let info = dom(&window, "info", &json!({}), &[], deadline).await?;
        if info["document_id"].as_str() != Some(&pages.frame_document) {
            pages.frames.clear();
        }
    }
    if ["click_element", "press_key"].contains(&action) {
        pages.before_interaction = pages.tabs.last().map(|tab| tab.label.clone());
    } else if action != "switch_tab" {
        pages.before_interaction = None;
    }
    let value = match action {
        "open_browser" | "navigate_to_url" | "open_tab" | "inspect_page" => {
            pages.frames.clear();
            if action == "open_tab" {
                create_tab(app, entry, pages, width, height).await?;
                window = app
                    .get_webview_window(&pages.tabs[pages.selected].label)
                    .ok_or(ERROR)?;
            }
            if action == "open_browser" {
                window
                    .set_size(tauri::LogicalSize::new(width, height))
                    .map_err(|_| ERROR)?;
            }
            let wait = p["wait_until"].as_str().unwrap_or("load");
            let value = if let Some(url) = target {
                let load = &pages.tabs[pages.selected].load;
                if action != "navigate_to_url" {
                    navigate(&window, load, &url, wait, deadline).await?
                } else {
                    let attempts = number(p, "max_retries", 1., 1., 10.)? as usize;
                    let retry_delay =
                        Duration::from_secs_f64(number(p, "retry_delay", 2., 1., 30.)?);
                    let mut attempt = 1;
                    loop {
                        let result =
                            navigate(&window, load, &url, wait, Instant::now() + pages.timeout)
                                .await;
                        match result {
                            Err(error)
                                if attempt < attempts
                                    && matches!(
                                        error.as_str(),
                                        "网页打开失败" | "网页打开超时"
                                    ) =>
                            {
                                attempt += 1;
                                tokio::time::sleep(retry_delay).await;
                            }
                            result => break result?,
                        }
                    }
                }
            } else {
                json!({"browser": "WebView", "message": "应用内浏览器已打开"})
            };
            if action == "inspect_page" {
                dom(&window, action, p, &[], deadline).await?
            } else if action == "open_tab" {
                json!({"tab_index": pages.selected + 1, "tab_count": pages.tabs.len()})
            } else {
                value
            }
        }
        "switch_tab" => {
            let before = pages.before_interaction.take();
            loop {
                let popup = {
                    let mut queue = entry.popups.lock().map_err(|_| ERROR)?;
                    if queue.is_empty() {
                        None
                    } else {
                        Some(queue.remove(0))
                    }
                };
                if let Some(url) = popup {
                    let url = public_url(&url).await?;
                    create_tab(app, entry, pages, width, height).await?;
                    let tab = &pages.tabs[pages.selected];
                    let view = app.get_webview_window(&tab.label).ok_or(ERROR)?;
                    navigate(&view, &tab.load, &url, "load", deadline).await?;
                    continue;
                }
                let index = if p.get("tab_index").is_none() {
                    pages.tabs.len() - 1
                } else {
                    number(p, "tab_index", 1., 1., 8.)? as usize - 1
                };
                let waiting_popup = p.get("tab_index").is_none()
                    && before.as_ref().is_some_and(|before| {
                        pages.tabs.last().is_some_and(|tab| &tab.label == before)
                    });
                if index < pages.tabs.len() && !waiting_popup {
                    pages.selected = index;
                    pages.frames.clear();
                    let tab = &pages.tabs[index];
                    app.get_webview_window(&tab.label)
                        .ok_or("标签页已关闭")?
                        .set_focus()
                        .map_err(|_| ERROR)?;
                    pages.history.retain(|label| label != &tab.label);
                    pages.history.push(tab.label.clone());
                    break json!({"tab_index": index + 1, "tab_count": pages.tabs.len()});
                }
                if Instant::now() >= deadline {
                    return Err("等待新标签页超时".into());
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }
        "close_tab" => {
            if pages.tabs.len() == 1 {
                return Err("不能关闭最后一个标签页".into());
            }
            let removed = pages.tabs.remove(pages.selected);
            pages.history.retain(|label| label != &removed.label);
            window.destroy().map_err(|_| ERROR)?;
            pages.selected = pages
                .history
                .last()
                .and_then(|label| pages.tabs.iter().position(|tab| &tab.label == label))
                .unwrap_or(pages.tabs.len() - 1);
            pages.frames.clear();
            json!({"tab_index": pages.selected + 1, "tab_count": pages.tabs.len()})
        }
        "exit_frame" => {
            match p["target"].as_str().unwrap_or("main") {
                "parent" => {
                    pages.frames.pop();
                }
                "main" => pages.frames.clear(),
                _ => return Err("返回位置无效".into()),
            }
            json!({"frame_depth": pages.frames.len()})
        }
        "enter_frame" => {
            if pages.frames.len() >= 6 {
                return Err("内嵌页面最多 6 层".into());
            }
            let id = format!(
                "{:x}",
                Sha256::digest(
                    format!("{}|{}|{}", entry.prefix, now(), pages.frames.len()).as_bytes()
                )
            );
            let mut params = p.clone();
            params["frame_id"] = json!(id);
            pages.frame_document = dom(&window, "info", &json!({}), &[], deadline).await?
                ["document_id"]
                .as_str()
                .ok_or(ERROR)?
                .to_string();
            let value = dom(&window, action, &params, &pages.frames, deadline).await?;
            pages
                .frames
                .push(json!({"selector": p["selector"], "id": id}));
            value
        }
        "wait_delay" => {
            let random = p["delay_type"] == "random";
            let min = number(
                p,
                if random { "min_seconds" } else { "seconds" },
                1.,
                0.1,
                300.,
            )?;
            let max = number(
                p,
                if random { "max_seconds" } else { "seconds" },
                min,
                min,
                300.,
            )?;
            let fraction = (now() % 1_000) as f64 / 1_000.;
            let seconds = min + fraction * (max - min);
            tokio::time::sleep(Duration::from_secs_f64(seconds)).await;
            json!({"actual_delay": seconds, "delay_type": if random {"random"} else {"fixed"}})
        }
        "capture_screenshot" => {
            let info = dom(&window, "info", p, &pages.frames, deadline).await?;
            let image = crate::webview_capture::capture(&window, p, &info).await?;
            if image.len() > 6 * 1024 * 1024 || !image.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err("截图大小或格式无效".into());
            }
            json!({"image": base64::engine::general_purpose::STANDARD.encode(image)})
        }
        "download_file" => {
            let (reply, result) = oneshot::channel();
            *entry.download.lock().map_err(|_| ERROR)? = Some(Download {
                label: window.label().into(),
                path: entry.temporary.path().join(format!("download-{}", now())),
                filename: String::new(),
                url: None,
                reply,
            });
            dom(
                &window,
                "click_element",
                &json!({"selector": p["selector"]}),
                &pages.frames,
                deadline,
            )
            .await?;
            let (filename, path) = tokio::time::timeout_at(deadline.into(), result)
                .await
                .map_err(|_| "文件下载超时")?
                .map_err(|_| "下载任务已停止")??;
            if filename.is_empty()
                || filename.len() > 255
                || filename
                    .chars()
                    .any(|c| c.is_control() || "/\\:".contains(c))
            {
                return Err("下载文件名无效".into());
            }
            let metadata = tokio::fs::metadata(&path)
                .await
                .map_err(|_| "下载文件不存在")?;
            if metadata.len() == 0 || metadata.len() > MAX_DOWNLOAD {
                return Err("下载文件为空或超过 10 MB".into());
            }
            let bytes = tokio::fs::read(&path)
                .await
                .map_err(|_| "下载文件读取失败")?;
            let _ = tokio::fs::remove_file(path).await;
            json!({"download": {"filename": filename, "size": bytes.len(), "content_base64": base64::engine::general_purpose::STANDARD.encode(&bytes), "sha256": format!("{:x}", Sha256::digest(&bytes))}})
        }
        "click_element" => {
            let values = if let Some(list) = p["selector"].as_array() {
                list.clone()
            } else {
                p["selector"]
                    .as_str()
                    .ok_or("缺少点击目标")?
                    .lines()
                    .filter(|line| !line.trim().is_empty())
                    .map(|line| json!(line.trim()))
                    .collect()
            };
            if values.is_empty() || values.len() > 256 {
                return Err("点击目标无效".into());
            }
            let count = number(
                p,
                "random_count",
                values.len() as f64,
                1.,
                values.len() as f64,
            )? as usize;
            let mut remaining = values;
            let mut clicked = vec![];
            for _ in 0..count {
                let index = if p.get("random_count").is_some() {
                    now() as usize % remaining.len()
                } else {
                    0
                };
                let selector = remaining.remove(index);
                let mut params = p.clone();
                params["selector"] = selector.clone();
                let result = dom(&window, action, &params, &pages.frames, deadline).await?;
                if result["clicked_count"] == 1 {
                    clicked.push(selector);
                }
                tokio::time::sleep(Duration::from_millis(80)).await;
            }
            json!({"clicked_count": clicked.len(), "skipped": clicked.is_empty(), "clicked_selectors": clicked})
        }
        "upload_file" => {
            let file = &p["file"];
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(file["base64"].as_str().ok_or("上传文件无效")?)
                .map_err(|_| "上传文件无效")?;
            let filename = file["filename"].as_str().ok_or("上传文件名无效")?;
            if bytes.is_empty()
                || bytes.len() > MAX_DOWNLOAD as usize
                || Some(bytes.len() as u64) != file["size"].as_u64()
                || file["sha256"] != format!("{:x}", Sha256::digest(&bytes))
                || filename
                    .chars()
                    .any(|c| c.is_control() || "/\\".contains(c))
            {
                return Err("上传文件校验失败".into());
            }
            dom(&window, action, p, &pages.frames, deadline).await?
        }
        "get_element"
        | "get_text"
        | "input_text"
        | "select_dropdown"
        | "scroll_page"
        | "press_key"
        | "click_if_element_exists"
        | "wait_element" => dom(&window, action, p, &pages.frames, deadline).await?,
        _ => return Err("未知的本地浏览器动作".into()),
    };
    let mut value = value;
    value["success"] = json!(true);
    Ok(value)
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != "main"
        || !matches!(
            event,
            WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
        )
    {
        return;
    }
    let state = window.app_handle().state::<Webviews>();
    let keys = state
        .0
        .lock()
        .map(|sessions| sessions.keys().cloned().collect::<Vec<_>>())
        .unwrap_or_default();
    for (owner, session) in keys {
        close(window.app_handle(), &owner, &session);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_http_targets_are_accepted() {
        for value in [
            "file:///tmp/a",
            "https://a:b@example.com/",
            "https://localhost/",
            "http://127.0.0.1/",
            "http://10.2.3.4/",
            "http://[::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://100.64.0.1/",
        ] {
            assert!(web_url(value).is_err(), "{value}");
        }
        assert!(web_url("https://example.com/").is_ok());
    }
}
