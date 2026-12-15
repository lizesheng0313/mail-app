//! Local browser runtime, shared across sessions on this computer.
//! Only the desktop build chooses the host, version, architecture and content hash.
use flate2::read::GzDecoder;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

const MAX_DOWNLOAD: u64 = 48 * 1024 * 1024;
const MAX_UNPACKED: u64 = 160 * 1024 * 1024;
const MAX_FILES: usize = 512;
const INVALID: &str = "浏览器组件校验失败，请重试";
const NETWORK: &str = "浏览器组件下载失败，请检查网络后重试";
const STORAGE: &str = "无法保存浏览器组件，请检查可用空间和目录权限";
static INSTALL: Mutex<()> = Mutex::const_new(());

#[derive(Clone)]
struct Component {
    url: String,
    digest: String,
}

impl Component {
    fn for_target(os: &str, arch: &str) -> Result<Self, String> {
        let target = match (os, arch) {
            ("macos", "aarch64") => "darwin-arm64",
            ("macos", "x86_64") => "darwin-x64",
            ("windows", "x86_64") => "windows-x64",
            ("linux", "x86_64") => "linux-x64",
            _ => return Err("当前系统不支持本地浏览器组件".into()),
        };
        let spec: serde_json::Value =
            serde_json::from_str(include_str!("../browser/components.json"))
                .map_err(|_| INVALID)?;
        let version = spec["version"].as_str().ok_or(INVALID)?;
        let digest = spec["sha256"][target]
            .as_str()
            .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
            .ok_or(INVALID)?;
        Ok(Self {
            url: format!(
                "https://zjkdongao.cn/downloads/mail-browser-{version}-{target}-{}.tar.gz",
                &digest[..16]
            ),
            digest: digest.to_string(),
        })
    }

    async fn ensure(&self, base: PathBuf, notify: impl Fn(&str)) -> Result<PathBuf, String> {
        let _guard = INSTALL.lock().await;
        let target = base.join(&self.digest[..16]);
        let path = target.clone();
        let expected = self.digest.clone();
        if tokio::task::spawn_blocking(move || verified(&path, &expected))
            .await
            .map_err(|_| INVALID)?
        {
            return Ok(target);
        }
        notify("downloading");
        let result = self.install(&base, target).await;
        notify(if result.is_ok() { "ready" } else { "failed" });
        result
    }

    async fn install(&self, base: &Path, target: PathBuf) -> Result<PathBuf, String> {
        fs::create_dir_all(base).map_err(|_| STORAGE)?;
        let staging = tempfile::Builder::new()
            .prefix(".install-")
            .tempdir_in(base)
            .map_err(|_| STORAGE)?;
        let archive = staging.path().join("component.tar.gz");
        let mut output = tokio::fs::File::create(&archive)
            .await
            .map_err(|_| STORAGE)?;
        let mut response = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(240))
            .build()
            .map_err(|_| NETWORK)?
            .get(&self.url)
            .send()
            .await
            .map_err(|_| NETWORK)?;
        if response.status() != reqwest::StatusCode::OK {
            return Err(NETWORK.into());
        }
        if response.content_length().is_some_and(|n| n > MAX_DOWNLOAD) {
            return Err(INVALID.into());
        }
        let mut size = 0;
        while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
            size += chunk.len() as u64;
            if size > MAX_DOWNLOAD {
                return Err(INVALID.into());
            }
            output.write_all(&chunk).await.map_err(|_| STORAGE)?;
        }
        output.flush().await.map_err(|_| STORAGE)?;
        drop(output);
        let digest = self.digest.clone();
        tokio::task::spawn_blocking(move || {
            let runtime = staging.path().join("runtime");
            unpack(&archive, &runtime).map_err(|_| INVALID)?;
            if !verified(&runtime, &digest) {
                return Err(INVALID.into());
            }
            // A second desktop process may have completed the same install.
            if target.try_exists().map_err(|_| STORAGE)? {
                if verified(&target, &digest) {
                    return Ok(target);
                }
                fs::rename(&target, staging.path().join("invalid")).map_err(|_| STORAGE)?;
            }
            if fs::rename(&runtime, &target).is_err() && !verified(&target, &digest) {
                return Err(STORAGE.into());
            }
            Ok(target)
        })
        .await
        .map_err(|_| INVALID)?
    }
}

fn unpack(archive: &Path, root: &Path) -> io::Result<()> {
    let reader = GzDecoder::new(File::open(archive)?);
    let mut tar = tar::Archive::new(reader.take(MAX_UNPACKED + 1024 * 1024));
    let mut total = 0;
    for (index, item) in tar.entries()?.raw(true).enumerate() {
        let mut item = item?;
        let name = String::from_utf8(item.path_bytes().into_owned())
            .map_err(|_| io::ErrorKind::InvalidData)?;
        if index >= MAX_FILES
            || !item.header().entry_type().is_file()
            || name.split('/').any(|part| {
                part.is_empty()
                    || part == "."
                    || part == ".."
                    || !part
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
            })
            || item.size() > MAX_UNPACKED - total
        {
            return Err(io::ErrorKind::InvalidData.into());
        }
        total += item.size();
        let file = root.join(&name);
        fs::create_dir_all(file.parent().ok_or(io::ErrorKind::InvalidData)?)?;
        let mut output = File::options().write(true).create_new(true).open(file)?;
        if io::copy(&mut item, &mut output)? != item.size() {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        #[cfg(unix)]
        if name == "node" {
            use std::os::unix::fs::PermissionsExt;
            output.set_permissions(fs::Permissions::from_mode(0o700))?;
        }
    }
    // Drain the gzip footer as well, so truncated downloads never install.
    io::copy(&mut tar.into_inner(), &mut io::sink())?;
    Ok(())
}

fn verified(root: &Path, digest: &str) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if root
            .join("node")
            .symlink_metadata()
            .is_ok_and(|m| m.permissions().mode() & 0o100 == 0)
        {
            return false;
        }
    }
    fingerprint(root).is_ok_and(|v| v == digest)
}

// Verify the complete file set, including cached executable and JS files, before each launch.
fn fingerprint(root: &Path) -> io::Result<String> {
    let mut files = Vec::new();
    let mut total = 0;
    for item in walkdir::WalkDir::new(root).follow_root_links(false) {
        let item = item?;
        if item.file_type().is_dir() {
            continue;
        }
        if !item.file_type().is_file() || files.len() >= MAX_FILES {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let name = item
            .path()
            .strip_prefix(root)
            .map_err(|_| io::ErrorKind::InvalidData)?
            .to_str()
            .ok_or(io::ErrorKind::InvalidData)?
            .replace('\\', "/");
        files.push((name, item.into_path()));
    }
    files.sort_unstable();
    let mut tree = Sha256::new();
    for (name, path) in files {
        let file = File::open(path)?;
        let mut hash = Sha256::new();
        total += io::copy(&mut file.take(MAX_UNPACKED - total + 1), &mut hash)?;
        if total > MAX_UNPACKED {
            return Err(io::ErrorKind::InvalidData.into());
        }
        tree.update(name.as_bytes());
        tree.update([0]);
        tree.update(hash.finalize());
    }
    Ok(format!("{:x}", tree.finalize()))
}

pub async fn ensure(app: AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|_| STORAGE)?
        .join("browser-components");
    let component = Component::for_target(std::env::consts::OS, std::env::consts::ARCH)?;
    component
        .ensure(base, |status| {
            let _ = app.emit("workflow-browser-component", status);
        })
        .await
}

#[cfg(test)]
mod tests;
