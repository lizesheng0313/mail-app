use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

static FILE_LOCK: Mutex<()> = Mutex::new(());
const MAX_BYTES: usize = 10 * 1024 * 1024;

#[derive(Clone, Serialize, Deserialize)]
pub struct Directory {
    id: String,
    name: String,
    path: String,
    owner: String,
}

#[derive(Default, Serialize, Deserialize)]
struct Registry {
    device: String,
    directories: Vec<Directory>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRequest {
    owner: String,
    directory_id: String,
    task_id: String,
    file_id: String,
    filename: String,
    subdirectory: String,
    conflict: String,
    content_base64: String,
    sha256: String,
    expires_at: u64,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct SavedFile {
    file_id: String,
    filename: String,
    path: String,
    status: String,
}

#[derive(Serialize, Deserialize)]
struct Receipt {
    input_hash: String,
    file: SavedFile,
    completed: bool,
}

fn digest(value: &[u8]) -> String {
    format!("{:x}", Sha256::digest(value))
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn nonce() -> String {
    use std::hash::{BuildHasher, Hasher};
    let random = std::collections::hash_map::RandomState::new().build_hasher().finish();
    digest(format!("{}-{}-{}", now_ms(), std::process::id(), random).as_bytes())[..32].into()
}

fn root() -> Result<PathBuf, String> {
    dirs::data_local_dir().map(|path| path.join("fmm-workflow-files"))
        .ok_or_else(|| "无法读取电脑配置目录".into())
}

fn atomic_json(path: &Path, value: &impl Serialize) -> Result<(), String> {
    fs::create_dir_all(path.parent().ok_or("配置位置无效")?).map_err(|_| "无法创建电脑配置目录")?;
    let temporary = path.with_extension(format!("{}.tmp", nonce()));
    let content = serde_json::to_vec(value).map_err(|_| "保存电脑配置失败")?;
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = (|| {
        let mut file = options.open(&temporary).map_err(|_| "无法写入电脑配置")?;
        file.write_all(&content).map_err(|_| "电脑配置写入失败")?;
        file.sync_all().map_err(|_| "电脑配置写入失败")?;
        fs::rename(&temporary, path).map_err(|_| "电脑配置保存失败")?;
        Ok(())
    })();
    if result.is_err() { let _ = fs::remove_file(temporary); }
    result
}

fn registry(storage: &Path) -> Result<Registry, String> {
    let path = storage.join("directories.json");
    if !path.exists() { return Ok(Registry::default()); }
    serde_json::from_slice(&fs::read(path).map_err(|_| "无法读取已选择的文件夹")?)
        .map_err(|_| "已选择的文件夹配置损坏".into())
}

fn add_directory(storage: &Path, owner: &str, path: &str) -> Result<Vec<Directory>, String> {
    if owner.is_empty() || owner.len() > 300 { return Err("登录信息无效".into()); }
    let canonical = fs::canonicalize(path).map_err(|_| "保存文件夹不存在或无法访问")?;
    if !canonical.is_dir() { return Err("请选择文件夹".into()); }
    let canonical = canonical.to_string_lossy().to_string();
    let mut state = registry(storage)?;
    if !state.directories.iter().any(|item| item.owner == owner && item.path == canonical) {
        if state.directories.iter().filter(|item| item.owner == owner).count() >= 20 {
            return Err("最多选择 20 个保存文件夹".into());
        }
        if state.device.is_empty() { state.device = nonce(); }
        let id = digest(format!("{}|{}|{}", state.device, owner, canonical).as_bytes())[..32].to_string();
        let name = Path::new(&canonical).file_name().unwrap_or_default().to_string_lossy().chars().take(100).collect::<String>();
        state.directories.push(Directory { id, name: if name.is_empty() { "文件夹".into() } else { name },
                                           path: canonical, owner: owner.into() });
        atomic_json(&storage.join("directories.json"), &state)?;
    }
    Ok(state.directories.into_iter().filter(|item| item.owner == owner).collect())
}

fn safe_name(value: &str) -> Result<String, String> {
    let mut name: String = value.chars().map(|character|
        if character.is_control() || "<>:\"/\\|?*".contains(character) { '_' } else { character }).collect();
    name = name.trim_matches([' ', '.']).to_string();
    while name.len() > 230 { name.pop(); }
    let stem = name.split('.').next().unwrap_or("").to_uppercase();
    if ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5",
        "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5",
        "LPT6", "LPT7", "LPT8", "LPT9"].contains(&stem.as_str()) { name.insert(0, '_'); }
    if name.is_empty() { return Err("文件名为空".into()); }
    Ok(name)
}

fn target_directory(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if fs::symlink_metadata(root).map_err(|_| "保存文件夹已不存在")?.file_type().is_symlink()
        || fs::canonicalize(root).map_err(|_| "保存文件夹无法访问")? != root {
        return Err("保存文件夹已变化，请重新选择".into());
    }
    let normalized = relative.replace('\\', "/");
    if normalized.contains(':') || normalized.chars().any(|value| value.is_control())
        || normalized.split('/').filter(|part| !part.is_empty()).count() > 12 {
        return Err("子文件夹位置无效".into());
    }
    let mut target = root.to_path_buf();
    for component in Path::new(&normalized).components() {
        let Component::Normal(part) = component else { return Err("子文件夹不能使用绝对路径或上级目录".into()); };
        if part.to_string_lossy().ends_with([' ', '.']) { return Err("子文件夹名称无效".into()); }
        target.push(part);
        match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() =>
                return Err("子文件夹不能使用链接或文件".into()),
            Ok(_) => (),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound =>
                fs::create_dir(&target).map_err(|_| "无法创建子文件夹")?,
            Err(_) => return Err("无法访问子文件夹".into()),
        }
        if !fs::canonicalize(&target).map_err(|_| "子文件夹无法访问")?.starts_with(root) {
            return Err("子文件夹不在选择的保存位置中".into());
        }
    }
    Ok(target)
}

fn select_path(directory: &Path, filename: &str, conflict: &str) -> Result<PathBuf, String> {
    let first = directory.join(filename);
    if conflict != "rename" || !first.exists() { return Ok(first); }
    let path = Path::new(filename);
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let suffix = path.extension().map(|value| format!(".{}", value.to_string_lossy())).unwrap_or_default();
    for number in 1..=9999 {
        let candidate = directory.join(format!("{} ({}){}", stem, number, suffix));
        if !candidate.exists() { return Ok(candidate); }
    }
    Err("同名文件过多".into())
}

fn file_matches(path: &Path, expected_size: usize, expected_hash: &str) -> Result<bool, String> {
    let file = fs::File::open(path).map_err(|_| "无法核对已保存文件")?;
    if file.metadata().map_err(|_| "无法核对已保存文件")?.len() != expected_size as u64 { return Ok(false); }
    let mut content = Vec::new();
    file.take((MAX_BYTES + 1) as u64).read_to_end(&mut content).map_err(|_| "无法核对已保存文件")?;
    Ok(content.len() == expected_size && digest(&content) == expected_hash)
}

fn save_at(storage: &Path, request: SaveRequest) -> Result<SavedFile, String> {
    if request.expires_at <= now_ms() { return Err("保存任务已超时".into()); }
    if request.task_id.len() != 32 || !request.task_id.bytes().all(|byte| byte.is_ascii_hexdigit())
        || request.file_id.len() != 37 || !request.file_id.starts_with("file_")
        || !request.file_id[5..].bytes().all(|byte| byte.is_ascii_hexdigit())
        || !["rename", "skip", "replace"].contains(&request.conflict.as_str()) {
        return Err("保存任务参数无效".into());
    }
    if request.content_base64.len() > (MAX_BYTES + 2) / 3 * 4 { return Err("文件超过 10MB".into()); }
    let content = base64::engine::general_purpose::STANDARD.decode(&request.content_base64).map_err(|_| "文件编码无效")?;
    if content.is_empty() || content.len() > MAX_BYTES || digest(&content) != request.sha256 {
        return Err("文件内容校验失败".into());
    }
    let state = registry(storage)?;
    let directory = state.directories.iter().find(|item| item.id == request.directory_id && item.owner == request.owner)
        .ok_or("保存文件夹未选择或已移除")?;
    let parent = target_directory(Path::new(&directory.path), &request.subdirectory)?;
    let filename = safe_name(&request.filename)?;
    let receipt_path = storage.join("receipts").join(digest(request.owner.as_bytes()))
        .join(format!("{}-{}.json", request.task_id, request.file_id));
    let input_hash = digest(format!("{}|{}|{}|{}|{}", request.directory_id, request.subdirectory,
                                   filename, request.conflict, request.sha256).as_bytes());
    let mut receipt = if receipt_path.exists() {
        let previous: Receipt = serde_json::from_slice(&fs::read(&receipt_path).map_err(|_| "无法读取保存记录")?)
            .map_err(|_| "保存记录损坏")?;
        if previous.input_hash != input_hash || Path::new(&previous.file.path).parent() != Some(parent.as_path()) {
            return Err("重复任务的文件参数不一致".into());
        }
        let existing = Path::new(&previous.file.path);
        if fs::symlink_metadata(existing).map(|metadata| metadata.file_type().is_symlink()).unwrap_or(false) {
            return Err("目标文件不能是链接".into());
        }
        if previous.file.status == "skipped" && existing.is_file() { return Ok(previous.file); }
        if existing.is_file() && file_matches(existing, content.len(), &request.sha256)? {
            let completed = Receipt { completed: true, ..previous };
            atomic_json(&receipt_path, &completed)?;
            return Ok(completed.file);
        }
        if previous.completed { return Err("已保存的文件被移动或修改，请检查目标文件夹".into()); }
        previous
    } else {
        let destination = select_path(&parent, &filename, &request.conflict)?;
        let skipped = request.conflict == "skip" && destination.is_file();
        let file = SavedFile { file_id: request.file_id.clone(),
            filename: destination.file_name().unwrap().to_string_lossy().to_string(),
            path: destination.to_string_lossy().to_string(), status: if skipped { "skipped" } else { "saved" }.into() };
        let receipt = Receipt { input_hash, file, completed: skipped };
        atomic_json(&receipt_path, &receipt)?;
        receipt
    };
    let destination = PathBuf::from(&receipt.file.path);
    if fs::symlink_metadata(&destination).map(|metadata| metadata.file_type().is_symlink()).unwrap_or(false) {
        return Err("目标文件不能是链接".into());
    }
    if receipt.file.status == "skipped" { return Ok(receipt.file); }
    if request.expires_at <= now_ms() { return Err("保存任务已超时".into()); }
    let temporary = parent.join(format!(".fmm-{}.tmp", nonce()));
    let outcome = (|| {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&temporary).map_err(|_| "无法写入保存文件夹")?;
        file.write_all(&content).map_err(|_| "文件写入失败，磁盘可能已满")?;
        file.sync_all().map_err(|_| "文件写入未完成")?;
        if request.conflict == "replace" {
            fs::rename(&temporary, &destination).map_err(|_| "无法替换同名文件")?;
        } else {
            if fs::hard_link(&temporary, &destination).is_err() {
                // Removable disks and network-mounted folders may not support hard links.
                let mut output = OpenOptions::new().write(true).create_new(true).open(&destination)
                    .map_err(|_| "目标位置已有同名文件或无法保存")?;
                if output.write_all(&content).and_then(|_| output.sync_all()).is_err() {
                    drop(output);
                    let _ = fs::remove_file(&destination);
                    return Err("文件写入失败，磁盘可能已满".into());
                }
            }
            fs::remove_file(&temporary).map_err(|_| "无法完成文件保存")?;
        }
        receipt.completed = true;
        atomic_json(&receipt_path, &receipt)?;
        Ok(receipt.file.clone())
    })();
    let _ = fs::remove_file(temporary);
    outcome
}

