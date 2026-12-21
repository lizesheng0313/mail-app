use std::collections::HashSet;
use std::net::{TcpStream, ToSocketAddrs};
use std::process::Command;
use std::time::Duration;

#[derive(Debug)]
struct SrvRecord {
    priority: u16,
    weight: u16,
    port: u16,
    host: String,
}

pub fn extract_root_domain(host: &str) -> String {
    let parts: Vec<&str> = host.split('.').filter(|item| !item.is_empty()).collect();
    if parts.len() < 2 {
        return host.to_string();
    }

    let compound_suffixes = [
        ("co", "uk"),
        ("org", "uk"),
        ("ac", "uk"),
        ("gov", "uk"),
        ("com", "au"),
        ("net", "au"),
        ("org", "au"),
        ("com", "br"),
        ("com", "cn"),
        ("net", "cn"),
        ("org", "cn"),
        ("co", "jp"),
        ("com", "hk"),
        ("com", "sg"),
        ("co", "kr"),
    ];

    if parts.len() >= 3 {
        let last = parts[parts.len() - 1];
        let second = parts[parts.len() - 2];
        let third = parts[parts.len() - 3];
        if compound_suffixes
            .iter()
            .any(|(left, right)| second == *left && last == *right)
        {
            return format!("{}.{}.{}", third, second, last);
        }
    }

    format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1])
}

pub fn dedupe_candidates(candidates: Vec<(String, u16)>) -> Vec<(String, u16)> {
    let mut seen: HashSet<(String, u16)> = HashSet::new();
    let mut unique = Vec::new();
    for (host, port) in candidates {
        let key = (host.to_ascii_lowercase(), port);
        if seen.insert(key) {
            unique.push((host, port));
        }
    }
    unique
}

pub fn probe_tcp_sync(host: &str, port: u16) -> bool {
    let addr = match (host, port).to_socket_addrs() {
        Ok(mut addresses) => match addresses.next() {
            Some(address) => address,
            None => return false,
        },
        Err(_) => return false,
    };
    TcpStream::connect_timeout(&addr, Duration::from_secs(3)).is_ok()
}

// nslookup prints either "mail exchanger = 10 mx.example." (Unix) or
// "MX preference = 10, mail exchanger = mx.example" (Windows).
fn primary_mx(output: &str, dig: bool) -> Option<String> {
    output.lines().filter_map(|line| {
        let line = line.to_ascii_lowercase();
        let (prefix, record) = if dig {
            ("", line.as_str())
        } else {
            let (prefix, record) = line.split_once("mail exchanger")?;
            (prefix, record.trim_start().strip_prefix('=')?)
        };
        let mut fields = record.split_whitespace();
        let priority = if let Some((_, pref)) = prefix.split_once("preference") {
            pref.trim().strip_prefix('=')?.trim_end().trim_end_matches(',').trim()
        } else {
            fields.next()?
        }.parse::<u16>().ok()?;
        let host = fields.next()?.trim_end_matches('.');
        if fields.next().is_some() || host.is_empty() {
            return None;
        }
        Some((priority, host.to_owned()))
    }).min_by_key(|(priority, _)| *priority).map(|(_, host)| host)
}

pub fn query_primary_mx(domain: &str) -> Option<String> {
    if let Ok(output) = Command::new("nslookup").args(["-type=mx", domain]).output() {
        if let Some(host) = primary_mx(&String::from_utf8_lossy(&output.stdout), false) {
            return Some(host);
        }
    }
    let output = Command::new("dig").args(["+short", "MX", domain]).output().ok()?;
    primary_mx(&String::from_utf8_lossy(&output.stdout), true)
}

pub fn query_srv_records(service: &str, domain: &str) -> Vec<(String, u16)> {
    let lookup_name = format!("_{}._tcp.{}", service, domain);
    let mut records = parse_srv_nslookup(&lookup_name);
    if records.is_empty() {
        records = parse_srv_dig(&lookup_name);
    }
    records.sort_by(|left, right| {
        left.priority
            .cmp(&right.priority)
            .then(right.weight.cmp(&left.weight))
    });
    dedupe_candidates(
        records
            .into_iter()
            .map(|record| (record.host, record.port))
            .collect(),
    )
}

