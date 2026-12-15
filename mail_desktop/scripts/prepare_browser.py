"""Build architecture-specific Playwright packages. No desktop build hook uses this file."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import platform
import shutil
import sys
import tarfile
import tempfile
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[1] / 'src-tauri/browser'
VERSION = '1.55.0'
TARGETS = {
    'darwin-x64': ('macosx_10_13_x86_64', 'd7da108a95001e412effca4f7610de79da1637ccdf670b1ae3fdc08b9694c034'),
    'darwin-arm64': ('macosx_11_0_arm64', '8290cf27a5d542e2682ac274da423941f879d07b001f6575a5a3a257b1d4ba1c'),
    'windows-x64': ('win_amd64', '7eb5956473ca1951abb51537e6a0da55257bb2e25fc37c2b75af094a5c93736c'),
    'linux-x64': ('manylinux1_x86_64', 'c6d4d8f6f8c66c483b0835569c7f0caa03230820af8e500c181c93509c92d831'),
}
RELEASE_TARGETS = ('darwin-arm64', 'darwin-x64', 'windows-x64')
MAX_PACKAGE = 48 * 1024 * 1024


def read_wheel(target, wheel_dir):
    name, digest = TARGETS[target]
    filename = f'playwright-{VERSION}-py3-none-{name}.whl'
    if wheel_dir:
        data = (wheel_dir / filename).read_bytes()
    else:
        with urlopen(f'https://pypi.org/pypi/playwright/{VERSION}/json', timeout=30) as response:
            url = next(item['url'] for item in json.load(response)['urls'] if item['filename'] == filename)
        if not url.startswith('https://files.pythonhosted.org/'):
            raise ValueError('Unexpected driver host')
        with urlopen(url, timeout=120) as response:
            data = response.read(MAX_PACKAGE + 1)
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'Invalid upstream checksum: {filename}')
    return data


def included(path):
    if path.startswith('package/lib/'):
        return not path.startswith(('package/lib/vite/', 'package/lib/cli/'))
    return path in {'node', 'node.exe', 'LICENSE', 'package/LICENSE', 'package/NOTICE',
                    'package/ThirdPartyNotices.txt', 'package/browsers.json',
                    'package/index.js', 'package/package.json'}


def unpack(target, wheel_dir, root):
    prefix = 'playwright/driver/'
    with zipfile.ZipFile(io.BytesIO(read_wheel(target, wheel_dir))) as wheel:
        for item in wheel.infolist():
            if item.is_dir() or not item.filename.startswith(prefix):
                continue
            name = item.filename[len(prefix):]
            if not included(name):
                continue
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with wheel.open(item) as source, dest.open('xb') as f:
                shutil.copyfileobj(source, f)
    node = root / ('node.exe' if target == 'windows-x64' else 'node')
    node.chmod(0o755)


def files(root):
    return sorted((p.relative_to(root).as_posix(), p) for p in root.rglob('*') if p.is_file())


def fingerprint(root):
    # Same canonical stream as browser_component.rs. Independent of tar and zlib versions.
    tree = hashlib.sha256()
    for name, path in files(root):
        tree.update(name.encode() + b'\0')
        tree.update(hashlib.sha256(path.read_bytes()).digest())
    return tree.hexdigest()


def package_name(target, digest):
    return f'mail-browser-{VERSION}-{target}-{digest[:16]}.tar.gz'


def package(root, output, target, digest):
    output.mkdir(parents=True, exist_ok=True)
    dest = output / package_name(target, digest)
    with gzip.GzipFile(dest, 'wb', compresslevel=6, mtime=0) as gz, \
            tarfile.open(fileobj=gz, mode='w', format=tarfile.GNU_FORMAT) as archive:
        for name, path in files(root):
            entry = tarfile.TarInfo(name)
            entry.size = path.stat().st_size
            entry.mode = 0o755 if name in ('node', 'node.exe') else 0o644
            with path.open('rb') as f:
                archive.addfile(entry, f)
    if dest.stat().st_size > MAX_PACKAGE:
        raise ValueError(f'Component too large: {target}')
    print(dest.name, dest.stat().st_size)


def lock():
    data = json.loads((ROOT / 'components.json').read_text())
    if data['version'] != VERSION or set(data['sha256']) != set(TARGETS):
        raise ValueError('Component versions do not match')
    return data['sha256']


def prepare(target, wheel_dir=None, output=None):
    expected = lock()[target]
    driver = ROOT / 'driver'
    if not output and driver.is_dir() and fingerprint(driver) == expected:
        return
    with tempfile.TemporaryDirectory(dir=None if output else ROOT) as tmp:
        root = Path(tmp) / 'driver'
        unpack(target, wheel_dir, root)
        if fingerprint(root) != expected:
            raise ValueError(f'Browser component does not match components.json: {target}')
        if output:
            package(root, output, target, expected)
        else:
            # Scratch fixture for scripts/browser.test.cjs, never a production resource.
            if driver.exists():
                driver.rename(Path(tmp) / 'old')
            root.rename(driver)


def local_target():
    arch = {'x86_64': 'x64', 'amd64': 'x64', 'arm64': 'arm64', 'aarch64': 'arm64'}[platform.machine().lower()]
    return ('windows' if sys.platform == 'win32' else sys.platform) + '-' + arch


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--wheel-dir', type=Path)
    parser.add_argument('--output', type=Path, help='Build all three release components')
    args = parser.parse_args()
    for target in RELEASE_TARGETS if args.output else (local_target(),):
        prepare(target, args.wheel_dir, args.output)
