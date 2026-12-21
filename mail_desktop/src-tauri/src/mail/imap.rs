use crate::mail::proxy;
use crate::mail::types::{
    classify_external_mailbox_failure, AttachmentData, EmailData, FetchResult, LoginResult,
    RuntimeProxy,
};
use chrono::Utc;
use imap::{extensions::idle::{stop_on_any, SetReadTimeout, WaitOutcome}, Authenticator};
use imap_proto::{Capability, NameAttribute, Response, Status};
use log::{error, info, warn};
use native_tls::TlsStream;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const TCP_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const IO_TIMEOUT: Duration = Duration::from_secs(30);
const IDLE_WAIT_INTERVAL: Duration = Duration::from_secs(25);
pub(crate) const OUTLOOK_DISCONNECTED: &str =
    "微软已授权，但 Outlook IMAP 未连接到邮箱。请在 Outlook 网页版确认邮箱可用并已开启 IMAP。";

fn is_outlook_disconnected(response: &str) -> bool {
    response.to_ascii_lowercase().contains("authenticated but not connected")
}

fn is_netease_imap(host: &str) -> bool {
    matches!(
        host.trim_end_matches('.').to_ascii_lowercase().as_str(),
        "imap.163.com" | "imap.126.com" | "imap.yeah.net" | "imap.vip.163.com" | "imap.vip.126.com"
    )
}

fn identify_mail_client<T: Read + Write>(
    session: &mut imap::Session<T>,
    host: &str,
) -> Result<(), ConnectError> {
    // Keep the established NetEase handshake. For other providers, only use
    // extensions advertised after authentication (IDLE is not ID).
    if !is_netease_imap(host) {
        match session.capabilities() {
            Ok(caps) => {
                let supports_id = caps.iter().any(|cap| {
                    matches!(cap, Capability::Atom(name) if name.eq_ignore_ascii_case("ID"))
                });
                if !supports_id {
                    return Ok(());
                }
            }
            Err(e) => return optional_id_failure(e),
        }
    }
    // RFC 2971. The desktop release build sets tauri.conf.json, not Cargo's package version.
    let config: Value = serde_json::from_str(include_str!("../../tauri.conf.json"))
        .map_err(|_| ConnectError::Other("无法读取客户端版本".into()))?;
    let version = config["version"].as_str().unwrap_or(env!("CARGO_PKG_VERSION"));
    let command = format!(
        r#"ID ("name" "FeiMaoMao Mail" "version" "{version}" "vendor" "FeiMaoMao")"#
    );
    session.run_command_and_check_ok(command).or_else(optional_id_failure)
}

fn optional_id_failure(error: imap::Error) -> Result<(), ConnectError> {
    let text = error.to_string();
    if super::types::is_security_restriction(&text) {
        return Err(ConnectError::Auth(UNSAFE_LOGIN.into()));
    }
    if text.to_ascii_lowercase().contains("imap") && super::types::service_disabled(&text, "imap") {
        return Err(ConnectError::Auth(IMAP_DISABLED.into()));
    }
    // Only a completed rejection leaves the stream usable. SELECT still decides readability.
    match error {
        imap::Error::Bad(_) | imap::Error::No(_) => Ok(()),
        _ => Err(ConnectError::Connection("IMAP 客户端身份响应异常，连接失败".into())),
    }
}

pub(crate) const UNSAFE_LOGIN: &str =
    "邮箱服务商因安全限制拒绝收信（Unsafe Login），请在邮箱网页版确认第三方客户端访问权限。";

const IMAP_DISABLED: &str = "邮箱未开启 IMAP 服务，请在邮箱网页版确认收信设置。";

fn mailbox_denial(message: &str) -> Option<&'static str> {
    if super::types::is_security_restriction(message) {
        Some(UNSAFE_LOGIN)
    } else if super::types::service_disabled(message, "imap") {
        Some(IMAP_DISABLED)
    } else if is_outlook_disconnected(message) {
        Some(OUTLOOK_DISCONNECTED)
    } else {
        None
    }
}

fn login_rejection(error: &imap::Error) -> ConnectError {
    let text = error.to_string().to_ascii_lowercase();
    if let Some(reason) = mailbox_denial(&text) {
        return ConnectError::Auth(reason.into());
    }
    if matches!(error, imap::Error::Io(_) | imap::Error::ConnectionLost) {
        return ConnectError::Connection("IMAP 登录连接失败".into());
    }
    if ["authenticationfailed", "authentication failed", "auth failed", "invalid credentials",
        "invalid password", "wrong password", "login failed", "密码错误", "授权码错误", "用户名错误"]
        .iter().any(|marker| text.contains(marker))
    {
        return ConnectError::Auth("邮箱或授权码错误，请检查后重试".into());
    }
    match error {
        imap::Error::No(_) | imap::Error::Bad(_) => {
            ConnectError::Auth("IMAP 服务器拒绝登录，请检查收信服务和客户端授权码。".into())
        }
        _ => ConnectError::Other("IMAP 登录响应异常".into()),
    }
}

// ── 连接错误分类（决定是否回退到其他策略）──────────────────────

#[derive(Debug)]
enum ConnectError {
    /// TCP 连接失败（端口不通、DNS 错误）→ 跳到下一个端口
    Connection(String),
    /// TLS 握手失败（证书、协议版本）→ 同端口放宽证书再试
    Tls(String),
    /// 认证失败（密码错误）→ 直接返回，不再重试
    Auth(String),
    /// 其他错误 → 继续尝试
    Other(String),
}

impl std::fmt::Display for ConnectError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Connection(s) | Self::Tls(s) | Self::Auth(s) | Self::Other(s) => {
                write!(f, "{}", s)
            }
        }
    }
}

// ── 单次连接尝试 ──────────────────────────────────────────────

// The IMAP builder opens a new socket. Keep the existing proxy and timeout settings.
fn request_starttls<T: Read + Write>(stream: &mut T) -> Result<(), ConnectError> {
    let mut reader = BufReader::new(stream);
    let mut line = Vec::new();
    let mut read_line = |reader: &mut BufReader<&mut T>| {
        line.clear();
        reader.take(8192).read_until(b'\n', &mut line)
            .map_err(|_| ConnectError::Connection("读取 IMAP STARTTLS 响应失败".into()))?;
        Response::from_bytes(&line)
            .map(|(_, response)| response.into_owned())
            .map_err(|_| ConnectError::Other("IMAP STARTTLS 响应无效".into()))
    };
    if !matches!(read_line(&mut reader)?, Response::Data { status: Status::Ok, .. }) {
        return Err(ConnectError::Other("IMAP 服务器未就绪".into()));
    }
    reader.get_mut().write_all(b"tls1 STARTTLS\r\n")
        .map_err(|_| ConnectError::Connection("发送 IMAP STARTTLS 失败".into()))?;
    for _ in 0..16 {
        match read_line(&mut reader)? {
            Response::Done { tag, status: Status::Ok, .. } if tag.0 == "tls1" => return Ok(()),
            Response::Data { status: Status::Bye, .. } | Response::Done { .. } => break,
            _ => continue,
        }
    }
    Err(ConnectError::Other("服务器未接受 IMAP STARTTLS".into()))
}

