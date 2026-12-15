"""Check the packaged desktop resources and report the installer size."""
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


def check(paths):
    files = [name.replace('\\', '/').lower() for name in paths]
    worker = [f for f in files if ('/' + f).endswith('/browser/worker.cjs')]
    runtime = [f for f in files if '/browser/driver/' in '/' + f or f.split('/')[-1] in ('node', 'node.exe')]
    if len(worker) != 1 or runtime:
        raise ValueError('Desktop bundle must contain worker.cjs and no browser runtime')


def check_mac_app(app):
    contents = app / 'Contents'
    subprocess.run(['lipo', contents / 'MacOS/mail-desktop', '-verify_arch', 'x86_64', 'arm64'], check=True)
    original = Path(__file__).resolve().parents[1] / 'src-tauri/icons/icon.icns'
    packaged = contents / 'Resources/icon.icns'
    with TemporaryDirectory() as tmp:
        def slots(icon, name):
            folder = Path(tmp) / name
            subprocess.run(['iconutil', '-c', 'iconset', '-o', folder, icon], check=True)
            return {p.name for p in folder.glob('*.png')}

        actual = slots(packaged, 'packaged.iconset')
        if not actual or actual != slots(original, 'original.iconset'):
            raise ValueError('Missing macOS icon sizes')
    if packaged.stat().st_size > original.stat().st_size:
        raise ValueError('Packaged macOS icon is larger than the source')


def verify(bundle):
    if (bundle / 'macos').is_dir():
        app, = (bundle / 'macos').glob('*.app')
        check(str(p.relative_to(app)) for p in app.rglob('*') if p.is_file())
        check_mac_app(app)
        installer, = (bundle / 'dmg').glob('*.dmg')
    else:
        installer, = (bundle / 'nsis').glob('*_x64-setup.exe')
        tool = shutil.which('7z') or r'C:\Program Files\7-Zip\7z.exe'
        listing = subprocess.check_output([tool, 'l', '-slt', '-sccUTF-8', str(installer)], encoding='utf-8')
        check(row[7:] for row in listing.splitlines() if row.startswith('Path = '))
    print(f'{installer.name}: {installer.stat().st_size:,} bytes')


if __name__ == '__main__':
    verify(Path(sys.argv[1]))
