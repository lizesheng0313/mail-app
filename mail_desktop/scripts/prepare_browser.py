"""Bundle the same Playwright driver as the mail service, without a Python runtime."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.request import urlopen
import zipfile

VERSION = '1.55.0'
TARGETS = {
    'darwin': ('macosx_10_13_x86_64', 'd7da108a95001e412effca4f7610de79da1637ccdf670b1ae3fdc08b9694c034'),
    'darwin-arm': ('macosx_11_0_arm64', '8290cf27a5d542e2682ac274da423941f879d07b001f6575a5a3a257b1d4ba1c'),
    'win32': ('win_amd64', '7eb5956473ca1951abb51537e6a0da55257bb2e25fc37c2b75af094a5c93736c'),
    'linux': ('manylinux1_x86_64', 'c6d4d8f6f8c66c483b0835569c7f0caa03230820af8e500c181c93509c92d831'),
}


def fetch(tmp, platform):
    target, digest = TARGETS[platform]
    filename = f'playwright-{VERSION}-py3-none-{target}.whl'
    with urlopen(f'https://pypi.org/pypi/playwright/{VERSION}/json', timeout=30) as response:
        url = next(item['url'] for item in json.load(response)['urls'] if item['filename'] == filename)
    if not url.startswith('https://files.pythonhosted.org/'):
        raise RuntimeError('Unexpected driver host')
    wheel = tmp / filename
    with urlopen(url, timeout=90) as response, wheel.open('wb') as output:
        shutil.copyfileobj(response, output)
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != digest:
        raise RuntimeError('Invalid Playwright driver checksum')
    with zipfile.ZipFile(wheel) as archive:
        for item in archive.namelist():
            if item.startswith('playwright/driver/'):
                archive.extract(item, tmp / platform)
    return tmp / platform / 'playwright/driver'


def prepare():
    digest = TARGETS[sys.platform][1]
    if sys.platform == 'darwin':
        digest += TARGETS['darwin-arm'][1]
    root = Path(__file__).resolve().parents[1] / 'src-tauri' / 'browser'
    driver = root / 'driver'
    binary = 'node.exe' if sys.platform == 'win32' else 'node'
    if ((driver / binary).is_file() and (driver / 'package/index.js').is_file()
            and (driver / 'version').is_file() and (driver / 'version').read_text() == digest):
        return
    with tempfile.TemporaryDirectory(dir=root.parent) as tmp:
        new = fetch(Path(tmp), sys.platform)
        if sys.platform == 'darwin':
            arm = fetch(Path(tmp), 'darwin-arm')
            subprocess.run(['lipo', '-create', new / binary, arm / binary, '-output', new / 'universal'], check=True)
            (new / 'universal').replace(new / binary)
        (new / binary).chmod(0o755)
        (new / 'version').write_text(digest)
        if driver.exists():
            shutil.rmtree(driver)
        new.rename(driver)


if __name__ == '__main__':
    prepare()