fn tls_client(
    mut tcp: TcpStream,
    host: &str,
    connector: &native_tls::TlsConnector,
    use_starttls: bool,
) -> Result<imap::Client<TlsStream<TcpStream>>, ConnectError> {
    if use_starttls {
        request_starttls(&mut tcp)?;
    }
    let tls = connector.connect(host, tcp)
        .map_err(|e| ConnectError::Tls(format!("TLS 握手失败: {}", e)))?;
    let mut client = imap::Client::new(tls);
    if !use_starttls {
        client.read_greeting()
            .map_err(|_| ConnectError::Connection("读取 IMAP 问候失败".into()))?;
    }
    Ok(client)
}

fn try_connect_and_login(
    host: &str,
    port: u16,
    email: &str,
    password: &str,
    proxy_config: Option<&RuntimeProxy>,
    accept_invalid_certs: bool,
) -> Result<(imap::Session<TlsStream<TcpStream>>, u16), ConnectError> {
    let use_starttls = port != 993;
    info!(
        "尝试 IMAP {}:{} ({}{})",
        host,
        port,
        if use_starttls { "STARTTLS" } else { "隐式TLS" },
        if accept_invalid_certs {
            ", 放宽证书"
        } else {
            ""
        }
    );

    let connector = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(accept_invalid_certs)
        .min_protocol_version(Some(native_tls::Protocol::Tlsv10))
        .build()
        .map_err(|e| ConnectError::Tls(format!("TLS 初始化失败: {}", e)))?;

    let tcp = proxy::connect_tcp(host, port, proxy_config, TCP_CONNECT_TIMEOUT, IO_TIMEOUT)
        .map_err(ConnectError::Connection)?;

    // 建立 IMAP TLS 客户端
    let client = tls_client(tcp, host, &connector, use_starttls)?;

    let session = login_password(client, host, email, password)?;
    info!("✅ IMAP {}:{} 登录成功", host, port);
    Ok((session, port))
}

fn login_password<T: Read + Write>(
    client: imap::Client<T>,
    host: &str,
    email: &str,
    password: &str,
) -> Result<imap::Session<T>, ConnectError> {
    match client.login(email, password) {
        Ok(mut session) => {
            identify_mail_client(&mut session, host)?;
            Ok(session)
        }
        Err((e, _)) => Err(login_rejection(&e)),
    }
}

// ── 多策略连接：主端口 → 放宽证书 → 备用端口 → 放宽证书 ──────

fn connect_and_login(
    host: &str,
    port: u16,
    email: &str,
    password: &str,
    proxy_config: Option<&RuntimeProxy>,
) -> Result<(imap::Session<TlsStream<TcpStream>>, u16), String> {
    let alt_port: u16 = if port == 993 { 143 } else { 993 };
    let ports = [port, alt_port];
    let mut last_error = String::new();

    for &p in &ports {
        // 严格 TLS
        match try_connect_and_login(host, p, email, password, proxy_config, false) {
            Ok(r) => return Ok(r),
            Err(ConnectError::Auth(msg)) => return Err(msg),
            Err(ConnectError::Tls(msg)) => {
                warn!("{}", msg);
                // TLS 握手失败 → 放宽证书再试
                match try_connect_and_login(host, p, email, password, proxy_config, true) {
                    Ok(r) => {
                        warn!("⚠️ IMAP 放宽证书验证连接成功 {}:{}", host, p);
                        return Ok(r);
                    }
                    Err(ConnectError::Auth(msg)) => return Err(msg),
                    Err(e) => {
                        last_error = e.to_string();
                        continue;
                    }
                }
            }
            Err(e) => {
                last_error = e.to_string();
                continue;
            }
        }
    }

    Err(format!(
        "IMAP 连接失败（已尝试 {}:{} 和 {}:{}）: {}",
        host, port, host, alt_port, last_error
    ))
}

// ── XOAUTH2 认证 ─────────────────────────────────────────────

struct OAuth2Authenticator {
    user: String,
    access_token: String,
}

impl Authenticator for OAuth2Authenticator {
    type Response = String;
    fn process(&self, _data: &[u8]) -> Self::Response {
        format!(
            "user={}\x01auth=Bearer {}\x01\x01",
            self.user, self.access_token
        )
    }
}

fn try_connect_and_xoauth2(
    host: &str,
    port: u16,
    email: &str,
    access_token: &str,
    proxy_config: Option<&RuntimeProxy>,
    accept_invalid_certs: bool,
) -> Result<(imap::Session<TlsStream<TcpStream>>, u16), ConnectError> {
    let use_starttls = port != 993;
    info!(
        "尝试 IMAP XOAUTH2 {}:{} ({}{})",
        host,
        port,
        if use_starttls { "STARTTLS" } else { "隐式TLS" },
        if accept_invalid_certs {
            ", 放宽证书"
        } else {
            ""
        }
    );

    let connector = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(accept_invalid_certs)
        .min_protocol_version(Some(native_tls::Protocol::Tlsv10))
        .build()
        .map_err(|e| ConnectError::Tls(format!("TLS 初始化失败: {}", e)))?;

    let tcp = proxy::connect_tcp(host, port, proxy_config, TCP_CONNECT_TIMEOUT, IO_TIMEOUT)
        .map_err(ConnectError::Connection)?;

    let client = tls_client(tcp, host, &connector, use_starttls)?;

    let auth = OAuth2Authenticator {
        user: email.to_string(),
        access_token: access_token.to_string(),
    };

    match client.authenticate("XOAUTH2", &auth) {
        Ok(session) => {
            info!("✅ IMAP XOAUTH2 {}:{} 认证成功", host, port);
            Ok((session, port))
        }
        Err((e, _)) => {
            if let Some(reason) = mailbox_denial(&e.to_string()) {
                return Err(ConnectError::Auth(reason.into()));
            }
            error!("IMAP XOAUTH2 认证失败 {}:{}", host, port);
            Err(match &e {
                imap::Error::No(_) | imap::Error::Bad(_) => {
                    ConnectError::Auth("OAuth2 认证失败，请重新授权".to_string())
                }
                _ => {
                    let s = e.to_string().to_lowercase();
                    if s.contains("auth") || s.contains("credential") || s.contains("login") {
                        ConnectError::Auth("OAuth2 认证失败，请重新授权".to_string())
                    } else {
                        ConnectError::Other(format!("XOAUTH2 认证失败: {}", e))
                    }
                }
            })
        }
    }
}

fn connect_and_xoauth2(
    host: &str,
    port: u16,
    email: &str,
    access_token: &str,
    proxy_config: Option<&RuntimeProxy>,
) -> Result<(imap::Session<TlsStream<TcpStream>>, u16), String> {
    let alt_port: u16 = if port == 993 { 143 } else { 993 };
    let ports = [port, alt_port];
    let mut last_error = String::new();

    for &p in &ports {
        match try_connect_and_xoauth2(host, p, email, access_token, proxy_config, false) {
            Ok(r) => return Ok(r),
            Err(ConnectError::Auth(msg)) => return Err(msg),
            Err(ConnectError::Tls(msg)) => {
                warn!("{}", msg);
                match try_connect_and_xoauth2(host, p, email, access_token, proxy_config, true) {
                    Ok(r) => {
                        warn!("⚠️ IMAP XOAUTH2 放宽证书验证连接成功 {}:{}", host, p);
                        return Ok(r);
                    }
                    Err(ConnectError::Auth(msg)) => return Err(msg),
                    Err(e) => {
                        last_error = e.to_string();
                        continue;
                    }
                }
            }
            Err(e) => {
                last_error = e.to_string();
                continue;
            }
        }
    }

    Err(format!(
        "IMAP XOAUTH2 连接失败（已尝试 {}:{} 和 {}:{}）: {}",
        host, port, host, alt_port, last_error
    ))
}

