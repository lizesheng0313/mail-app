import hashlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import check_desktop_bundle as bundle
import deploy_browser as deploy
import prepare_browser as pack


class BrowserComponentTest(unittest.TestCase):
    def test_only_worker_in_main_bundle(self):
        config = json.loads((pack.ROOT.parent / 'tauri.conf.json').read_text())
        self.assertEqual(config['bundle']['resources'], {'browser/worker.cjs': 'browser/worker.cjs'})
        self.assertNotIn('prepare_browser', config['build']['beforeBuildCommand'])
        for prefix in ('Example.app/Contents/Resources/', ''):
            worker = prefix + 'browser/worker.cjs'
            bundle.check([worker, prefix + 'icon.icns'])
            for extra in ['browser/driver/package/index.js', 'node', 'node.exe', 'browser\\driver\\node.exe']:
                with self.assertRaises(ValueError):
                    bundle.check([worker, prefix + extra])
        with self.assertRaises(ValueError):
            bundle.check([])

    def test_runtime_keeps_licenses_and_omits_dev_tools(self):
        for name in ['LICENSE', 'node', 'node.exe', 'package/LICENSE', 'package/NOTICE',
                     'package/ThirdPartyNotices.txt', 'package/index.js', 'package/browsers.json',
                     'package/lib/inprocess.js']:
            self.assertTrue(pack.included(name))
        for name in ['README.md', 'package/bin/install.sh', 'package/types/types.d.ts',
                     'package/api.json', 'package/protocol.yml', 'package/lib/cli/driver.js',
                     'package/lib/vite/traceViewer/foo', 'package/lib/vite/recorder/foo']:
            self.assertFalse(pack.included(name))

    def test_wrong_upstream_hash_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            tag, _ = pack.TARGETS['windows-x64']
            (Path(tmp) / f'playwright-{pack.VERSION}-py3-none-{tag}.whl').write_bytes(b'bad')
            with self.assertRaisesRegex(ValueError, 'checksum'):
                pack.read_wheel('windows-x64', Path(tmp))

    @patch.dict(os.environ, SERVER_USER='ci', SERVER_HOST='server', DOWNLOAD_PATH='/downloads', BUILD_NUMBER='3')
    @patch.object(deploy, 'urlopen')
    @patch.object(deploy.subprocess, 'run')
    @patch.object(deploy.subprocess, 'check_output')
    def test_publish_reuses_existing_archive_and_checks_public_size(self, existing, run, get):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'mail-browser-example.tar.gz'
            path.write_bytes(b'package')
            sha = hashlib.sha256(path.read_bytes()).hexdigest()
            existing.return_value = sha + '  /downloads/' + path.name
            response = get.return_value.__enter__.return_value
            response.status = 200
            response.url = 'https://zjkdongao.cn/downloads/' + path.name
            response.headers = {'Content-Length': '7'}
            deploy.publish(path, sha)
            run.assert_not_called()
            existing.return_value = ''
            deploy.publish(path, sha)
            self.assertEqual([c.args[0][0] for c in run.call_args_list], ['scp', 'ssh'])
            self.assertIn('.part-3', run.call_args_list[0].args[0][-1])
            response.headers = {'Content-Length': '3'}
            with self.assertRaisesRegex(ValueError, 'unavailable'):
                deploy.publish(path, sha)

    def test_release_validates_each_target_before_upload(self):
        version = '9.8.7'
        with tempfile.TemporaryDirectory() as d:
            root = Path(d) / 'driver'
            root.mkdir()
            (root / 'node').write_bytes(b'fixture')
            (root / 'package').mkdir()
            (root / 'package/index.js').write_bytes(b'javascript')
            digest = pack.fingerprint(root)
            spec = {target: digest for target in pack.RELEASE_TARGETS}
            bodies = {}
            assets = []
            for target in pack.RELEASE_TARGETS:
                name = pack.package_name(target, digest)
                pack.package(root, Path(d), target, digest)
                content = (Path(d) / name).read_bytes()
                url = f'https://github.com/example/mail/releases/download/v{version}/{name}'
                bodies[url] = content
                assets.append(dict(name=name, browser_download_url=url, size=len(content),
                                   digest='sha256:' + hashlib.sha256(content).hexdigest()))
                with self.assertRaisesRegex(ValueError, 'fingerprint'):
                    deploy.verify(Path(d) / name, '0' * 64)
            release = dict(tag_name='v' + version, assets=assets)
            with patch.object(deploy, 'ROOT', Path(d)), patch.object(deploy, 'lock', return_value=spec), \
                    patch.object(deploy, 'urlopen', side_effect=lambda url, timeout: io.BytesIO(bodies[url])):
                self.assertEqual(len(deploy.download(release, version, 'example/mail')), 3)
                assets[-1]['size'] += 1
                with self.assertRaisesRegex(ValueError, 'Incomplete'):
                    deploy.download(release, version, 'example/mail')
                assets.pop()
                with self.assertRaises(KeyError):
                    deploy.download(release, version, 'example/mail')
