use crate::mail::proxy;
use crate::mail::types::{
    classify_external_mailbox_failure, AttachmentData, EmailData, FetchResult, LoginResult,
    RuntimeProxy,
};
use chrono::Utc;
use log::{error, info, warn};
use native_tls::TlsStream;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

const TCP_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const IO_TIMEOUT: Duration = Duration::from_secs(30);

fn find_header_value_ci(parsed: &mailparse::ParsedMail, key: &str) -> Option<String> {
    parsed
        .headers
        .iter()
        .find(|h| h.get_key_ref().eq_ignore_ascii_case(key))
        .map(|h| h.get_value())
}

// ── 连接错误分类 ──────────────────────────────────────────────

#[derive(Debug)]
enum ConnectError {
    Connection(String),
    Tls(String),
    Auth(String),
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

// ── 连接辅助 ──────────────────────────────────────────────────

/// 单次尝试：建立 POP3 TLS 连接（隐式 TLS 或 STLS），读完问候后返回
fn try_pop3_connect(
    host: &str,
    port: u16,
    proxy_config: Option<&RuntimeProxy>,
    accept_invalid_certs: bool,
) -> Result<(TlsStream<TcpStream>, u16), ConnectError> {
    let use_stls = port != 995;
    info!(
        "尝试 POP3 {}:{} ({}{})",
        host,
        port,
        if use_stls { "STLS" } else { "隐式TLS" },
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

    let mut tcp = proxy::connect_tcp(host, port, proxy_config, TCP_CONNECT_TIMEOUT, IO_TIMEOUT)
        .map_err(ConnectError::Connection)?;

    if use_stls {
        // 明文连接 → 读问候 → STLS → TLS 升级
        let greeting = read_line(&mut tcp)
            .map_err(|e| ConnectError::Connection(format!("读取问候失败: {}", e)))?;
        info!("POP3 {}:{} 收到明文欢迎语", host, port);
        if !greeting.starts_with("+OK") {
            return Err(ConnectError::Other(format!(
                "服务器响应错误: {}",
                greeting.trim()
            )));
        }

        tcp.write_all(b"STLS\r\n")
            .map_err(|e| ConnectError::Connection(format!("发送 STLS 失败: {}", e)))?;
        let response = read_line(&mut tcp)
            .map_err(|e| ConnectError::Connection(format!("读取 STLS 响应失败: {}", e)))?;
        if !response.starts_with("+OK") {
            return Err(ConnectError::Other(format!(
                "服务器不支持 STLS: {}",
                response.trim()
            )));
        }

        let tls = connector
            .connect(host, tcp)
            .map_err(|e| ConnectError::Tls(format!("STLS TLS 握手失败: {}", e)))?;
        info!("POP3 {}:{} TLS 握手成功", host, port);
        Ok((tls, port))
    } else {
        // 隐式 TLS（995）
        let mut tls = connector
            .connect(host, tcp)
            .map_err(|e| ConnectError::Tls(format!("TLS 握手失败: {}", e)))?;

        let greeting = read_line(&mut tls)
            .map_err(|e| ConnectError::Connection(format!("读取问候失败: {}", e)))?;
        info!("POP3 {}:{} 收到 TLS 欢迎语", host, port);
        if !greeting.starts_with("+OK") {
            return Err(ConnectError::Other(format!(
                "服务器响应错误: {}",
                greeting.trim()
            )));
        }

        Ok((tls, port))
    }
}

/// POP3 登录（在已连接的 TLS 流上发送 USER / PASS）
fn pop3_do_login<S: Read + Write>(
    tls: &mut S,
    email: &str,
    password: &str,
) -> Result<(), ConnectError> {
    // USER
    tls.write_all(format!("USER {}\r\n", email).as_bytes())
        .map_err(|e| ConnectError::Connection(format!("发送 USER 失败: {}", e)))?;
    let response = read_line(tls)
        .map_err(|e| ConnectError::Connection(format!("读取 USER 响应失败: {}", e)))?;
    if !response.starts_with("+OK") {
        return Err(ConnectError::Auth(pop3_rejection(&response)));
    }

    // PASS
    tls.write_all(format!("PASS {}\r\n", password).as_bytes())
        .map_err(|e| ConnectError::Connection(format!("发送 PASS 失败: {}", e)))?;
    let response = read_line(tls)
        .map_err(|e| ConnectError::Connection(format!("读取 PASS 响应失败: {}", e)))?;
    if !response.starts_with("+OK") {
        return Err(ConnectError::Auth(pop3_rejection(&response)));
    }

    Ok(())
}

// Never echo a server's USER/PASS response into logs or error reports.
fn pop3_rejection(response: &str) -> String {
    let reason = response.to_ascii_lowercase();
    if super::types::is_security_restriction(response) {
        return "邮箱服务商因安全限制拒绝 POP3 登录，请在邮箱网页版确认第三方客户端访问权限。".into();
    }
    if super::types::service_disabled(response, "pop3") {
        return "邮箱未开启 POP3 服务，请在邮箱网页版确认收信设置。".into();
    }
    if ["授权码", "密码错误", "用户名错误", "authentication failed", "invalid credentials",
        "invalid password", "login failed", "wrong password", "[auth]"]
        .iter().any(|marker| reason.contains(marker))
    {
        return "邮箱或授权码错误，请检查后重试".into();
    }
    "POP3 服务器拒绝登录，请检查收信服务和客户端授权码。".into()
}

/// 多策略连接并登录：主端口 → 放宽证书 → 备用端口 → 放宽证书
fn connect_and_login(
    host: &str,
    port: u16,
    email: &str,
    password: &str,
    proxy_config: Option<&RuntimeProxy>,
) -> Result<(TlsStream<TcpStream>, u16), String> {
    let alt_port: u16 = if port == 995 { 110 } else { 995 };
    let ports = [port, alt_port];
    let mut last_error = String::new();

    for &p in &ports {
        match try_pop3_connect(host, p, proxy_config, false) {
            Ok((mut tls, actual_port)) => {
                match pop3_do_login(&mut tls, email, password) {
                    Ok(()) => {
                        info!("✅ POP3 {}:{} 登录成功", host, actual_port);
                        return Ok((tls, actual_port));
                    }
                    Err(ConnectError::Auth(msg)) => return Err(msg),
                    Err(e) => {
                        last_error = e.to_string();
                        continue;
                    }
                }
            }
            Err(ConnectError::Tls(msg)) => {
                warn!("{}", msg);
                // TLS 握手失败 → 放宽证书再试
                match try_pop3_connect(host, p, proxy_config, true) {
                    Ok((mut tls, actual_port)) => {
                        match pop3_do_login(&mut tls, email, password) {
                            Ok(()) => {
                                warn!(
                                    "⚠️ POP3 放宽证书验证连接成功 {}:{}",
                                    host, actual_port
                                );
                                return Ok((tls, actual_port));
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
            Err(ConnectError::Auth(msg)) => return Err(msg),
            Err(e) => {
                last_error = e.to_string();
                continue;
            }
        }
    }

    Err(format!(
        "POP3 连接失败（已尝试 {}:{} 和 {}:{}）: {}",
        host, port, host, alt_port, last_error
    ))
}

// ── 公开接口 ──────────────────────────────────────────────────

/// POP3 登录验证
pub async fn verify_login(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    proxy_config: Option<RuntimeProxy>,
) -> Result<LoginResult, String> {
    info!("尝试 POP3 登录验证: {} -> {}:{}", email, host, port);

    let email = email.to_string();
    let password = password.to_string();
    let host = host.to_string();

    let result = tokio::task::spawn_blocking(move || {
        pop3_login_sync(&email, &password, &host, port, proxy_config.as_ref())
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?;

    result
}

fn pop3_login_sync(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    proxy_config: Option<&RuntimeProxy>,
) -> Result<LoginResult, String> {
    let result = connect_and_login(host, port, email, password, proxy_config)
        .and_then(|(mut tls, actual_port)| {
            let count = read_mailbox_count(&mut tls);
            let _ = tls.write_all(b"QUIT\r\n");
            count.map(|_| actual_port)
        });
    match result {
        Ok(actual_port) => {
            info!("POP3 最终验证成功: {}:{}", host, actual_port);
            Ok(LoginResult {
                success: true,
                message: "登录验证成功".to_string(),
                failure_kind: None,
                protocol: Some("pop3".to_string()),
                host: Some(host.to_string()),
                port: Some(actual_port),
                smtp_host: None,
                smtp_port: None,
                smtp_checked: false,
                smtp_verified: false,
                smtp_error: None,
            })
        }
        Err(msg) => {
            error!("POP3 最终验证失败 {}:{}: {}", host, port, msg);
            Ok(LoginResult {
                success: false,
                failure_kind: Some(classify_external_mailbox_failure(&msg)),
                message: msg,
                protocol: Some("pop3".to_string()),
                host: Some(host.to_string()),
                port: Some(port),
                smtp_host: None,
                smtp_port: None,
                smtp_checked: false,
                smtp_verified: false,
                smtp_error: None,
            })
        }
    }
}

fn read_mailbox_count<S: Read + Write>(tls: &mut S) -> Result<usize, String> {
    tls.write_all(b"STAT\r\n")
        .map_err(|e| format!("POP3 发送 STAT 失败: {}", e))?;
    let response = read_line(tls)
        .map_err(|e| format!("POP3 读取 STAT 响应失败: {}", e))?;
    let mut fields = response.split_ascii_whitespace();
    if fields.next() != Some("+OK") {
        return Err("POP3 登录成功但无法读取邮箱状态".into());
    }
    fields.next().and_then(|count| count.parse().ok())
        .ok_or_else(|| "POP3 无法读取邮箱状态，邮件数量无效".into())
}

/// POP3 收取邮件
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
    info!("开始 POP3 收取邮件: {} -> {}:{}", email, host, port);

    let email = email.to_string();
    let password = password.to_string();
    let host = host.to_string();

    let result = tokio::task::spawn_blocking(move || {
        pop3_fetch_sync(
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
    .map_err(|e| format!("任务执行失败: {}", e))?;

    result
}

fn pop3_fetch_sync(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    limit: usize,
    fetch_oldest: bool,
    proxy_config: Option<&RuntimeProxy>,
    sync_cursor: Option<&Value>,
) -> Result<FetchResult, String> {
    let (tls, _) = connect_and_login(host, port, email, password, proxy_config)?;
    fetch_pop3_session(tls, limit, fetch_oldest, sync_cursor)
}

fn fetch_pop3_session<S: Read + Write>(
    mut tls: S,
    limit: usize,
    fetch_oldest: bool,
    sync_cursor: Option<&Value>,
) -> Result<FetchResult, String> {
    let total = read_mailbox_count(&mut tls)?;

    let mut emails: Vec<EmailData> = Vec::new();
    let current_uidls = match read_uidl_list(&mut tls) {
        Ok(uidls) => Some(uidls),
        Err(error) => {
            warn!("POP3 UIDL 列表读取失败，退回序号扫描: {}", error);
            None
        }
    };
    let previous_uidls = pop3_cursor_uidls(sync_cursor);
    let mut requested_indices = if let Some(uidls) = &current_uidls {
        if previous_uidls.is_empty() {
            let indices: Vec<usize> = uidls.iter().map(|(index, _)| *index).collect();
            if fetch_oldest {
                indices.into_iter().take(limit).collect()
            } else {
                indices.into_iter().rev().take(limit).collect()
            }
        } else {
            let mut indices = select_new_uidls(uidls, &previous_uidls);
            if !fetch_oldest {
                indices.reverse();
            }
            indices
        }
    } else if total == 0 {
        Vec::new()
    } else if fetch_oldest {
        // UIDL 不可用时保留兼容路径：优先抓最早的邮件。
        (1..=std::cmp::min(total, limit)).collect()
    } else if total > limit {
        (total - limit + 1..=total).collect()
    } else {
        (1..=total).collect()
    };

    // 每次只取当前未同步邮件中的最新一批，剩余 UIDL 留到后续继续收取。
    if !previous_uidls.is_empty() && requested_indices.len() > limit {
        requested_indices.truncate(limit);
    }

    let mut successful_uidls = HashSet::new();
    let mut read_failed = false;
    for i in requested_indices {
        match fetch_single_pop3(&mut tls, i) {
            Ok(email_data) => {
                if let Some(uidls) = &current_uidls {
                    if let Some((_, uidl)) = uidls.iter().find(|(index, _)| *index == i) {
                        successful_uidls.insert(uidl.clone());
                    }
                }
                emails.push(email_data)
            }
            Err(e) => {
                error!("获取邮件 {} 失败: {}", i, e);
                read_failed = true;
            }
        }
    }

    let _ = tls.write_all(b"QUIT\r\n");
    if read_failed && emails.is_empty() {
        return Err("POP3 无法读取邮件，请稍后重试".into());
    }

    // An initialized but previously empty mailbox also needs to drain bursts.
    let has_more = sync_cursor.is_some_and(|cursor|
            cursor.get("protocol").and_then(Value::as_str) == Some("pop3"))
        && !successful_uidls.is_empty()
        && current_uidls.as_ref().is_some_and(|uidls| uidls.iter().any(|(_, uidl)|
            !previous_uidls.contains(uidl) && !successful_uidls.contains(uidl)));
    let sync_cursor = current_uidls.map(|uidls| {
        let uidls = uidls
            .into_iter()
            .filter_map(|(_, uidl)| {
                if previous_uidls.contains(&uidl) || successful_uidls.contains(&uidl) {
                    Some(uidl)
                } else {
                    None
                }
            })
            .collect::<Vec<_>>();
        json!({
            "version": 1,
            "protocol": "pop3",
            "uidls": uidls,
        })
    });

    info!("✅ POP3 收取完成，共 {} 封邮件", emails.len());
    Ok(FetchResult {
        success: true,
        message: format!("收取成功，共 {} 封邮件", emails.len()),
        has_more,
        count: emails.len(),
        emails,
        sync_cursor,
    })
}

fn select_new_uidls(current_uidls: &[(usize, String)], previous_uidls: &HashSet<String>) -> Vec<usize> {
    current_uidls
        .iter()
        .filter(|(_, uidl)| !previous_uidls.contains(uidl))
        .map(|(index, _)| *index)
        .collect()
}

fn pop3_cursor_uidls(cursor: Option<&Value>) -> HashSet<String> {
    let Some(cursor) = cursor else {
        return HashSet::new();
    };
    if cursor.get("protocol").and_then(Value::as_str) != Some("pop3") {
        return HashSet::new();
    }
    cursor
        .get("uidls")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(ToOwned::to_owned)
        .collect()
}

fn read_uidl_list<S: Read + Write>(stream: &mut S) -> Result<Vec<(usize, String)>, String> {
    stream
        .write_all(b"UIDL\r\n")
        .map_err(|e| format!("发送 UIDL 失败: {}", e))?;
    let response = read_line(stream)?;
    if !response.starts_with("+OK") {
        return Err(format!("UIDL 响应失败: {}", response.trim()));
    }
    let data = read_multiline(stream)?;
    let mut result = Vec::new();
    for line in String::from_utf8_lossy(&data).lines() {
        let mut parts = line.split_whitespace();
        let Some(index) = parts.next().and_then(|value| value.parse::<usize>().ok()) else {
            continue;
        };
        let Some(uidl) = parts.next().filter(|value| !value.is_empty()) else {
            continue;
        };
        result.push((index, uidl.to_string()));
    }
    Ok(result)
}

// ── IO 辅助 ───────────────────────────────────────────────────

/// 从流中读取一行（直到 \r\n）
fn read_raw_line<R: Read>(stream: &mut R) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    let mut byte = [0u8; 1];

    loop {
        match stream.read(&mut byte) {
            Ok(0) => return Err("POP3 响应未结束，连接已断开".into()),
            Ok(_) => {
                buf.push(byte[0]);
                if buf.ends_with(b"\r\n") {
                    break;
                }
            }
            Err(e) => return Err(format!("读取失败: {}", e)),
        }
    }

    Ok(buf)
}

// Status codes are ASCII. Some servers append a GBK explanation after the code.
fn read_line<R: Read>(stream: &mut R) -> Result<String, String> {
    let bytes = read_raw_line(stream)?;
    Ok(String::from_utf8(bytes).unwrap_or_else(|err| {
        encoding_rs::GBK.decode_without_bom_handling(err.as_bytes()).0.into_owned()
    }))
}

/// 读取多行响应直到遇到单独的 '.'
fn read_multiline<R: Read>(stream: &mut R) -> Result<Vec<u8>, String> {
    let mut content = Vec::new();

    loop {
        let line = read_raw_line(stream)?;
        if line == b".\r\n" {
            break;
        }

        // 处理字节填充（以 .. 开头的行）
        if line.starts_with(b"..") {
            content.extend_from_slice(&line[1..]);
        } else {
            content.extend_from_slice(&line);
        }
    }

    Ok(content)
}

fn read_uidl_for_message<S: Read + Write>(stream: &mut S, msg_num: usize) -> Option<String> {
    let command = format!("UIDL {}\r\n", msg_num);
    if stream.write_all(command.as_bytes()).is_err() {
        return None;
    }

    let response = read_line(stream).ok()?;
    if !response.starts_with("+OK") {
        return None;
    }

    response
        .split_whitespace()
        .last()
        .map(str::trim)
        .filter(|value| !value.is_empty() && *value != "+OK")
        .map(|value| value.to_string())
}

// ── 邮件解析（未修改）─────────────────────────────────────────

fn fetch_single_pop3<S: Read + Write>(
    stream: &mut S,
    msg_num: usize,
) -> Result<EmailData, String> {
    let uidl = read_uidl_for_message(stream, msg_num);

    // 发送 RETR 命令
    stream
        .write_all(format!("RETR {}\r\n", msg_num).as_bytes())
        .map_err(|e| format!("发送失败: {}", e))?;

    let response = read_line(stream)?;

    if !response.starts_with("+OK") {
        return Err(format!("获取邮件失败: {}", response));
    }

    // 读取邮件内容直到遇到单独的 '.'
    let mail_content = read_multiline(stream)?;

    // 解析邮件
    let parsed = mailparse::parse_mail(&mail_content)
        .map_err(|e| format!("解析邮件失败: {}", e))?;

    let subject = find_header_value_ci(&parsed, "Subject").unwrap_or_else(|| "(无主题)".to_string());

    let from_addr = find_header_value_ci(&parsed, "From").unwrap_or_default();

    let to_addr = find_header_value_ci(&parsed, "To").unwrap_or_default();

    let message_id = find_header_value_ci(&parsed, "Message-ID")
        .or(uidl.map(|value| format!("pop3-uidl:{}", value)))
        .unwrap_or_else(|| format!("<pop3-{}@local>", msg_num));

    let (content_text, content_html, attachments) = extract_content(&parsed);

    let now = Utc::now().timestamp_millis();
    let email_time_ms = parse_email_timestamp_ms(&parsed, now);

    Ok(EmailData {
        message_id,
        subject,
        from_addr,
        to_addr,
        content_text,
        content_html,
        email_date_ms: email_time_ms,
        received_at_ms: email_time_ms,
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

fn parse_email_timestamp_ms(parsed: &mailparse::ParsedMail, fallback_ms: i64) -> i64 {
    let raw_date = parsed
        .headers
        .iter()
        .find(|h| h.get_key_ref().eq_ignore_ascii_case("Date"))
        .map(|h| h.get_value())
        .unwrap_or_default();

    chrono::DateTime::parse_from_rfc2822(raw_date.trim())
        .map(|dt| dt.timestamp_millis())
        .or_else(|_| chrono::DateTime::parse_from_rfc3339(raw_date.trim()).map(|dt| dt.timestamp_millis()))
        .unwrap_or(fallback_ms)
}

/// POP3 按 message_id 下载指定附件
pub async fn download_attachment(
    email: &str,
    password: &str,
    host: &str,
    port: u16,
    message_id: &str,
    filename: &str,
    save_path: &str,
    fallback_subject: Option<&str>,
    fallback_from_addr: Option<&str>,
    fallback_to_addr: Option<&str>,
    fallback_email_date_ms: Option<i64>,
) -> Result<(), String> {
    let email = email.to_string();
    let password = password.to_string();
    let host = host.to_string();
    let message_id = message_id.to_string();
    let filename = filename.to_string();
    let save_path = save_path.to_string();
    let fallback_subject = fallback_subject.map(|value| value.to_string());
    let fallback_from_addr = fallback_from_addr.map(|value| value.to_string());
    let fallback_to_addr = fallback_to_addr.map(|value| value.to_string());

    tokio::task::spawn_blocking(move || {
        let (mut tls, _) = connect_and_login(&host, port, &email, &password, None)?;

        // 获取邮件数量
        let total = read_mailbox_count(&mut tls)?;

        let expected_uidl = message_id.strip_prefix("pop3-uidl:").map(|value| value.to_string());

        // 从最新往前遍历全部邮件，找到 message_id 匹配的邮件
        for i in (1..=total).rev() {
            if let Some(expected) = expected_uidl.as_ref() {
                let current_uidl = read_uidl_for_message(&mut tls, i);
                if current_uidl.as_deref() != Some(expected.as_str()) {
                    continue;
                }

                let retr_cmd = format!("RETR {}\r\n", i);
                tls.write_all(retr_cmd.as_bytes()).map_err(|e| format!("发送失败: {}", e))?;
                let retr_first = read_line(&mut tls)?;
                if !retr_first.starts_with("+OK") {
                    return Err("获取邮件失败".to_string());
                }
                let raw = read_multiline(&mut tls)?;
                let parsed = mailparse::parse_mail(&raw).map_err(|e| format!("解析邮件失败: {}", e))?;
                let (_, _, attachments) = extract_content(&parsed);

                let att = attachments
                    .iter()
                    .find(|a| a.filename == filename)
                    .ok_or_else(|| format!("附件 {} 未找到", filename))?;

                if att.data.is_empty() {
                    return Err(format!("附件 {} 数据为空", filename));
                }

                std::fs::write(&save_path, &att.data).map_err(|e| format!("写入文件失败: {}", e))?;
                let _ = tls.write_all(b"QUIT\r\n");
                info!("✅ POP3 附件下载成功(UIDL): {} -> {}", filename, save_path);
                return Ok(());
            }

            // 用 TOP 取头部
            let top_cmd = format!("TOP {} 0\r\n", i);
            tls.write_all(top_cmd.as_bytes()).map_err(|e| format!("发送失败: {}", e))?;
            let first_line = read_line(&mut tls)?;
            if !first_line.starts_with("+OK") {
                continue;
            }
            let header_data = read_multiline(&mut tls)?;
            let header_str = String::from_utf8_lossy(&header_data);
            if !header_str.contains(&message_id) {
                continue;
            }

            // 匹配到，用 RETR 取完整邮件
            let retr_cmd = format!("RETR {}\r\n", i);
            tls.write_all(retr_cmd.as_bytes()).map_err(|e| format!("发送失败: {}", e))?;
            let retr_first = read_line(&mut tls)?;
            if !retr_first.starts_with("+OK") {
                return Err("获取邮件失败".to_string());
            }
            let raw = read_multiline(&mut tls)?;
            let parsed = mailparse::parse_mail(&raw).map_err(|e| format!("解析邮件失败: {}", e))?;
            let (_, _, attachments) = extract_content(&parsed);

            let att = attachments
                .iter()
                .find(|a| a.filename == filename)
                .ok_or_else(|| format!("附件 {} 未找到", filename))?;

            if att.data.is_empty() {
                return Err(format!("附件 {} 数据为空", filename));
            }

            std::fs::write(&save_path, &att.data).map_err(|e| format!("写入文件失败: {}", e))?;
            let _ = tls.write_all(b"QUIT\r\n");
            info!("✅ POP3 附件下载成功: {} -> {}", filename, save_path);
            return Ok(());
        }

        // 老数据可能是本地伪造 message_id，这里退回按主题/发件人/时间匹配
        if message_id.starts_with("<pop3-") {
            info!("POP3 附件下载进入元数据兜底匹配: {}", message_id);
            for i in (1..=total).rev() {
                let retr_cmd = format!("RETR {}\r\n", i);
                tls.write_all(retr_cmd.as_bytes()).map_err(|e| format!("发送失败: {}", e))?;
                let retr_first = read_line(&mut tls)?;
                if !retr_first.starts_with("+OK") {
                    continue;
                }
                let raw = read_multiline(&mut tls)?;
                let parsed = match mailparse::parse_mail(&raw) {
                    Ok(parsed) => parsed,
                    Err(_) => continue,
                };

                if !matches_fallback_email_metadata(
                    &parsed,
                    fallback_subject.as_deref(),
                    fallback_from_addr.as_deref(),
                    fallback_to_addr.as_deref(),
                    fallback_email_date_ms,
                ) {
                    continue;
                }

                let (_, _, attachments) = extract_content(&parsed);
                let att = attachments
                    .iter()
                    .find(|a| a.filename == filename)
                    .ok_or_else(|| format!("附件 {} 未找到", filename))?;

                if att.data.is_empty() {
                    return Err(format!("附件 {} 数据为空", filename));
                }

                std::fs::write(&save_path, &att.data).map_err(|e| format!("写入文件失败: {}", e))?;
                let _ = tls.write_all(b"QUIT\r\n");
                info!("✅ POP3 附件下载成功(元数据兜底): {} -> {}", filename, save_path);
                return Ok(());
            }
        }

        let _ = tls.write_all(b"QUIT\r\n");
        Err("邮件在服务器上未找到".to_string())
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?
}

fn normalize_mail_header(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_ascii_lowercase()
}

fn matches_fallback_email_metadata(
    parsed: &mailparse::ParsedMail,
    fallback_subject: Option<&str>,
    fallback_from_addr: Option<&str>,
    fallback_to_addr: Option<&str>,
    fallback_email_date_ms: Option<i64>,
) -> bool {
    let subject = find_header_value_ci(parsed, "Subject").unwrap_or_default();
    let from_addr = find_header_value_ci(parsed, "From").unwrap_or_default();
    let to_addr = find_header_value_ci(parsed, "To").unwrap_or_default();

    if let Some(expected_subject) = fallback_subject {
        if normalize_mail_header(&subject) != normalize_mail_header(expected_subject) {
            return false;
        }
    }

    if let Some(expected_from_addr) = fallback_from_addr {
        if normalize_mail_header(&from_addr) != normalize_mail_header(expected_from_addr) {
            return false;
        }
    }

    if let Some(expected_to_addr) = fallback_to_addr {
        if normalize_mail_header(&to_addr) != normalize_mail_header(expected_to_addr) {
            return false;
        }
    }

    if let Some(expected_email_date_ms) = fallback_email_date_ms.filter(|value| *value > 0) {
        let actual_email_date_ms = parse_email_timestamp_ms(parsed, expected_email_date_ms);
        if (actual_email_date_ms - expected_email_date_ms).abs() > 24 * 60 * 60 * 1000 {
            return false;
        }
    }

    true
}

#[cfg(test)]
mod tests {
    use super::{pop3_do_login, read_mailbox_count, read_multiline, select_new_uidls, ConnectError};
    use crate::mail::ProtocolFixture;
    use std::collections::HashSet;

    #[test]
    fn gbk_pass_rejection_is_terminal_and_does_not_echo_server_text() {
        let bytes = encoding_rs::GBK.encode("+OK user\r\n-ERR 登录受限 secret-echo\r\n").0;
        let mut stream = ProtocolFixture::new(bytes.into_owned());
        let err = pop3_do_login(&mut stream, "user@example.test", "fixture").unwrap_err();
        assert!(matches!(&err, ConnectError::Auth(_)));
        assert!(err.to_string().contains("安全限制"));
        assert!(!err.to_string().contains("secret-echo"));
        assert_eq!(super::classify_external_mailbox_failure(&err.to_string()), "mailbox");
    }

    #[test]
    fn service_disabled_is_distinct_from_wrong_password() {
        for reason in ["POP3 access is disabled", "未开启 POP3 服务"] {
            let message = super::pop3_rejection(reason);
            assert!(message.contains("未开启 POP3"));
            assert_eq!(super::classify_external_mailbox_failure(&message), "mailbox");
        }
        let message = super::pop3_rejection("invalid password");
        assert_eq!(super::classify_external_mailbox_failure(&message), "auth");
    }

    #[test]
    fn non_utf8_status_and_raw_message_are_read_separately() {
        let bytes = encoding_rs::GBK.encode("+OK user\r\n+OK 登录成功\r\n+OK 1 64\r\n").0;
        let mut stream = ProtocolFixture::new(bytes.into_owned());
        pop3_do_login(&mut stream, "user@example.test", "fixture").unwrap();
        assert_eq!(read_mailbox_count(&mut stream).unwrap(), 1);
        let mut data = &b"subject\r\n\r\n..\xff\xfe\r\n . \r\n.\r\n"[..];
        assert_eq!(read_multiline(&mut data).unwrap(), b"subject\r\n\r\n.\xff\xfe\r\n . \r\n");
        assert!(read_multiline(&mut &b"truncated\r\n"[..]).is_err());
    }

    #[test]
    fn truncated_retr_is_not_reported_as_successful_empty_sync() {
        let stream = ProtocolFixture::new(concat!(
            "+OK 1 30\r\n+OK list\r\n1 uid1\r\n.\r\n+OK 1 uid1\r\n",
            "+OK mail\r\nSubject: fixture\r\n\r\nincomplete"
        ));
        assert!(super::fetch_pop3_session(stream, 20, false, None).is_err());
    }

    #[test]
    fn invalid_or_rejected_stat_is_not_an_empty_mailbox() {
        for status in ["-ERR denied\r\n", "+OK invalid size\r\n", "+OK 0"] {
            assert!(read_mailbox_count(&mut ProtocolFixture::new(status)).is_err());
        }
        assert_eq!(read_mailbox_count(&mut ProtocolFixture::new("+OK 0 0\r\n")).unwrap(), 0);
    }

    #[test]
    fn pop3_cursor_only_returns_unseen_uidls() {
        let previous = HashSet::from(["old-a".to_string(), "old-b".to_string()]);
        let current = vec![
            (1, "old-a".to_string()),
            (2, "new-c".to_string()),
            (3, "new-d".to_string()),
        ];

        assert_eq!(select_new_uidls(&current, &previous), vec![2, 3]);
    }
}