// ── 公开接口 ──────────────────────────────────────────────────

/// A dedicated desktop connection waits for IMAP notifications. Fetching uses a separate
/// connection, so the IDLE session never carries message bodies or blocks manual fetches.
pub fn watch_inbox(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    access_token: Option<&str>,
    proxy_config: Option<&RuntimeProxy>,
    cancelled: &AtomicBool,
    mut on_new_mail: impl FnMut(),
    mut on_ready: impl FnMut(),
) -> Result<bool, String> {
    let (mut session, _) = if let Some(token) = access_token {
        connect_and_xoauth2(host, port, email, token, proxy_config)?
    } else {
        connect_and_login(host, port, email, password, proxy_config)?
    };

    let result = watch_inbox_session(&mut session, cancelled, &mut on_new_mail, &mut on_ready);
    let _ = session.logout();
    result
}

fn watch_inbox_session<T: Read + Write + SetReadTimeout>(
    session: &mut imap::Session<T>,
    cancelled: &AtomicBool,
    on_new_mail: &mut impl FnMut(),
    on_ready: &mut impl FnMut(),
) -> Result<bool, String> {

    let supports_idle = session
        .capabilities()
        .map_err(|e| format!("查询 IMAP IDLE 能力失败: {}", e))?
        .has_str("IDLE");
    if !supports_idle {
        return Ok(false);
    }

    let mut previous = session
        .select("INBOX")
        .map_err(|e| mailbox_denial(&e.to_string()).unwrap_or("选择收件箱失败").to_string())?;
    on_ready();

    while !cancelled.load(Ordering::Relaxed) {
        let outcome = session
            .idle()
            .timeout(IDLE_WAIT_INTERVAL)
            .keepalive(false)
            .wait_while(stop_on_any)
            .map_err(|e| format!("IMAP IDLE 中断: {}", e))?;
        if cancelled.load(Ordering::Relaxed) {
            break;
        }
        if outcome == WaitOutcome::MailboxChanged {
            let current = session
                .select("INBOX")
                .map_err(|e| mailbox_denial(&e.to_string()).unwrap_or("重新选择收件箱失败").to_string())?;
            if inbox_has_new_mail(&previous, &current) {
                on_new_mail();
            }
            previous = current;
        }
    }
    Ok(true)
}

fn inbox_has_new_mail(previous: &imap::types::Mailbox, current: &imap::types::Mailbox) -> bool {
    if previous.uid_validity != current.uid_validity {
        return true;
    }
    match (previous.uid_next, current.uid_next) {
        (Some(before), Some(after)) => after > before,
        _ => current.exists > previous.exists,
    }
}

#[cfg(test)]
mod idle_tests {
    use super::{inbox_has_new_mail, watch_inbox_session};
    use imap::types::Mailbox;
    use std::io::{BufRead, BufReader, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    #[test]
    fn only_new_uids_trigger_a_fetch() {
        let mut before = Mailbox::default();
        before.exists = 3;
        before.uid_next = Some(7);
        before.uid_validity = Some(1);
        let mut flags_only = before.clone();
        flags_only.unseen = Some(2);
        let mut new_mail = before.clone();
        new_mail.exists = 4;
        new_mail.uid_next = Some(8);
        assert!(!inbox_has_new_mail(&before, &flags_only));
        assert!(inbox_has_new_mail(&before, &new_mail));
    }

    #[test]
    fn falls_back_to_exists_and_resyncs_after_uid_reset() {
        let mut before = Mailbox::default();
        before.exists = 2;
        before.uid_validity = Some(1);
        let mut new_mail = before.clone();
        new_mail.exists = 3;
        let mut reset = before.clone();
        reset.uid_validity = Some(2);
        assert!(inbox_has_new_mail(&before, &new_mail));
        assert!(inbox_has_new_mail(&before, &reset));
    }

    #[test]
    fn idle_notification_from_local_imap_server_triggers_new_mail_callback() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut writer = stream;
            writer.write_all(b"* OK local IMAP test ready\r\n").unwrap();
            let mut selected = 0;
            let mut idle_tag = String::new();
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 { break; }
                if line.trim() == "DONE" {
                    writer.write_all(format!("{idle_tag} OK IDLE done\r\n").as_bytes()).unwrap();
                    continue;
                }
                let mut parts = line.split_whitespace();
                let tag = parts.next().unwrap_or("");
                match parts.next().unwrap_or("").to_ascii_uppercase().as_str() {
                    "LOGIN" => writer.write_all(format!("{tag} OK LOGIN done\r\n").as_bytes()).unwrap(),
                    "CAPABILITY" => writer.write_all(format!("* CAPABILITY IMAP4rev1 IDLE\r\n{tag} OK CAPABILITY done\r\n").as_bytes()).unwrap(),
                    "SELECT" => {
                        selected += 1;
                        writer.write_all(format!("* {} EXISTS\r\n* OK [UIDVALIDITY 1] valid\r\n* OK [UIDNEXT {}] next\r\n{tag} OK SELECT done\r\n", selected - 1, selected).as_bytes()).unwrap();
                    }
                    "IDLE" => {
                        idle_tag = tag.to_string();
                        writer.write_all(b"+ idling\r\n* 1 EXISTS\r\n").unwrap();
                    }
                    "LOGOUT" => {
                        writer.write_all(format!("* BYE closing\r\n{tag} OK LOGOUT done\r\n").as_bytes()).unwrap();
                        break;
                    }
                    other => panic!("unexpected IMAP command: {other}"),
                }
            }
        });

        let stream = TcpStream::connect(address).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut session = imap::Client::new(stream).login("test@example.test", "password").unwrap();
        let cancelled = Arc::new(AtomicBool::new(false));
        let mut ready_count = 0;
        let mut new_mail_count = 0;
        let stop = cancelled.clone();
        let result = watch_inbox_session(
            &mut session,
            &cancelled,
            &mut || { new_mail_count += 1; stop.store(true, Ordering::Relaxed); },
            &mut || { ready_count += 1; },
        );
        assert_eq!(result.unwrap(), true);
        assert_eq!(ready_count, 1);
        assert_eq!(new_mail_count, 1);
        let _ = session.logout();
        server.join().unwrap();
    }
}

/// IMAP 登录验证
pub async fn verify_login(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    proxy_config: Option<RuntimeProxy>,
) -> Result<LoginResult, String> {
    info!("尝试 IMAP 登录验证: {} -> {}:{}", email, host, port);

    let email = email.to_string();
    let password = password.to_string();
    let host = host.to_string();

    tokio::task::spawn_blocking(move || imap_login_sync(&email, &password, &host, port, proxy_config.as_ref()))
        .await
        .map_err(|e| format!("任务执行失败: {}", e))?
}