#[tauri::command]
pub fn workflow_directories(owner: String) -> Result<Vec<Directory>, String> {
    let _guard = FILE_LOCK.lock().map_err(|_| "电脑文件服务不可用")?;
    Ok(registry(&root()?)?.directories.into_iter().filter(|item| item.owner == owner).collect())
}

#[tauri::command]
pub fn add_workflow_directory(owner: String, path: String) -> Result<Vec<Directory>, String> {
    let _guard = FILE_LOCK.lock().map_err(|_| "电脑文件服务不可用")?;
    add_directory(&root()?, &owner, &path)
}

#[tauri::command]
pub fn remove_workflow_directory(owner: String, directory_id: String) -> Result<Vec<Directory>, String> {
    let _guard = FILE_LOCK.lock().map_err(|_| "电脑文件服务不可用")?;
    let storage = root()?;
    let mut state = registry(&storage)?;
    state.directories.retain(|item| item.owner != owner || item.id != directory_id);
    atomic_json(&storage.join("directories.json"), &state)?;
    Ok(state.directories.into_iter().filter(|item| item.owner == owner).collect())
}

#[tauri::command]
pub async fn save_workflow_file(request: SaveRequest) -> Result<SavedFile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FILE_LOCK.lock().map_err(|_| "电脑文件服务不可用")?;
        save_at(&root()?, request)
    }).await.map_err(|_| "电脑文件服务不可用")?
}

