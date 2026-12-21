//! Opt-in native integration bridge. It is not registered in the desktop app.
#![allow(dead_code)]
#[path = "../src/browser_component.rs"]
mod browser_component;
#[path = "../src/microsoft_window.rs"]
mod microsoft_window;
#[path = "../src/webview_capture.rs"]
mod webview_capture;
#[path = "../src/workflow_browser.rs"]
mod workflow_browser;
#[path = "../src/workflow_files.rs"]
mod workflow_files;
#[path = "../src/workflow_webview.rs"]
mod workflow_webview;

use serde_json::{json, Value};
use tauri::Manager;
use tokio::io::{AsyncBufReadExt, BufReader};

const FIXTURE: &str = r#"(()=>{
  localStorage.setItem('qa-shared', 'session-only');document.cookie='qa_shared=session-only;path=/';
  document.head.innerHTML='<meta charset="UTF-8"><style>body{font:16px sans-serif;padding:24px}input,button,select{display:block;margin:12px;padding:8px}iframe{height:180px;width:400px}main{min-height:600px}</style>';
  document.body.innerHTML='<main><form id="form"><label for="order">订单号</label><input id="order"><button id="next" type="submit">查询</button><span id="count">0</span><output id="status"></output></form><select id="choice"><option value="a">选项甲</option><option value="b">选项乙</option></select><input id="upload" type="file"><output id="uploaded"></output><input id="private" type="password" value="synthetic-private"><input id="secret" value="synthetic-input-value"><a id="download" download="invoice.txt">下载</a><iframe id="frame" srcdoc="<label for=inner>框内输入</label><input id=inner><output id=inside>框内文字</output>"></iframe></main>';
  let clicks=0;
  document.querySelector('#form').onsubmit=e=>{e.preventDefault();document.querySelector('#count').textContent=String(++clicks);
    if(!window.__qaNoChange)setTimeout(()=>{history.pushState({},'', '/result');const result=document.querySelector('#status');result.id='done';result.textContent=document.querySelector('#order').value+' · 已发货'},150)};
  document.querySelector('#upload').onchange=e=>{document.querySelector('#uploaded').textContent=e.target.files[0]?.name||''};
  document.querySelector('#download').href=URL.createObjectURL(new Blob(['QA-18 invoice'],{type:'text/plain'}));
})()"#;

async fn handle(app: &tauri::AppHandle, command: Value) -> Result<Value, String> {
    let owner = command["owner"].as_str().unwrap_or("native-test|17");
    let session = command["session"].as_str().unwrap_or("");
    match command["kind"].as_str().unwrap_or("step") {
        "storage_probe" => {
            use sha2::{Digest, Sha256};
            let prefix = format!(
                "workflow-webview-{:x}",
                Sha256::digest(format!("{owner}|{session}").as_bytes())
            );
            let mut views = app
                .webview_windows()
                .into_values()
                .filter(|view| view.label().starts_with(&prefix))
                .collect::<Vec<_>>();
            views.sort_by_key(|view| view.label().to_string());
            let index = command["tab_index"].as_u64().unwrap_or(1) as usize - 1;
            let view = views.get(index).ok_or("测试标签页不存在")?;
            let result = microsoft_window::evaluate(view, "(()=>({storage:localStorage.getItem('qa-shared'),cookie:(document.cookie.match(/(?:^|; )qa_shared=([^;]*)/)||[])[1]||null}))()".into()).await?;
            serde_json::from_str(&result).map_err(|_| "读取测试登录态失败".into())
        }
        "close" => {
            workflow_browser::close_workflow_browser(
                app.clone(),
                app.state(),
                app.get_webview_window("main").ok_or("主窗口不存在")?,
                owner.into(),
                session.into(),
            );
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            Ok(json!({"success": true}))
        }
        "windows" => Ok(
            json!({"count": app.webview_windows().keys().filter(|key| key.starts_with("workflow-webview-")).count()}),
        ),
        "fixture" => {
            let view = app
                .webview_windows()
                .into_values()
                .find(|view| view.label().starts_with("workflow-webview-"))
                .ok_or("原生窗口未创建")?;
            view.eval(FIXTURE).map_err(|_| "安装本地样例失败")?;
            if command["nochange"] == true {
                view.eval("window.__qaNoChange=true")
                    .map_err(|_| "安装本地样例失败")?;
            }
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            Ok(json!({"success": true}))
        }
        "step" | "native_step" | "foreign_step" => {
            let native = command["kind"] == "native_step";
            let foreign = command["kind"] == "foreign_step";
            let request = serde_json::from_value(command).map_err(|_| "原生测试参数无效")?;
            if native {
                return workflow_webview::execute(app.clone(), request).await;
            }
            if foreign {
                let window = app
                    .webview_windows()
                    .into_values()
                    .find(|view| view.label().starts_with("workflow-webview-"))
                    .ok_or("网页窗口未创建")?;
                return workflow_browser::workflow_browser_step(
                    app.clone(),
                    app.state(),
                    window,
                    request,
                )
                .await;
            }
            workflow_browser::workflow_browser_step(
                app.clone(),
                app.state(),
                app.get_webview_window("main").ok_or("主窗口不存在")?,
                request,
            )
            .await
        }
        _ => Err("测试指令无效".into()),
    }
}

fn main() {
    tauri::Builder::default()
        .manage(workflow_browser::Browsers::default())
        .manage(workflow_webview::Webviews::default())
        .on_window_event(workflow_webview::on_window_event)
        .setup(|app| {
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.navigate("about:blank".parse().unwrap());
                let _ = main.hide();
            }
            let app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut input = BufReader::new(tokio::io::stdin()).lines();
                while let Ok(Some(line)) = input.next_line().await {
                    let reply = match serde_json::from_str::<Value>(&line) {
                        Ok(command) => match handle(&app, command).await {
                            Ok(value) => json!({"ok": true, "result": value}),
                            Err(error) => json!({"ok": false, "error": error}),
                        },
                        Err(_) => json!({"ok": false, "error": "测试输入不是 JSON"}),
                    };
                    println!("WEBVIEW_REPLY {reply}");
                }
                app.exit(0);
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("cannot start native WebView integration bridge");
}