fn imap_login_sync(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    proxy_config: Option<&RuntimeProxy>,
) -> Result<LoginResult, String> {
    match connect_and_login(host, port, email, password, proxy_config) {
        Ok((mut session, actual_port)) => {
            let readable_result = verify_imap_can_read_mailbox(&mut session);
            let _ = session.logout();
            match readable_result {
                Ok(()) => Ok(LoginResult {
                    success: true,
                    message: "登录验证成功".to_string(),
                    failure_kind: None,
                    protocol: Some("imap".to_string()),
                    host: Some(host.to_string()),
                    port: Some(actual_port),
                    smtp_host: None,
                    smtp_port: None,
                    smtp_checked: false,
                    smtp_verified: false,
                    smtp_error: None,
                }),
                Err(message) => Ok(LoginResult {
                    success: false,
                    failure_kind: Some("mailbox".to_string()),
                    message,
                    protocol: Some("imap".to_string()),
                    host: Some(host.to_string()),
                    port: Some(actual_port),
                    smtp_host: None,
                    smtp_port: None,
                    smtp_checked: false,
                    smtp_verified: false,
                    smtp_error: None,
                }),
            }
        }
        Err(msg) => Ok(LoginResult {
            success: false,
            failure_kind: Some(classify_external_mailbox_failure(&msg)),
            message: msg,
            protocol: Some("imap".to_string()),
            host: Some(host.to_string()),
            port: Some(port),
            smtp_host: None,
            smtp_port: None,
            smtp_checked: false,
            smtp_verified: false,
            smtp_error: None,
        }),
    }
}

fn verify_imap_can_read_mailbox<T: Read + Write>(session: &mut imap::Session<T>) -> Result<(), String> {
    let mailboxes = list_sync_candidate_mailboxes(session);
    let mut errors = Vec::new();

    for mailbox in mailboxes {
        match session.select(&mailbox) {
            // The caller logs out immediately. CLOSE could expunge messages marked Deleted.
            Ok(_) => return Ok(()),
            Err(e) => {
                if let Some(reason) = mailbox_denial(&e.to_string()) {
                    return Err(reason.into());
                }
                errors.push(format!("{}: {}", mailbox, e));
            }
        }
    }

    Err(format!(
        "IMAP 登录成功但无法读取邮箱文件夹：{}",
        if errors.is_empty() {
            "没有可读取文件夹".to_string()
        } else {
            errors.join("；")
        }
    ))
}

