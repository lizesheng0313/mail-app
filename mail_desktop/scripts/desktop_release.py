"""Coordinate a single immutable Jenkins build with the desktop workflow."""
import json
import hashlib
from http.client import HTTPException
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

REPO = 'lizesheng0313/mail-app'
API = 'https://api.github.com/repos/' + REPO + '/'
ASSET_CACHE = Path.home() / '.cache/mail-release-assets'


def verified_asset(asset, path):
    try:
        if not path.is_file() or path.is_symlink() or path.stat().st_size != asset['size']:
            return False
        digest = hashlib.sha256()
        with path.open('rb') as source:
            while data := source.read(1024 * 1024):
                digest.update(data)
        return 'sha256:' + digest.hexdigest() == asset['digest']
    except OSError:
        return False


def download_asset(asset, path):
    """Download a complete, verified asset through GitHub's official asset API."""
    path = Path(path)
    url = asset['url']
    if (not re.fullmatch(re.escape(API) + r'releases/assets/[1-9][0-9]*', url)
            or path.name != asset['name'] or not 0 < asset['size']
            or not re.fullmatch(r'sha256:[a-f0-9]{64}', asset.get('digest', ''))):
        raise ValueError('Invalid release asset')
    temporary = path.with_name(path.name + '.part')
    cached = ASSET_CACHE / asset['digest'][7:]
    if verified_asset(asset, cached):
        try:
            shutil.copyfile(cached, temporary)
            if not verified_asset(asset, temporary):
                raise ValueError('Cached release asset changed while copying')
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
        print('Reused verified release asset', path.name, flush=True)
        return
    headers = {'User-Agent': 'mail-desktop-jenkins', 'Accept': 'application/octet-stream'}
    for attempt in range(3):
        try:
            size = 0
            digest = hashlib.sha256()
            with urlopen(Request(url, headers=headers), timeout=30) as response, temporary.open('wb') as output:
                while data := response.read(64 * 1024):
                    size += len(data)
                    if size > asset['size']:
                        raise ValueError('Release asset exceeds expected size')
                    output.write(data)
                    digest.update(data)
            if size != asset['size'] or 'sha256:' + digest.hexdigest() != asset['digest']:
                raise ValueError('Release asset size or SHA-256 mismatch')
            temporary.replace(path)
            return
        except HTTPError as error:
            if error.code not in (408, 429) and error.code < 500:
                raise
            if attempt == 2:
                raise
        except (OSError, HTTPException):
            if attempt == 2:
                raise
        finally:
            temporary.unlink(missing_ok=True)
        print(f'Retrying release asset {path.name} ({attempt + 2}/3)', flush=True)
        time.sleep(2 ** attempt)


def github(path):
    headers = {'User-Agent': 'mail-desktop-jenkins'}
    token = os.getenv('GITHUB_TOKEN')
    if token:
        headers['Authorization'] = 'Bearer ' + token
    request = Request(API + path, headers=headers)
    deadline = time.monotonic() + 50 * 60
    while True:
        try:
            with urlopen(request, timeout=30) as response:
                return json.load(response)
        except HTTPError as error:
            fields = error.headers or {}
            if error.code != 429 and not (error.code == 403 and fields.get('X-RateLimit-Remaining') == '0'):
                raise
            delay = max(1, int(fields.get('Retry-After', '65')),
                        int(fields.get('X-RateLimit-Reset', '0')) - int(time.time()) + 1)
            if time.monotonic() + delay >= deadline:
                raise TimeoutError('GitHub API 限流恢复时间超过等待上限') from error
            print(f'GitHub API rate limited; retry in {delay} seconds', file=sys.stderr, flush=True)
            time.sleep(delay)


def parse(value):
    if not re.fullmatch(r'(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){2}', value):
        raise ValueError('版本号无效')
    return tuple(map(int, value.split('.')))


def choose(latest, requested, deploy_only):
    current = parse(latest)
    if deploy_only:
        if requested != latest:
            raise ValueError('重新部署必须指定当前已发布版本')
        return latest
    major, minor, patch = current
    version = requested or f'{major}.{minor}.{patch + 1}'
    if parse(version) <= current:
        raise ValueError('构建版本必须大于最新版本')
    return version


def tag_for(version, number):
    parse(version)
    if not re.fullmatch('[1-9][0-9]*', number):
        raise ValueError('构建编号无效')
    return f'desktop-ci/{version}/{number}'


def matching_run(runs, tag, revision):
    matches = [r for r in runs if r['event'] == 'push' and r['head_sha'] == revision
               and r['display_title'].strip() == 'Desktop ' + tag]
    if len(matches) > 1:
        raise RuntimeError('匹配到多次构建')
    return matches[0] if matches else None


def wait(tag, revision):
    query = 'actions/workflows/build.yml/runs?event=push&head_sha=' + revision
    deadline = time.monotonic() + 50 * 60
    run_id = None
    while time.monotonic() < deadline:
        try:
            if run_id:
                run = github(f'actions/runs/{run_id}')
            else:
                run = matching_run(github(query)['workflow_runs'], tag, revision)
            if run:
                if not run_id:
                    run_id = int(run['id'])
                    print(f'GitHub Actions https://github.com/{REPO}/actions/runs/{run_id}', flush=True)
                if run['status'] == 'completed':
                    if run['conclusion'] != 'success':
                        raise RuntimeError('GitHub Actions ' + str(run['conclusion']))
                    return
        except HTTPError as error:
            if error.code < 500:
                raise
        except (URLError, TimeoutError):
            pass
        time.sleep(65 if run_id else 25)
    raise TimeoutError('等待桌面端构建超时')


def main(action):
    if action == 'version':
        latest = github('releases/latest')['tag_name'].lstrip('v')
        print(choose(latest, os.getenv('DESKTOP_VERSION', '').strip().lstrip('v'),
                     os.getenv('DEPLOY_ONLY', 'false').lower() == 'true'))
        return
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    version = os.environ['VERSION']
    tag = tag_for(version, os.environ['BUILD_NUMBER'])
    if action == 'trigger':
        print(f'Desktop CI {tag} {revision}', flush=True)
        subprocess.run(['git', 'push', 'origin', f'{revision}:refs/tags/{tag}'], check=True)
    elif action == 'wait':
        wait(tag, revision)
        if github('releases/latest')['tag_name'] != 'v' + version:
            raise RuntimeError('Release 版本不匹配')
    else:
        raise ValueError('无效命令')


if __name__ == '__main__':
    main(sys.argv[1])