// A website supplies only the file. The authenticated task selects the destination.
pub(crate) struct BrowserDownload {
    owner: String,
    task_id: String,
    expires_at: u64,
    directory_id: String,
    subdirectory: String,
    conflict: String,
}

#[derive(Deserialize)]
struct BrowserFile {
    filename: String,
    content_base64: String,
    sha256: String,
    size: usize,
}

impl BrowserDownload {
    pub(crate) fn authorize(
        owner: &str, task_id: &str, expires_at: u64, params: &serde_json::Value,
    ) -> Result<Self, String> {
        let directory_id = params["directory_id"].as_str().ok_or("请选择保存文件夹")?;
        let conflict = params["conflict"].as_str().unwrap_or("rename");
        if !["rename", "skip"].contains(&conflict) || expires_at <= now_ms()
            || task_id.len() != 32 || !task_id.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err("下载任务无效或已超时".into());
        }
        if !workflow_directories(owner.to_owned())?.iter().any(|item| item.id == directory_id) {
            return Err("保存文件夹未选择或已移除".into());
        }
        Ok(Self {
            owner: owner.into(), task_id: task_id.into(), expires_at,
            directory_id: directory_id.into(), conflict: conflict.into(),
            subdirectory: params["subdirectory"].as_str().unwrap_or_default().into(),
        })
    }

    fn save_in(self, storage: &Path, file: BrowserFile) -> Result<serde_json::Value, String> {
        if file.size == 0 || file.size > MAX_BYTES || file.filename.contains(['/', '\\', ':'])
            || file.filename.chars().any(char::is_control)
            || file.content_base64.trim_end_matches('=').len() * 3 / 4 != file.size {
            return Err("下载文件无效或超过 10 MB".into());
        }
        let saved = save_at(storage, SaveRequest {
            owner: self.owner, directory_id: self.directory_id, file_id: format!("file_{}", self.task_id),
            task_id: self.task_id, filename: file.filename, subdirectory: self.subdirectory,
            conflict: self.conflict, content_base64: file.content_base64,
            sha256: file.sha256, expires_at: self.expires_at,
        })?;
        Ok(serde_json::json!({
            "success": true, "status": saved.status, "filename": saved.filename, "size": file.size
        }))
    }

    pub(crate) async fn save(self, payload: serde_json::Value) -> Result<serde_json::Value, String> {
        let file = serde_json::from_value(payload).map_err(|_| "下载文件无效")?;
        tauri::async_runtime::spawn_blocking(move || {
            let _guard = FILE_LOCK.lock().map_err(|_| "电脑文件服务不可用")?;
            self.save_in(&root()?, file)
        }).await.map_err(|_| "电脑文件服务不可用")?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (PathBuf, PathBuf, String) {
        let base = std::env::temp_dir().join(format!("workflow-files-test-{}", nonce()));
        let directory = base.join("invoices");
        fs::create_dir_all(&directory).unwrap();
        let id = add_directory(&base.join("config"), "server|41", directory.to_str().unwrap()).unwrap()[0].id.clone();
        (base, directory, id)
    }

    fn request(id: &str) -> SaveRequest {
        SaveRequest { owner: "server|41".into(), directory_id: id.into(), task_id: nonce(),
            file_id: format!("file_{}", "a".repeat(32)), filename: "发票.txt".into(),
            subdirectory: "2026/12".into(), conflict: "rename".into(),
            content_base64: base64::engine::general_purpose::STANDARD.encode("发票测试"),
            sha256: digest("发票测试".as_bytes()), expires_at: now_ms() + 60000 }
    }

    #[test]
    #[ignore = "requires scripts/prepare_browser.py and Chrome"]
    fn chrome_download_to_authorized_directory() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("browser");
        let node = if cfg!(windows) { "driver/node.exe" } else { "driver/node" };
        let output = std::process::Command::new(root.join(node))
            .current_dir(root)
            .env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .arg("-e")
            .arg(r##"
                const { createSession, run } = require('./worker.cjs')
                ;(async () => {
                  const s = await createSession('chrome', true)
                  try {
                    await s.page.setContent('<a id="link" download="invoice.txt" href="data:text/plain,Invoice%20300">Save</a>')
                    const result = await run(s, 'download_file', { selector: '#link' })
                    process.stdout.write(JSON.stringify(result.download))
                  } finally { await s.browser.close() }
                })().catch(e => { console.error(e); process.exitCode = 1 })
            "##)
            .output().unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        let file: BrowserFile = serde_json::from_slice(&output.stdout).unwrap();
        let (base, directory, id) = setup();
        let task = BrowserDownload {
            owner: "server|41".into(), task_id: nonce(), expires_at: now_ms() + 60000,
            directory_id: id, subdirectory: "".into(), conflict: "rename".into(),
        };
        let receipt = task.save_in(&base.join("config"), file).unwrap();
        assert_eq!(receipt["status"], "saved");
        assert_eq!(fs::read(directory.join("invoice.txt")).unwrap(), b"Invoice 300");
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn browser_download_writes_only_to_owner_and_returns_no_path_or_bytes() {
        let (base, directory, id) = setup();
        let storage = base.join("config");
        let target = |owner: &str| BrowserDownload {
            owner: owner.into(), task_id: nonce(), expires_at: now_ms() + 60000,
            directory_id: id.clone(), subdirectory: "2026/12".into(), conflict: "rename".into(),
        };
        let file = || BrowserFile {
            filename: "invoice.txt".into(), size: 11, sha256: digest(b"Invoice 300"),
            content_base64: base64::engine::general_purpose::STANDARD.encode(b"Invoice 300"),
        };
        assert!(target("other").save_in(&storage, file()).is_err());
        let mut escaped = file();
        escaped.filename = "../invoice.txt".into();
        assert!(target("server|41").save_in(&storage, escaped).is_err());
        let mut oversized = file();
        oversized.size = MAX_BYTES + 1;
        assert!(target("server|41").save_in(&storage, oversized).is_err());
        let receipt = target("server|41").save_in(&storage, file()).unwrap();
        assert_eq!(receipt, serde_json::json!({
            "success": true, "filename": "invoice.txt", "size": 11, "status": "saved"
        }));
        assert_eq!(fs::read(directory.join("2026/12/invoice.txt")).unwrap(), b"Invoice 300");
        let renamed = target("server|41").save_in(&storage, file()).unwrap();
        assert_eq!(renamed["filename"], "invoice (1).txt");
        let mut skip = target("server|41");
        skip.conflict = "skip".into();
        assert_eq!(skip.save_in(&storage, file()).unwrap()["status"], "skipped");
        assert_eq!(fs::read_dir(directory.join("2026/12")).unwrap().count(), 2);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn actual_files_and_repeat_receipts() {
        let (base, directory, id) = setup();
        let first = request(&id);
        let task_id = first.task_id.clone();
        let saved = save_at(&base.join("config"), first).unwrap();
        assert_eq!(fs::read_to_string(&saved.path).unwrap(), "发票测试");
        let mut replay = request(&id);
        replay.task_id = task_id;
        assert_eq!(save_at(&base.join("config"), replay).unwrap().path, saved.path);
        assert_eq!(fs::read_dir(directory.join("2026/12")).unwrap().count(), 1);
        let renamed = save_at(&base.join("config"), request(&id)).unwrap();
        assert!(renamed.filename.contains("(1)"));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn owner_paths_expiry_and_content_are_checked() {
        let (base, directory, id) = setup();
        for (owner, subdirectory, hash, expiry) in [
            ("other", "", digest("发票测试".as_bytes()), now_ms() + 60000),
            ("server|41", "../escape", digest("发票测试".as_bytes()), now_ms() + 60000),
            ("server|41", "/absolute", digest("发票测试".as_bytes()), now_ms() + 60000),
            ("server|41", "D:\\escape", digest("发票测试".as_bytes()), now_ms() + 60000),
            ("server|41", "", "invalid".into(), now_ms() + 60000),
            ("server|41", "", digest("发票测试".as_bytes()), 0),
        ] {
            let mut value = request(&id);
            value.owner = owner.into(); value.subdirectory = subdirectory.into();
            value.sha256 = hash; value.expires_at = expiry;
            assert!(save_at(&base.join("config"), value).is_err());
        }
        assert_eq!(fs::read_dir(directory).unwrap().count(), 0);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn skip_replace_and_changed_saved_file() {
        let (base, _directory, id) = setup();
        let first = save_at(&base.join("config"), request(&id)).unwrap();
        let mut skip = request(&id); skip.conflict = "skip".into();
        assert_eq!(save_at(&base.join("config"), skip).unwrap().status, "skipped");
        let mut replace = request(&id); replace.conflict = "replace".into();
        replace.content_base64 = base64::engine::general_purpose::STANDARD.encode("新的内容");
        replace.sha256 = digest("新的内容".as_bytes());
        let task = replace.task_id.clone();
        let saved = save_at(&base.join("config"), replace).unwrap();
        assert_eq!(saved.path, first.path);
        assert_eq!(fs::read_to_string(&saved.path).unwrap(), "新的内容");
        let mut changed = request(&id); changed.task_id = task;
        assert!(save_at(&base.join("config"), changed).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn rejects_linked_subdirectory() {
        let (base, directory, id) = setup();
        std::os::unix::fs::symlink(std::env::temp_dir(), directory.join("linked")).unwrap();
        let mut value = request(&id); value.subdirectory = "linked".into();
        assert!(save_at(&base.join("config"), value).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