fn parse_srv_nslookup(lookup_name: &str) -> Vec<SrvRecord> {
    let output = match Command::new("nslookup")
        .args(["-type=srv", lookup_name])
        .output()
    {
        Ok(output) => output,
        Err(_) => return Vec::new(),
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut records = Vec::new();
    let mut current_priority: Option<u16> = None;
    let mut current_weight: Option<u16> = None;
    let mut current_port: Option<u16> = None;

    for line in stdout.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();

        if let Some(values) = trimmed.split("service =").nth(1) {
            let parts: Vec<&str> = values.split_whitespace().collect();
            if parts.len() >= 4 {
                let priority = parts[0].parse::<u16>().unwrap_or(100);
                let weight = parts[1].parse::<u16>().unwrap_or(0);
                let port = parts[2].parse::<u16>().unwrap_or(0);
                let host = parts[3].trim_end_matches('.').to_string();
                if port > 0 && !host.is_empty() {
                    records.push(SrvRecord {
                        priority,
                        weight,
                        port,
                        host,
                    });
                }
            }
            continue;
        }

        if let Some(value) = lower.split("priority =").nth(1) {
            current_priority = value.trim().trim_matches(',').parse::<u16>().ok();
            continue;
        }
        if let Some(value) = lower.split("weight =").nth(1) {
            current_weight = value.trim().trim_matches(',').parse::<u16>().ok();
            continue;
        }
        if let Some(value) = lower.split("port =").nth(1) {
            current_port = value.trim().trim_matches(',').parse::<u16>().ok();
            continue;
        }
        if let Some(value) = lower.split("svr hostname =").nth(1) {
            let host = value.trim().trim_end_matches('.').to_string();
            if let Some(port) = current_port {
                records.push(SrvRecord {
                    priority: current_priority.unwrap_or(100),
                    weight: current_weight.unwrap_or(0),
                    port,
                    host,
                });
            }
            current_priority = None;
            current_weight = None;
            current_port = None;
        }
    }

    records
}

fn parse_srv_dig(lookup_name: &str) -> Vec<SrvRecord> {
    let output = match Command::new("dig")
        .args(["+short", "SRV", lookup_name])
        .output()
    {
        Ok(output) => output,
        Err(_) => return Vec::new(),
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut records = Vec::new();
    for line in stdout.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }
        let priority = parts[0].parse::<u16>().unwrap_or(100);
        let weight = parts[1].parse::<u16>().unwrap_or(0);
        let port = parts[2].parse::<u16>().unwrap_or(0);
        let host = parts[3].trim_end_matches('.').to_string();
        if port > 0 && !host.is_empty() {
            records.push(SrvRecord {
                priority,
                weight,
                port,
                host,
            });
        }
    }
    records
}

#[cfg(test)]
mod mx_tests {
    use super::primary_mx;
    use crate::mail::provider_constants::find_hosted_provider_by_mx;

    #[test]
    fn lowest_priority_number_wins_without_becoming_part_of_the_host() {
        for (output, dig) in [
            ("corp.test mail exchanger = 50 backup.test.\ncorp.test mail exchanger = 10 MXBIZ1.QQ.COM.", false),
            ("corp.test MX preference = 20, mail exchanger = backup.test\ncorp.test MX preference = 0, mail exchanger = mxbiz1.qq.com", false),
            ("50 backup.test.\n1 mxbiz1.qq.com.", true),
        ] {
            let mx = primary_mx(output, dig).unwrap();
            assert_eq!(mx, "mxbiz1.qq.com");
            assert_eq!(find_hosted_provider_by_mx(&mx).unwrap().profile.imap_host, "imap.exmail.qq.com");
        }
    }

    #[test]
    fn skips_null_mx_and_invalid_or_incomplete_results() {
        assert_eq!(primary_mx("corp.test mail exchanger = 0 .", false), None);
        assert_eq!(primary_mx("mail exchanger = 8\nmail exchanger = none mx.test", false), None);
        assert_eq!(primary_mx("mail exchanger = 5 mx.custom.test.", false).as_deref(), Some("mx.custom.test"));
    }
}
