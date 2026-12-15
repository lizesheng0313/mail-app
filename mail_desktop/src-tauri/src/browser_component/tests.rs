use super::*;
use flate2::{write::GzEncoder, Compression};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::io::AsyncReadExt;

fn package(payload: &[u8]) -> (Vec<u8>, String) {
    let mut tar = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
    let mut tree = Sha256::new();
    for (name, bytes) in [("node", payload), ("package/index.js", b"fixture")] {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        tar.append_data(&mut header, name, bytes).unwrap();
        tree.update(name.as_bytes());
        tree.update([0]);
        tree.update(Sha256::digest(bytes));
    }
    (
        tar.into_inner().unwrap().finish().unwrap(),
        format!("{:x}", tree.finalize()),
    )
}

async fn serve(body: Vec<u8>) -> (String, Arc<AtomicUsize>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let calls = Arc::new(AtomicUsize::new(0));
    let hits = calls.clone();
    tokio::spawn(async move {
        while let Ok((mut client, _)) = listener.accept().await {
            let mut buffer = [0; 4096];
            client.read(&mut buffer).await.unwrap();
            hits.fetch_add(1, Ordering::Relaxed);
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            client.write_all(head.as_bytes()).await.unwrap();
            client.write_all(&body).await.unwrap();
        }
    });
    (format!("http://{addr}/component"), calls)
}

#[test]
fn separate_architectures() {
    for (os, arch, target) in [
        ("macos", "x86_64", "darwin-x64"),
        ("macos", "aarch64", "darwin-arm64"),
        ("windows", "x86_64", "windows-x64"),
    ] {
        let spec = Component::for_target(os, arch).unwrap();
        assert!(spec
            .url
            .starts_with("https://zjkdongao.cn/downloads/mail-browser-"));
        assert!(spec
            .url
            .ends_with(&format!("-{target}-{}.tar.gz", &spec.digest[..16])));
    }
    assert!(Component::for_target("windows", "x86").is_err());
}

#[tokio::test]
async fn concurrent_first_use_offline_reuse_and_changed_cache() {
    let base = tempfile::tempdir().unwrap();
    let root = base.path().to_owned();
    let (data, digest) = package(b"original");
    let (url, calls) = serve(data).await;
    let spec = Component { url, digest };
    let (a, b) = tokio::join!(
        spec.ensure(root.clone(), |_| {}),
        spec.ensure(root.clone(), |_| {})
    );
    let installed = a.unwrap();
    assert_eq!(installed, b.unwrap());
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    let offline = Component {
        url: "unavailable".into(),
        ..spec.clone()
    };
    assert_eq!(
        offline
            .ensure(root.clone(), |_| panic!("offline fetch"))
            .await
            .unwrap(),
        installed
    );
    fs::write(installed.join("package/index.js"), b"changed").unwrap();
    assert!(offline.ensure(root.clone(), |_| {}).await.is_err());
    spec.ensure(root.clone(), |_| {}).await.unwrap();
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    assert_eq!(
        fs::read(installed.join("package/index.js")).unwrap(),
        b"fixture"
    );
    fs::write(installed.join("unexpected.js"), []).unwrap();
    assert!(!verified(&installed, &spec.digest));
}

#[tokio::test]
async fn new_version_never_overwrites_previous_and_failures_do_not_install() {
    let base = tempfile::tempdir().unwrap();
    let root = base.path().to_owned();
    let (data, digest) = package(b"v1");
    let (url, _) = serve(data.clone()).await;
    let old = Component { url, digest };
    let previous = old.ensure(root.clone(), |_| {}).await.unwrap();
    let (second, next_digest) = package(b"v2");
    for body in [
        data,
        second[..second.len() - 4].to_vec(),
        b"not a tar file".to_vec(),
    ] {
        let (url, _) = serve(body).await;
        let bad = Component {
            url,
            digest: next_digest.clone(),
        };
        assert_eq!(bad.ensure(root.clone(), |_| {}).await.unwrap_err(), INVALID);
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    }
    let (url, _) = serve(second).await;
    let next = Component {
        url,
        digest: next_digest,
    };
    let current = next.ensure(root.clone(), |_| {}).await.unwrap();
    assert_ne!(current, previous);
    assert!(verified(&previous, &old.digest));
    assert!(verified(&current, &next.digest));
}

#[test]
fn rejects_links_and_unexpected_paths() {
    for (path, kind) in [
        ("node", tar::EntryType::Symlink),
        ("../out", tar::EntryType::Regular),
        ("root\\file", tar::EntryType::Regular),
        ("a:b", tar::EntryType::Regular),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("fixture.tar.gz");
        let mut tar = tar::Builder::new(GzEncoder::new(
            File::create(&file).unwrap(),
            Compression::fast(),
        ));
        let mut header = tar::Header::new_gnu();
        header.as_mut_bytes()[..path.len()].copy_from_slice(path.as_bytes());
        header.set_entry_type(kind);
        header.set_size(0);
        header.set_cksum();
        tar.append(&header, io::empty()).unwrap();
        tar.into_inner().unwrap().finish().unwrap();
        assert!(unpack(&file, &dir.path().join("stage")).is_err());
        assert!(!dir.path().join("out").exists());
    }
}

#[tokio::test]
#[ignore = "requires the standalone packages built by scripts/prepare_browser.py"]
async fn actual_release_components() {
    let source = PathBuf::from(std::env::var_os("MAIL_BROWSER_PACKAGES").unwrap());
    for (os, arch) in [
        ("macos", "x86_64"),
        ("macos", "aarch64"),
        ("windows", "x86_64"),
    ] {
        let mut spec = Component::for_target(os, arch).unwrap();
        let file = source.join(spec.url.rsplit('/').next().unwrap());
        let (url, calls) = serve(fs::read(file).unwrap()).await;
        spec.url = url;
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().to_path_buf();
        let runtime = spec.ensure(base.clone(), |_| {}).await.unwrap();
        assert!(runtime.join("package/index.js").is_file());
        assert!(!runtime.join("package/lib/vite").exists());
        assert_eq!(
            spec.ensure(base, |_| panic!("redownload")).await.unwrap(),
            runtime
        );
        assert_eq!(calls.load(Ordering::Relaxed), 1);
    }
}
