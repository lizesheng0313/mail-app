"""Jenkins publishes the pinned runtime files before publishing the client."""
import hashlib
import inspect
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import tarfile
from urllib.request import Request, urlopen

from prepare_browser import MAX_PACKAGE, RELEASE_TARGETS, lock, package_name

ROOT = Path('release_artifacts')
SSH_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new']


def verify(path, expected):
    if not 0 < path.stat().st_size <= MAX_PACKAGE:
        raise ValueError('Invalid browser component size')
    entries = {}
    total = 0
    with tarfile.open(path, 'r:gz') as archive:
        for entry in archive:
            total += entry.size
            if (not entry.isfile() or entry.name in entries or len(entries) >= 512
                    or total > 160 * 1024 * 1024):
                raise ValueError('Invalid browser component entry')
            with archive.extractfile(entry) as data:
                entries[entry.name] = hashlib.sha256(data.read()).digest()
    tree = hashlib.sha256()
    for name, digest in sorted(entries.items()):
        tree.update(name.encode() + b'\0' + digest)
    if tree.hexdigest() != expected:
        raise ValueError(f'Browser component fingerprint mismatch: {path.name}')


def public_head(name, size):
    url = 'https://zjkdongao.cn/downloads/' + name
    with urlopen(Request(url, method='HEAD'), timeout=30) as response:
        if (response.status != 200 or response.url != url
                or int(response.headers.get('Content-Length', 0)) != size):
            raise ValueError(f'Public download unavailable: {name}')


def reuse_existing(asset, expected):
    """Reuse only identical, fully validated server artifacts. No server writes."""
    server = os.environ['SERVER_USER'] + '@' + os.environ['SERVER_HOST']
    remote = os.environ['DOWNLOAD_PATH'] + '/' + asset['name']
    digest = asset.get('digest')
    if not isinstance(digest, str) or not re.fullmatch(r'sha256:[a-f0-9]{64}', digest):
        return False
    source = ('import hashlib,tarfile,sys\nfrom pathlib import Path\n'
              + f'MAX_PACKAGE={MAX_PACKAGE!r}\n' + inspect.getsource(verify)
              + "\np=Path(sys.argv[1])\n"
              + "assert p.is_file() and not p.is_symlink() and p.stat().st_size==int(sys.argv[4])\n"
              + "verify(p,sys.argv[2])\n"
              + "h=hashlib.sha256()\nwith p.open('rb') as f:\n"
              + " while data:=f.read(1048576): h.update(data)\n"
              + "assert h.hexdigest()==sys.argv[3]\nprint('verified')\n")
    command = shlex.join(['python3', '-', remote, expected, digest[7:], str(asset['size'])])
    try:
        result = subprocess.run(['ssh', *SSH_OPTIONS, server, command], input=source,
                                text=True, capture_output=True, timeout=90, check=False)
        if result.returncode != 0 or result.stdout.strip() != 'verified':
            return False
        public_head(asset['name'], asset['size'])
    except (OSError, ValueError, TimeoutError, subprocess.TimeoutExpired):
        return False
    print('Reused verified component', asset['name'], flush=True)
    return True


def download(release, version, repo, reuse=None):
    if release['tag_name'] != 'v' + version or release.get('draft') or release.get('prerelease'):
        raise ValueError('Unexpected release')
    assets = {a['name']: a for a in release['assets']}
    if version == '4.6.3' and not any(k.startswith('mail-browser-') for k in assets):
        return []  # Last release with bundled drivers.
    expected = lock()
    result = []
    for target in RELEASE_TARGETS:
        name = package_name(target, expected[target])
        asset = assets[name]
        url = f'https://github.com/{repo}/releases/download/v{version}/{name}'
        if asset['browser_download_url'] != url or not 0 < asset['size'] <= MAX_PACKAGE:
            raise ValueError(f'Invalid release asset: {name}')
        if reuse and reuse(asset, expected[target]):
            continue
        path = ROOT / name
        with urlopen(url, timeout=120) as response:
            data = response.read(MAX_PACKAGE + 1)
        sha = hashlib.sha256(data).hexdigest()
        if len(data) != asset['size'] or asset['digest'] != 'sha256:' + sha:
            raise ValueError(f'Incomplete release asset: {name}')
        path.write_bytes(data)
        verify(path, expected[target])
        result.append((path, sha))
    return result


def publish(path, sha):
    server = os.environ['SERVER_USER'] + '@' + os.environ['SERVER_HOST']
    remote = os.environ['DOWNLOAD_PATH'] + '/' + path.name
    temp = remote + '.part-' + str(int(os.environ['BUILD_NUMBER']))
    existing = subprocess.check_output(['ssh', *SSH_OPTIONS, server,
                                        f'if test -f {remote}; then sha256sum {remote}; fi'], text=True)
    if existing.split()[:1] != [sha]:
        subprocess.run(['scp', *SSH_OPTIONS, str(path), server + ':' + temp], check=True)
        subprocess.run(['ssh', *SSH_OPTIONS, server,
                        f'echo "{sha}  {temp}" | sha256sum -c - && chmod 644 {temp} && mv -f {temp} {remote}'],
                       check=True)
    public_head(path.name, path.stat().st_size)
    print('Verified', path.name, flush=True)


if __name__ == '__main__':
    release = json.loads((ROOT / 'release.json').read_text(encoding='utf-8'))
    for path, sha in download(release, os.environ['VERSION'], os.environ['REPO'], reuse=reuse_existing):
        publish(path, sha)