/// IMAP 收取邮件
pub async fn fetch_emails(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    limit: usize,
    fetch_oldest: bool,
    proxy_config: Option<RuntimeProxy>,
    sync_cursor: Option<Value>,
) -> Result<FetchResult, String> {
    info!("开始 IMAP 收取邮件: {} -> {}:{}", email, host, port);

    let email = email.to_string();
    let password = password.to_string();
    let host = host.to_string();

    tokio::task::spawn_blocking(move || {
        imap_fetch_sync(
            &email,
            &password,
            &host,
            port,
            limit,
            fetch_oldest,
            proxy_config.as_ref(),
            sync_cursor.as_ref(),
        )
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?
}

/// IMAP XOAUTH2 收取邮件
pub async fn fetch_emails_oauth2(
    email: &str,
    access_token: &str,
    host: &str,
    port: u16,
    limit: usize,
    fetch_oldest: bool,
    proxy_config: Option<RuntimeProxy>,
    sync_cursor: Option<Value>,
) -> Result<FetchResult, String> {
    info!("开始 IMAP XOAUTH2 收取邮件: {} -> {}:{}", email, host, port);

    let email = email.to_string();
    let access_token = access_token.to_string();
    let host = host.to_string();

    tokio::task::spawn_blocking(move || {
        imap_fetch_oauth2_sync(
            &email,
            &access_token,
            &host,
            port,
            limit,
            fetch_oldest,
            proxy_config.as_ref(),
            sync_cursor.as_ref(),
        )
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?
}

fn imap_fetch_oauth2_sync(
    email: &str,
    access_token: &str,
    host: &str,
    port: u16,
    limit: usize,
    fetch_oldest: bool,
    proxy_config: Option<&RuntimeProxy>,
    sync_cursor: Option<&Value>,
) -> Result<FetchResult, String> {
    let (mut session, _) = connect_and_xoauth2(host, port, email, access_token, proxy_config)?;
    let previous_cursor = sync_cursor.cloned();
    let (emails, sync_cursor, remaining) =
        fetch_from_candidate_mailboxes(&mut session, limit, fetch_oldest, sync_cursor)?;
    let has_more = previous_cursor.is_some() && remaining
        && previous_cursor.as_ref() != Some(&sync_cursor);

    let _ = session.logout();

    info!("✅ IMAP XOAUTH2 收取完成，共 {} 封邮件", emails.len());
    Ok(FetchResult {
        success: true,
        message: format!("收取成功，共 {} 封邮件", emails.len()),
        has_more,
        count: emails.len(),
        emails,
        sync_cursor: Some(sync_cursor),
    })
}

/// IMAP 按 message_id 下载指定附件（密码认证）
pub async fn download_attachment(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    message_id: &str,
    filename: &str,
    save_path: &str,
) -> Result<(), String> {
    let email = email.to_string();
    let password = password.to_string();
    let host = host.to_string();
    let message_id = message_id.to_string();
    let filename = filename.to_string();
    let save_path = save_path.to_string();

    tokio::task::spawn_blocking(move || {
        let (mut session, _) = connect_and_login(&host, port, &email, &password, None)?;
        imap_download_attachment_sync(&mut session, &message_id, &filename, &save_path)
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?
}

/// IMAP 按 message_id 下载指定附件（OAuth2 认证）
pub async fn download_attachment_oauth2(
    email: &str,
    access_token: &str,
    host: &str,
    port: u16,
    message_id: &str,
    filename: &str,
    save_path: &str,
) -> Result<(), String> {
    let email = email.to_string();
    let access_token = access_token.to_string();
    let host = host.to_string();
    let message_id = message_id.to_string();
    let filename = filename.to_string();
    let save_path = save_path.to_string();

    tokio::task::spawn_blocking(move || {
        let (mut session, _) = connect_and_xoauth2(&host, port, &email, &access_token, None)?;
        imap_download_attachment_sync(&mut session, &message_id, &filename, &save_path)
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?
}

fn imap_download_attachment_sync<T: Read + Write>(
    session: &mut imap::Session<T>,
    message_id: &str,
    filename: &str,
    save_path: &str,
) -> Result<(), String> {
    let selectable_mailboxes = list_selectable_mailboxes(session);
    info!(
        "开始按 Message-ID 查找附件邮件，候选文件夹数: {}, message_id={}",
        selectable_mailboxes.len(),
        message_id
    );

    let mut found_mailbox = None;
    let mut found_uid = None;
    for mailbox in selectable_mailboxes {
        match session.select(&mailbox) {
            Ok(_) => {}
            Err(e) => {
                if let Some(reason) = mailbox_denial(&e.to_string()) {
                    return Err(reason.into());
                }
                warn!("选择文件夹失败: {} ({})", mailbox, e);
                continue;
            }
        }

        match find_message_uid_in_selected_mailbox(session, message_id) {
            Ok(Some(uid)) => {
                found_mailbox = Some(mailbox);
                found_uid = Some(uid);
                break;
            }
            Ok(None) => continue,
            Err(e) => {
                warn!("在文件夹中搜索邮件失败: {} ({})", mailbox, e);
                continue;
            }
        }
    }

    let mailbox_name = found_mailbox.ok_or_else(|| "邮件在服务器上未找到".to_string())?;
    let uid = found_uid.ok_or_else(|| "邮件在服务器上未找到".to_string())?;
    info!("附件所属邮件已定位: mailbox={}, uid={}", mailbox_name, uid);

    // 取完整邮件
    let uid_set = format!("{}", uid);
    let messages = session
        .uid_fetch(&uid_set, "RFC822")
        .map_err(|e| format!("获取邮件失败: {}", e))?;
    let message = messages.iter().next().ok_or("没有获取到邮件数据")?;
    let body = message.body().ok_or("邮件内容为空")?;

    let parsed = mailparse::parse_mail(body)
        .map_err(|e| format!("解析邮件失败: {}", e))?;

    let (_, _, attachments) = extract_content(&parsed);

    let att = attachments
        .iter()
        .find(|a| a.filename == filename)
        .ok_or_else(|| format!("附件 {} 未找到", filename))?;

    if att.data.is_empty() {
        return Err(format!("附件 {} 数据为空", filename));
    }

    std::fs::write(save_path, &att.data)
        .map_err(|e| format!("写入文件失败: {}", e))?;

    let _ = session.logout();
    info!("✅ 附件下载成功: {} -> {}", filename, save_path);
    Ok(())
}

fn list_selectable_mailboxes<T: Read + Write>(session: &mut imap::Session<T>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut mailboxes = Vec::new();

    let push_mailbox = |items: &mut Vec<String>, seen: &mut HashSet<String>, name: &str| {
        let normalized = name.trim().to_ascii_lowercase();
        if normalized.is_empty() || !seen.insert(normalized) {
            return;
        }
        items.push(name.to_string());
    };

    push_mailbox(&mut mailboxes, &mut seen, "INBOX");

    match session.list(None, Some("*")) {
        Ok(list) => {
            for mailbox in list.iter() {
                if mailbox
                    .attributes()
                    .iter()
                    .any(|attr| matches!(attr, NameAttribute::NoSelect))
                {
                    continue;
                }
                push_mailbox(&mut mailboxes, &mut seen, mailbox.name());
            }
        }
        Err(e) => warn!("获取 IMAP 文件夹列表失败，退回默认 INBOX: {}", e),
    }

    mailboxes
}

fn should_skip_sync_mailbox(name: &str) -> bool {
    let normalized = name.trim().to_lowercase();
    [
        "sent",
        "sent items",
        "sent messages",
        "draft",
        "drafts",
        "outbox",
        "已发送",
        "发件箱",
        "发件",
        "草稿",
        "草稿箱",
    ]
    .iter()
    .any(|keyword| normalized.contains(keyword))
}

fn list_sync_candidate_mailboxes<T: Read + Write>(session: &mut imap::Session<T>) -> Vec<String> {
    let mut mailboxes: Vec<String> = list_selectable_mailboxes(session)
        .into_iter()
        .filter(|name| !should_skip_sync_mailbox(name))
        .collect();

    if mailboxes.is_empty() {
        mailboxes.push("INBOX".to_string());
    }

    mailboxes
}

fn find_header_value_ci(parsed: &mailparse::ParsedMail, key: &str) -> Option<String> {
    parsed
        .headers
        .iter()
        .find(|h| h.get_key_ref().eq_ignore_ascii_case(key))
        .map(|h| h.get_value())
}

fn normalize_text_for_dedupe(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_ascii_lowercase()
}

fn normalize_message_id_for_dedupe(message_id: &str) -> String {
    let normalized = message_id
        .split_whitespace()
        .collect::<String>()
        .trim_matches(|ch| ch == '<' || ch == '>')
        .trim()
        .to_ascii_lowercase();

    if normalized.is_empty()
        || (normalized.starts_with("imap-") && normalized.ends_with("@local"))
        || (normalized.starts_with("pop3-") && normalized.ends_with("@local"))
        || normalized.starts_with("pop3-uidl:")
        || normalized.starts_with("pop3:")
    {
        return String::new();
    }

    normalized
}

fn build_email_content_dedupe_key(email: &EmailData) -> String {
    let subject = normalize_text_for_dedupe(&email.subject);
    let from_addr = normalize_text_for_dedupe(&email.from_addr);
    let to_addr = normalize_text_for_dedupe(&email.to_addr);
    let content_preview = normalize_text_for_dedupe(if !email.content_text.trim().is_empty() {
        &email.content_text
    } else {
        &email.content_html
    });
    let content_preview = content_preview.chars().take(160).collect::<String>();
    let date_ms = email.email_date_ms;

    if subject.is_empty() && from_addr.is_empty() && to_addr.is_empty() && content_preview.is_empty()
    {
        return String::new();
    }

    format!(
        "{}|{}|{}|{}|{}",
        subject, from_addr, to_addr, date_ms, content_preview
    )
}

fn select_and_search_all_uids<T: Read + Write>(
    session: &mut imap::Session<T>,
    mailbox: &str,
) -> Result<(Vec<u32>, Option<u32>, Option<u32>), String> {
    let selected = session
        .select(mailbox)
        .map_err(|e| format!("选择文件夹 {} 失败: {}", mailbox, e))?;

    let uid_validity = selected.uid_validity;
    let server_last_uid = selected.uid_next.map(|uid| uid.saturating_sub(1));

    let search_result = session.uid_search("ALL");
    let uids = if let Err(_) = search_result {
        session.select(mailbox).ok();
        session
            .uid_search("ALL")
            .map_err(|e| format!("搜索文件夹 {} 失败: {}", mailbox, e))?
    } else {
        search_result.unwrap()
    };

    let mut uids_vec: Vec<u32> = uids.into_iter().collect();
    uids_vec.sort_unstable();
    Ok((uids_vec, uid_validity, server_last_uid))
}

fn select_incremental_uids(
    all_uids: &[u32],
    uid_validity: u32,
    previous_uid_validity: Option<u32>,
    previous_last_uid: Option<u32>,
) -> Vec<u32> {
    if previous_uid_validity != Some(uid_validity) {
        return all_uids.to_vec();
    }

    let last_uid = previous_last_uid.unwrap_or(0);
    all_uids
        .iter()
        .copied()
        .filter(|uid| *uid > last_uid)
        .collect()
}

fn imap_folder_cursor(cursor: Option<&Value>, mailbox: &str) -> (Option<u32>, Option<u32>) {
    let Some(cursor) = cursor else {
        return (None, None);
    };
    if cursor.get("protocol").and_then(Value::as_str) != Some("imap") {
        return (None, None);
    }

    let folder = cursor.get("folders").and_then(|folders| folders.get(mailbox));
    (
        folder
            .and_then(|value| value.get("uid_validity"))
            .and_then(Value::as_u64)
            .and_then(|value| u32::try_from(value).ok()),
        folder
            .and_then(|value| value.get("last_uid"))
            .and_then(Value::as_u64)
            .and_then(|value| u32::try_from(value).ok()),
    )
}

fn pick_uids_to_fetch(uids: &[u32], limit: usize, fetch_oldest: bool) -> Vec<u32> {
    if uids.is_empty() || limit == 0 {
        return Vec::new();
    }

    if fetch_oldest {
        uids.iter().take(limit).copied().collect()
    } else {
        let start = if uids.len() > limit { uids.len() - limit } else { 0 };
        uids[start..].to_vec()
    }
}

fn fetch_from_candidate_mailboxes<T: Read + Write>(
    session: &mut imap::Session<T>,
    limit: usize,
    fetch_oldest: bool,
    sync_cursor: Option<&Value>,
) -> Result<(Vec<EmailData>, Value, bool), String> {
    let mailboxes = list_sync_candidate_mailboxes(session);
    let mailbox_count = mailboxes.len().max(1);
    let per_mailbox_limit = if mailbox_count == 1 {
        limit
    } else {
        std::cmp::min(limit, std::cmp::max(20, limit.div_ceil(mailbox_count)))
    };

    let mut emails: Vec<EmailData> = Vec::new();
    let mut seen_message_ids: HashSet<String> = HashSet::new();
    let mut seen_content_keys: HashSet<String> = HashSet::new();
    let mut seen_fallback_keys: HashSet<String> = HashSet::new();
    let mut scanned_any_mailbox = false;
    let mut remaining = false;
    let mut last_error: Option<String> = None;
    let mut cursor_folders = sync_cursor
        .and_then(|cursor| cursor.get("protocol").and_then(Value::as_str).filter(|protocol| *protocol == "imap"))
        .and_then(|_| sync_cursor.and_then(|cursor| cursor.get("folders")))
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();

    info!(
        "开始扫描 IMAP 文件夹: count={}, limit={}, fetch_oldest={}, per_mailbox_limit={}",
        mailbox_count, limit, fetch_oldest, per_mailbox_limit
    );

    for mailbox in mailboxes {
        if emails.len() >= limit {
            remaining = true;
            break;
        }

        match select_and_search_all_uids(session, &mailbox) {
            Ok((all_uids, uid_validity, server_last_uid)) => {
                scanned_any_mailbox = true;
                let (previous_uid_validity, previous_last_uid) =
                    imap_folder_cursor(sync_cursor, &mailbox);
                let is_incremental = uid_validity.is_some()
                    && previous_uid_validity.is_some()
                    && previous_uid_validity == uid_validity;
                let uids_vec = if let Some(uid_validity) = uid_validity {
                    select_incremental_uids(
                        &all_uids,
                        uid_validity,
                        previous_uid_validity,
                        previous_last_uid,
                    )
                } else {
                    all_uids.clone()
                };
                let uids_to_fetch = if is_incremental {
                    // 增量始终从最小 UID 开始，避免达到本次上限后跳过中间邮件。
                    uids_vec
                        .iter()
                        .take(per_mailbox_limit)
                        .copied()
                        .collect::<Vec<_>>()
                } else {
                    pick_uids_to_fetch(&uids_vec, per_mailbox_limit, fetch_oldest)
                };
                info!(
                    "扫描文件夹成功: mailbox={} total_uids={} fetch_uids={}",
                    mailbox,
                    all_uids.len(),
                    uids_to_fetch.len()
                );

                let mut last_fetched_uid = previous_last_uid;
                let mut cursor_blocked = false;
                for uid in uids_to_fetch {
                    if emails.len() >= limit {
                        break;
                    }

                    match fetch_single_email(session, uid) {
                        Ok(email_data) => {
                            if !cursor_blocked {
                                last_fetched_uid = Some(last_fetched_uid.unwrap_or(0).max(uid));
                            }
                            let normalized_message_id =
                                normalize_message_id_for_dedupe(&email_data.message_id);
                            let has_message_id_key = !normalized_message_id.is_empty();
                            if has_message_id_key
                                && seen_message_ids.contains(&normalized_message_id)
                            {
                                continue;
                            }

                            let content_key = build_email_content_dedupe_key(&email_data);
                            let has_content_key = !content_key.is_empty();
                            if has_content_key && seen_content_keys.contains(&content_key) {
                                continue;
                            }

                            let fallback_key = format!("{}#{}", mailbox.trim().to_ascii_lowercase(), uid);
                            let needs_fallback_key = !has_message_id_key && !has_content_key;
                            if needs_fallback_key && seen_fallback_keys.contains(&fallback_key)
                            {
                                continue;
                            }

                            if has_message_id_key {
                                seen_message_ids.insert(normalized_message_id);
                            }
                            if has_content_key {
                                seen_content_keys.insert(content_key);
                            }
                            if needs_fallback_key {
                                seen_fallback_keys.insert(fallback_key);
                            }

                            emails.push(email_data);
                        }
                        Err(e) => {
                            cursor_blocked = true;
                            error!("获取邮件失败 mailbox={} uid={}: {}", mailbox, uid, e);
                        }
                    }
                }

                // Count remaining protocol UIDs, not deduplicated messages:
                // duplicate Message-IDs can make a full batch look short.
                if is_incremental && uids_vec.last().is_some_and(|uid|
                    *uid > last_fetched_uid.unwrap_or(0)) {
                    remaining = true;
                }
                if let Some(uid_validity) = uid_validity {
                    let last_uid = if is_incremental {
                        last_fetched_uid.or(previous_last_uid)
                    } else {
                        last_fetched_uid
                    }
                    .or(server_last_uid.filter(|_| all_uids.is_empty()));
                    cursor_folders.insert(
                        mailbox.clone(),
                        json!({
                            "uid_validity": uid_validity,
                            "last_uid": last_uid.unwrap_or(0),
                        }),
                    );
                }
            }
            Err(e) => {
                if let Some(reason) = mailbox_denial(&e) {
                    return Err(reason.into());
                }
                warn!("{}", e);
                last_error = Some(e);
            }
        }
    }

    if !scanned_any_mailbox {
        return Err(last_error.unwrap_or_else(|| "没有可用的收件文件夹".to_string()));
    }

    Ok((
        emails,
        json!({
            "version": 1,
            "protocol": "imap",
            "folders": cursor_folders,
        }),
        remaining,
    ))
}

fn find_message_uid_in_selected_mailbox<T: Read + Write>(
    session: &mut imap::Session<T>,
    message_id: &str,
) -> Result<Option<u32>, String> {
    let search_query = format!("HEADER Message-ID \"{}\"", message_id);
    let uids = session
        .uid_search(&search_query)
        .map_err(|e| format!("搜索邮件失败: {}", e))?;

    if let Some(&uid) = uids.iter().next() {
        return Ok(Some(uid));
    }

    info!("Message-ID 精确搜索无结果，遍历当前文件夹全部邮件头部匹配");
    let all_uids = session
        .uid_search("ALL")
        .map_err(|e| format!("搜索邮件失败: {}", e))?;
    let uids_vec: Vec<u32> = all_uids.into_iter().collect();

    for &uid in uids_vec.iter().rev() {
        let uid_set = uid.to_string();
        if let Ok(messages) = session.uid_fetch(&uid_set, "BODY[HEADER.FIELDS (MESSAGE-ID)]") {
            if let Some(message) = messages.iter().next() {
                if let Some(body) = message.body() {
                    let header = String::from_utf8_lossy(body);
                    if header.contains(message_id) {
                        return Ok(Some(uid));
                    }
                }
            }
        }
    }

    Ok(None)
}

fn imap_fetch_sync(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    limit: usize,
    fetch_oldest: bool,
    proxy_config: Option<&RuntimeProxy>,
    sync_cursor: Option<&Value>,
) -> Result<FetchResult, String> {
    let (mut session, _) = connect_and_login(host, port, email, password, proxy_config)?;
    let previous_cursor = sync_cursor.cloned();
    let (emails, sync_cursor, remaining) =
        fetch_from_candidate_mailboxes(&mut session, limit, fetch_oldest, sync_cursor)?;
    let has_more = previous_cursor.is_some() && remaining
        && previous_cursor.as_ref() != Some(&sync_cursor);

    let _ = session.logout();

    info!("✅ IMAP 收取完成，共 {} 封邮件", emails.len());
    Ok(FetchResult {
        success: true,
        message: format!("收取成功，共 {} 封邮件", emails.len()),
        has_more,
        count: emails.len(),
        emails,
        sync_cursor: Some(sync_cursor),
    })
}

// ── 邮件解析（未修改）─────────────────────────────────────────

fn parse_email_timestamp_ms(parsed: &mailparse::ParsedMail, fallback_ms: i64) -> i64 {
    let raw_date = find_header_value_ci(parsed, "Date").unwrap_or_default();

    chrono::DateTime::parse_from_rfc2822(raw_date.trim())
        .map(|dt| dt.timestamp_millis())
        .or_else(|_| chrono::DateTime::parse_from_rfc3339(raw_date.trim()).map(|dt| dt.timestamp_millis()))
        .unwrap_or(fallback_ms)
}

fn fetch_single_email<T: Read + Write>(
    session: &mut imap::Session<T>,
    uid: u32,
) -> Result<EmailData, String> {
    let uid_set = format!("{}", uid);
    let messages = session
        .uid_fetch(&uid_set, "(RFC822 INTERNALDATE)")
        .map_err(|e| format!("获取邮件失败: {}", e))?;

    let message = messages
        .iter()
        .next()
        .ok_or("没有获取到邮件数据")?;

    let body = message.body().ok_or("邮件内容为空")?;

    // 解析邮件
    let parsed = mailparse::parse_mail(body)
        .map_err(|e| format!("解析邮件失败: {}", e))?;

    let subject = find_header_value_ci(&parsed, "Subject").unwrap_or_else(|| "(无主题)".to_string());

    let from_addr = find_header_value_ci(&parsed, "From").unwrap_or_default();

    let to_addr = find_header_value_ci(&parsed, "To").unwrap_or_default();

    let message_id = find_header_value_ci(&parsed, "Message-ID")
        .unwrap_or_else(|| format!("<imap-{}@local>", uid));

    let (content_text, content_html, attachments) = extract_content(&parsed);

    let now = Utc::now().timestamp_millis();
    let email_time_ms = parse_email_timestamp_ms(&parsed, now);
    let received_at_ms = message
        .internal_date()
        .map(|date| date.timestamp_millis())
        .unwrap_or(email_time_ms);

    Ok(EmailData {
        message_id,
        subject,
        from_addr,
        to_addr,
        content_text,
        content_html,
        email_date_ms: email_time_ms,
        received_at_ms,
        attachments,
    })
}

fn extract_content(mail: &mailparse::ParsedMail) -> (String, String, Vec<AttachmentData>) {
    let mut content_text = String::new();
    let mut content_html = String::new();
    let mut attachments = Vec::new();

    if mail.subparts.is_empty() {
        let content_type = mail.ctype.mimetype.as_str();
        let disposition = mail
            .headers
            .iter()
            .find(|h| h.get_key_ref().eq_ignore_ascii_case("Content-Disposition"))
            .map(|h| h.get_value())
            .unwrap_or_default();

        let disposition_lower = disposition.to_lowercase();
        let content_id = mail
            .headers
            .iter()
            .find(|h| h.get_key_ref().eq_ignore_ascii_case("Content-ID"))
            .map(|h| h.get_value())
            .unwrap_or_default();

        // 判断是否是附件：
        // 1. Content-Disposition 明确为 attachment → 是附件
        // 2. 非 text/multipart 但 Content-Disposition 为 inline 或有 Content-ID → 内嵌资源，不是附件
        // 3. 非 text/multipart 且无 inline/Content-ID → 当作附件
        let is_attachment = if disposition_lower.contains("attachment") {
            true
        } else if !content_type.starts_with("text/") && !content_type.starts_with("multipart/") {
            !disposition_lower.contains("inline") && content_id.is_empty()
        } else {
            false
        };

        if is_attachment {
            // 这是附件
            if let Ok(body_raw) = mail.get_body_raw() {
                if !body_raw.is_empty() && body_raw.len() <= 25 * 1024 * 1024 {
                    let filename = mail
                        .ctype
                        .params
                        .get("name")
                        .cloned()
                        .or_else(|| {
                            // 从 Content-Disposition 提取 filename
                            disposition
                                .split(';')
                                .find_map(|part| {
                                    let part = part.trim();
                                    if part.to_lowercase().starts_with("filename=") {
                                        Some(part[9..].trim_matches('"').to_string())
                                    } else {
                                        None
                                    }
                                })
                        })
                        .unwrap_or_else(|| "attachment".to_string());

                    attachments.push(AttachmentData {
                        filename,
                        content_type: content_type.to_string(),
                        size: body_raw.len(),
                        data: body_raw,
                    });
                }
            }
        } else if let Ok(body) = mail.get_body() {
            if content_type.contains("text/plain") {
                content_text = body;
            } else if content_type.contains("text/html") {
                content_html = body;
            }
        }
    } else {
        for part in &mail.subparts {
            let (text, html, atts) = extract_content(part);
            if !text.is_empty() {
                content_text = text;
            }
            if !html.is_empty() {
                content_html = html;
            }
            attachments.extend(atts);
        }
    }

    (content_text, content_html, attachments)
}

#[cfg(test)]
mod tests {
    use super::select_incremental_uids;
    use crate::mail::ProtocolFixture;

    #[test]
    fn netease_login_consumes_the_complete_id_response_before_reading_inbox() {
        let body = "Subject: Test mail\r\nMessage-ID: <test@example.test>\r\n\r\nfixture message";
        let mut stream = ProtocolFixture::new(format!(concat!(
            "* OK Coremail ready\r\na1 OK LOGIN completed\r\n",
            "* ID (\"name\" \"Coremail Imap\" \"vendor\" \"Mailtech\" \"TransID\" \"fixture\")\r\n",
            "a2 OK ID completed\r\na3 OK LIST completed\r\n",
            "* 1 EXISTS\r\n* OK [UIDVALIDITY 10] valid\r\na4 OK SELECT completed\r\n",
            "* SEARCH 44\r\na5 OK SEARCH completed\r\n",
            "* 1 FETCH (UID 44 RFC822 {{{}}}\r\n{})\r\na6 OK FETCH completed\r\n"
        ), body.len(), body));
        let mut client = imap::Client::new(&mut stream);
        client.read_greeting().unwrap();
        let mut session = super::login_password(client, "IMAP.163.com", "user@example.test", "fixture").unwrap();
        let (emails, cursor, _) = super::fetch_from_candidate_mailboxes(&mut session, 20, false, None).unwrap();
        assert_eq!(emails.len(), 1);
        assert_eq!(emails[0].subject, "Test mail");
        assert_eq!(cursor["folders"]["INBOX"]["last_uid"], 44);
        drop(session);
        let commands = std::str::from_utf8(&stream.sent).unwrap().lines().collect::<Vec<_>>();
        assert!(commands[0].starts_with("a1 LOGIN "));
        assert!(commands[1].starts_with("a2 ID (\"name\" \"FeiMaoMao Mail\""));
        assert!(!commands[1].contains("user@example.test") && !commands[1].contains("fixture"));
        assert!(commands[2].starts_with("a3 LIST "));
        assert!(commands[3].contains("SELECT \"INBOX\""));
    }

    #[test]
    fn xoauth2_supports_an_empty_inbox_without_sending_netease_id() {
        let mut stream = ProtocolFixture::new(concat!(
            "* OK ready\r\n+ \r\na1 OK AUTHENTICATE done\r\n",
            "a2 OK LIST completed\r\n* 0 EXISTS\r\na3 OK SELECT completed\r\n",
            "* SEARCH\r\na4 OK SEARCH completed\r\n"
        ));
        let mut client = imap::Client::new(&mut stream);
        client.read_greeting().unwrap();
        let auth = super::OAuth2Authenticator {
            user: "user@example.test".into(),
            access_token: "fixture".into(),
        };
        let mut session = client.authenticate("XOAUTH2", &auth).unwrap();
        let (emails, _, _) = super::fetch_from_candidate_mailboxes(&mut session, 20, false, None).unwrap();
        assert!(emails.is_empty());
        drop(session);
        let commands = String::from_utf8_lossy(&stream.sent);
        assert!(commands.contains("AUTHENTICATE XOAUTH2"));
        assert!(!commands.contains(" ID "));
    }

    #[test]
    fn unsafe_login_stops_folder_scanning_and_is_not_a_bad_password() {
        for verify in [true, false] {
            let mut stream = ProtocolFixture::new(concat!(
                "a1 OK LOGIN done\r\n* ID NIL\r\na2 OK ID completed\r\n",
                "* LIST () \"/\" \"&dcVr0mWHTvZZOQ-\"\r\na3 OK LIST completed\r\n",
                "a4 NO SELECT Unsafe Login. Please contact support for help\r\n"
            ));
            let client = imap::Client::new(&mut stream);
            let mut session = super::login_password(client, "imap.163.com", "user@example.test", "fixture").unwrap();
            let error = if verify {
                super::verify_imap_can_read_mailbox(&mut session).unwrap_err()
            } else {
                super::fetch_from_candidate_mailboxes(&mut session, 20, false, None).unwrap_err()
            };
            assert_eq!(error, super::UNSAFE_LOGIN);
            assert_eq!(super::classify_external_mailbox_failure(&error), "mailbox");
            drop(session);
            assert_eq!(String::from_utf8_lossy(&stream.sent).matches(" SELECT ").count(), 1);
        }
    }

    #[test]
    fn unadvertised_id_is_skipped_and_optional_rejection_keeps_session_in_sync() {
        for (host, id_reply, tag, expect_id) in [
            ("imap.163.com.example.test", "* CAPABILITY IMAP4rev1 IDLE\r\na2 OK capabilities\r\n", "a3", false),
            ("imap.example.test", "a2 BAD no capability\r\n", "a3", false),
            ("imap.126.com", "a2 BAD ID not supported\r\n", "a3", true),
        ] {
            let mut stream = ProtocolFixture::new(format!("a1 OK LOGIN done\r\n{id_reply}{tag} OK NOOP done\r\n"));
            let client = imap::Client::new(&mut stream);
            let mut session = super::login_password(client, host, "user@example.test", "fixture").unwrap();
            session.noop().unwrap();
            drop(session);
            assert_eq!(String::from_utf8_lossy(&stream.sent).contains(" ID "), expect_id);
        }
    }

    #[test]
    fn hosted_and_custom_mailboxes_negotiate_id_and_can_read_after_optional_rejection() {
        for (host, reply) in [
            ("imap.qiye.163.com", "* ID NIL\r\na3 OK ID done"),
            ("imap.company.test", "a3 NO ID disabled"),
            ("mail.test", "a3 BAD ID unsupported"),
        ] {
            let mut stream = ProtocolFixture::new(format!(
                "a1 OK login\r\n* CAPABILITY IMAP4rev1 id\r\na2 OK capabilities\r\n{reply}\r\na4 OK list\r\n* 0 EXISTS\r\na5 OK selected\r\n"
            ));
            let mut session = super::login_password(imap::Client::new(&mut stream), host, "user@unit.test", "fixture").unwrap();
            super::verify_imap_can_read_mailbox(&mut session).unwrap();
            drop(session);
            let sent = String::from_utf8_lossy(&stream.sent);
            assert!(sent.contains("a2 CAPABILITY\r\na3 ID ("));
            assert!(sent.contains("a5 SELECT"));
            assert_eq!(sent.matches(" LOGIN ").count(), 1);
        }
    }

    #[test]
    fn identity_must_not_hide_a_block_or_broken_stream() {
        for (reply, kind) in [("a3 NO Unsafe Login\r\n", "mailbox"), ("", "network")] {
            let mut stream = ProtocolFixture::new(format!(
                "a1 OK login\r\n* CAPABILITY IMAP4rev1 ID\r\na2 OK capabilities\r\n{reply}"
            ));
            let error = super::login_password(imap::Client::new(&mut stream), "mail.test", "a", "b").err().unwrap();
            assert_eq!(super::classify_external_mailbox_failure(&error.to_string()), kind);
        }
    }

    #[test]
    fn login_errors_distinguish_policy_credentials_and_generic_denial() {
        for (reply, kind, marker) in [
            ("IMAP access is disabled", "mailbox", "未开启 IMAP"),
            ("Unsafe Login", "mailbox", "安全限制"),
            ("Authentication failed", "auth", "授权码错误"),
            ("Access denied", "mailbox", "服务器拒绝"),
        ] {
            let mut stream = ProtocolFixture::new(format!("a1 NO {reply} private-detail\r\n"));
            let error = super::login_password(imap::Client::new(&mut stream), "mail.test", "a", "b").err().unwrap().to_string();
            assert!(error.contains(marker) && !error.contains("private-detail"), "{error}");
            assert_eq!(super::classify_external_mailbox_failure(&error), kind);
        }
    }

    #[test]
    fn starttls_requires_the_matching_success_before_any_credentials() {
        for (reply, accepted) in [
            ("* OK ready\r\ntls1 OK begin TLS\r\n", true),
            ("* OK ready\r\ntls1 NO unavailable\r\n", false),
            ("* OK ready\r\nother OK not a match\r\n", false),
            ("* OK ready\r\n", false),
        ] {
            let mut stream = ProtocolFixture::new(reply);
            assert_eq!(super::request_starttls(&mut stream).is_ok(), accepted);
            assert_eq!(stream.sent, b"tls1 STARTTLS\r\n");
        }
    }

    #[test]
    fn outlook_disconnected_is_a_mailbox_error_not_an_invalid_login() {
        assert!(super::is_outlook_disconnected("NO User is authenticated but NOT connected."));
        assert!(!super::is_outlook_disconnected("NO AUTHENTICATE failed."));
        assert_eq!(super::classify_external_mailbox_failure(super::OUTLOOK_DISCONNECTED), "mailbox");
    }

    #[test]
    fn imap_cursor_only_returns_uids_after_last_uid_when_validity_matches() {
        assert_eq!(
            select_incremental_uids(&[1, 2, 3, 9], 77, Some(77), Some(3)),
            vec![9]
        );
    }

    #[test]
    fn imap_cursor_rescans_when_uidvalidity_changes() {
        assert_eq!(
            select_incremental_uids(&[1, 2, 3], 78, Some(77), Some(3)),
            vec![1, 2, 3]
        );
    }
}
