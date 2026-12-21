// 模块声明
mod commands;
mod desktop_mail_watch;
mod desktop_sync_store;
mod local_api_server;
mod mail;
mod oauth_callback_server;
mod workflow_files;
mod workflow_browser;
mod workflow_webview;
mod webview_capture;
mod auxiliary_browser;
mod microsoft_window;
mod browser_component;

use commands::{add_external_mailbox, check_for_update, download_and_install_update, download_attachment, fetch_emails, get_attachment_path, is_tauri, open_external_url, open_local_attachment, recover_and_fetch_external_mailbox, recover_external_mailbox_session, refresh_oauth2_token_locally, send_smtp_email};
use local_api_server::start_local_api_server;
use desktop_mail_watch::{start_imap_watch, stop_all_imap_watches, stop_imap_watch, DesktopMailWatchState};
use oauth_callback_server::start_oauth_callback_server;
#[cfg(debug_assertions)]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DesktopMailWatchState::default())
        .manage(workflow_browser::Browsers::default())
        .manage(workflow_webview::Webviews::default())
        .manage(auxiliary_browser::Bindings::default())
        .on_window_event(|window, event| {
            microsoft_window::on_window_event(window, event);
            workflow_webview::on_window_event(window, event);
        })
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(log::LevelFilter::Info)
                    .build(),
            )?;
            start_oauth_callback_server(app.handle().clone());
            commands::initialize_mailbox_events(app.handle().clone());
            start_local_api_server();
            #[cfg(debug_assertions)]
            if let Some(window) = app.get_webview_window("main") {
                window.open_devtools();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            add_external_mailbox,
            fetch_emails,
            start_imap_watch,
            stop_imap_watch,
            stop_all_imap_watches,
            recover_and_fetch_external_mailbox,
            recover_external_mailbox_session,
            refresh_oauth2_token_locally,
            is_tauri,
            check_for_update,
            download_and_install_update,
            open_local_attachment,
            get_attachment_path,
            download_attachment,
            open_external_url,
            send_smtp_email,
            workflow_files::workflow_directories,
            workflow_files::add_workflow_directory,
            workflow_files::remove_workflow_directory,
            workflow_files::save_workflow_file,
            workflow_browser::workflow_browser_step,
            workflow_browser::workflow_browser_status,
            auxiliary_browser::auxiliary_browser_step,
            auxiliary_browser::close_auxiliary_browser,
            microsoft_window::microsoft_window_step,
            microsoft_window::microsoft_window_close,
            workflow_browser::close_workflow_browser,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
