use serde_json::Value;
use std::time::Duration;
use tauri::WebviewWindow;

pub(crate) async fn capture(
    window: &WebviewWindow,
    parameters: &Value,
    info: &Value,
) -> Result<Vec<u8>, String> {
    let original = window.inner_size().map_err(|_| "无法读取窗口尺寸")?;
    let scale = window.scale_factor().map_err(|_| "无法读取窗口尺寸")?;
    let has_selector = parameters["selector"]
        .as_str()
        .is_some_and(|selector| !selector.is_empty());
    let full = parameters["full_page"] != false && !has_selector;
    let height = info["height"]
        .as_f64()
        .unwrap_or(original.height as f64 / scale);
    if full && height > 12000. {
        return Err("完整页面截图高度超过 12000 像素".into());
    }
    if full {
        window
            .set_size(tauri::LogicalSize::new(
                original.width as f64 / scale,
                height,
            ))
            .map_err(|_| "无法调整截图尺寸")?;
    }
    tokio::time::sleep(Duration::from_millis(100)).await;
    let rect = info.get("rect").cloned();
    if has_selector && rect.is_none() {
        if full {
            let _ = window.set_size(original);
        }
        return Err("截图元素不存在".into());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    let sent = window
        .as_ref()
        .with_webview(move |platform| platform_capture(&platform, rect, tx));
    let result = async {
        if sent.is_err() {
            return Err("页面截图失败".into());
        }
        tokio::time::timeout(Duration::from_secs(20), rx)
            .await
            .map_err(|_| "页面截图超时".to_string())?
            .map_err(|_| "页面截图失败".to_string())?
    }
    .await;
    if full {
        let _ = window.set_size(original);
    }
    result
}

#[cfg(target_os = "macos")]
fn platform_capture(
    platform: &tauri::webview::PlatformWebview,
    rect: Option<Value>,
    tx: tokio::sync::oneshot::Sender<Result<Vec<u8>, String>>,
) {
    use block2::RcBlock;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError, NSPoint, NSRect, NSSize};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
    // with_webview invokes this on the main thread; both native objects stay on it.
    unsafe {
        let view: &WKWebView = &*platform.inner().cast();
        let Some(mtm) = MainThreadMarker::new() else {
            let _ = tx.send(Err("页面截图失败".into()));
            return;
        };
        let config = WKSnapshotConfiguration::new(mtm);
        if let Some(rect) = rect {
            config.setRect(NSRect::new(
                NSPoint::new(
                    rect["x"].as_f64().unwrap_or(0.),
                    rect["y"].as_f64().unwrap_or(0.),
                ),
                NSSize::new(
                    rect["width"].as_f64().unwrap_or(1.),
                    rect["height"].as_f64().unwrap_or(1.),
                ),
            ));
        }
        let reply = std::sync::Mutex::new(Some(tx));
        let handler = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
            let result = image
                .as_ref()
                .and_then(|image| image.TIFFRepresentation())
                .and_then(|data| NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &data))
                .and_then(|bitmap| {
                    bitmap.representationUsingType_properties(
                        NSBitmapImageFileType::PNG,
                        &NSDictionary::new(),
                    )
                })
                .map(|data| data.to_vec())
                .ok_or_else(|| "页面截图失败".to_string());
            if let Some(tx) = reply.lock().ok().and_then(|mut reply| reply.take()) {
                let _ = tx.send(result);
            }
        });
        view.takeSnapshotWithConfiguration_completionHandler(Some(&config), &handler);
    }
}

#[cfg(windows)]
fn platform_capture(
    platform: &tauri::webview::PlatformWebview,
    rect: Option<Value>,
    tx: tokio::sync::oneshot::Sender<Result<Vec<u8>, String>>,
) {
    use base64::Engine;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;
    unsafe {
        let Ok(core) = platform.controller().CoreWebView2() else {
            let _ = tx.send(Err("页面截图失败".into()));
            return;
        };
        let mut parameters = serde_json::json!({"format": "png", "captureBeyondViewport": true});
        if let Some(mut rect) = rect {
            rect["scale"] = serde_json::json!(1);
            parameters["clip"] = rect;
        }
        let _ = core.CallDevToolsProtocolMethod(
            &HSTRING::from("Page.captureScreenshot"),
            &HSTRING::from(parameters.to_string()),
            &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |_error, result| {
                let result = serde_json::from_str::<Value>(&result)
                    .ok()
                    .and_then(|value| {
                        value["data"].as_str().and_then(|value| {
                            base64::engine::general_purpose::STANDARD.decode(value).ok()
                        })
                    })
                    .ok_or_else(|| "页面截图失败".to_string());
                let _ = tx.send(result);
                Ok(())
            })),
        );
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn platform_capture(
    _platform: &tauri::webview::PlatformWebview,
    _rect: Option<Value>,
    tx: tokio::sync::oneshot::Sender<Result<Vec<u8>, String>>,
) {
    let _ = tx.send(Err("当前平台不支持应用内截图".into()));
}
