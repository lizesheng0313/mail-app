//! Visible native WebView smoke test; uses synthetic controls and no credentials.
//! Run with `cargo run --example microsoft_window_smoke` from src-tauri.
#[path = "../src/microsoft_window.rs"]
mod microsoft_window;

use serde_json::{json, Value};
use std::time::Duration;
use tauri::Manager;

const SESSION: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ENTRY: &str = "https://account.live.com/proofs/Add?mkt=zh-CN&apt=2";
const FIXTURE: &str = r#"(()=>{
  document.body.innerHTML='<main><input id="qa-input"><button id="qa-submit" type="button">查询</button><output id="qa-result"></output></main>';
  document.querySelector('#qa-submit').onclick=()=>{
    const value=document.querySelector('#qa-input').value;
    setTimeout(()=>{document.querySelector('#qa-result').textContent=value+' · 已发货';
      const done=document.createElement('div');done.id='qa-done';done.textContent='完成';document.body.append(done)},150);
  };
})()"#;

async fn step(app: &tauri::AppHandle, operation: &str, fields: Value) -> Result<Value, String> {
    let mut value = json!({
        "session": SESSION,
        "start": operation == "open",
        "expires_at": chrono::Utc::now().timestamp_millis() as u64 + 60_000,
        "operation": operation,
    });
    value
        .as_object_mut()
        .unwrap()
        .extend(fields.as_object().unwrap().clone());
    let request = serde_json::from_value(value).map_err(|_| "测试参数无效".to_string())?;
    microsoft_window::microsoft_window_step(
        app.clone(),
        app.get_webview_window("main").ok_or("主窗口不存在")?,
        request,
    )
    .await
}

async fn smoke(app: tauri::AppHandle) -> Result<(), String> {
    step(&app, "open", json!({"url": ENTRY})).await?;
    if step(&app, "open", json!({"url": ENTRY})).await.is_ok() {
        return Err("重复打开未被拒绝".into());
    }
    let window = app
        .get_webview_window(&format!("ms-binding-{SESSION}"))
        .ok_or("未创建真实 WebView")?;
    let location = step(&app, "location", json!({})).await?;
    if location["url"] == "about:blank" {
        return Err("微软入口为空白页".into());
    }
    let body = step(&app, "inspect", json!({"selector": "body"})).await?;
    if body["value"]["text"]
        .as_str()
        .unwrap_or("")
        .trim()
        .is_empty()
    {
        return Err("微软入口没有正文".into());
    }
    println!("WEBVIEW_SMOKE microsoft_entry=passed");
    window.eval(FIXTURE).map_err(|_| "测试控件创建失败")?;
    let mut ready = false;
    for _ in 0..30 {
        let result = step(&app, "inspect", json!({"selector": "#qa-input"})).await?;
        if result["value"]["visible"] == true {
            ready = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    if !ready {
        return Err("测试控件不可见".into());
    }
    step(
        &app,
        "fill",
        json!({"selector": "#qa-input", "text": "QA-18"}),
    )
    .await?;
    step(&app, "click", json!({"selector": "#qa-submit"})).await?;
    let mut finished = false;
    for _ in 0..30 {
        let result = step(&app, "inspect", json!({"selector": "#qa-done"})).await?;
        if result["value"]["visible"] == true {
            finished = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    if !finished {
        return Err("等待测试结果超时".into());
    }
    let result = step(&app, "inspect", json!({"selector": "body"})).await?;
    if !result["value"]["text"]
        .as_str()
        .unwrap_or("")
        .contains("QA-18 · 已发货")
    {
        return Err("输入和点击结果不符".into());
    }
    println!("WEBVIEW_SMOKE fill_click_wait_read=passed");
    microsoft_window::microsoft_window_close(
        app.clone(),
        app.get_webview_window("main").ok_or("主窗口不存在")?,
        SESSION.into(),
    );
    for _ in 0..30 {
        if app
            .get_webview_window(&format!("ms-binding-{SESSION}"))
            .is_none()
        {
            println!("WEBVIEW_SMOKE close=passed");
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Err("测试窗口未释放".into())
}

fn main() {
    tauri::Builder::default()
        .on_window_event(microsoft_window::on_window_event)
        .setup(|app| {
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.navigate("about:blank".parse().unwrap());
                let _ = main.hide();
            }
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let result = smoke(handle.clone()).await;
                let code = match result {
                    Ok(()) => 0,
                    Err(error) => {
                        eprintln!("WEBVIEW_SMOKE failed: {error}");
                        1
                    }
                };
                if let Some(main) = handle.get_webview_window("main") {
                    microsoft_window::microsoft_window_close(handle.clone(), main, SESSION.into());
                }
                handle.exit(code);
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("cannot start native WebView smoke test");
}
