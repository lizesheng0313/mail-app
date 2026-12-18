import unittest
import hashlib
from http.client import RemoteDisconnected
import io
import os
from pathlib import Path
import tempfile
from urllib.error import HTTPError
from unittest.mock import patch

import desktop_release as release


class DesktopReleaseTest(unittest.TestCase):
    def asset(self, data=b'package-fixture'):
        return dict(name='package.dmg', size=len(data), digest='sha256:'+hashlib.sha256(data).hexdigest(),
                    url=release.API+'releases/assets/123')

    @patch.object(release, 'urlopen')
    def test_asset_reuses_only_a_cache_matching_the_release_digest(self, urlopen):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder); cache=root/'cache';cache.mkdir()
            output=root/'package.dmg'; asset=self.asset()
            cached=cache/asset['digest'][7:];cached.write_bytes(b'package-fixture')
            with patch.object(release, 'ASSET_CACHE', cache):
                release.download_asset(asset, output)
            self.assertEqual(output.read_bytes(), b'package-fixture')
        urlopen.assert_not_called()

    @patch.object(release, 'urlopen')
    def test_invalid_cached_asset_falls_back_to_the_official_download(self, urlopen):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder); cache=root/'cache';cache.mkdir()
            output=root/'package.dmg'; asset=self.asset()
            (cache/asset['digest'][7:]).write_bytes(b'changed-fixture')
            urlopen.return_value=io.BytesIO(b'package-fixture')
            with patch.object(release, 'ASSET_CACHE', cache):
                release.download_asset(asset, output)
            self.assertEqual(output.read_bytes(), b'package-fixture')
        urlopen.assert_called_once()

    @patch.object(release.time, 'sleep')
    @patch.object(release, 'urlopen')
    def test_asset_retries_connection_loss_and_uses_official_binary_api(self, urlopen, sleep):
        urlopen.side_effect = [RemoteDisconnected('connection lost'), io.BytesIO(b'package-fixture')]
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'package.dmg'
            release.download_asset(self.asset(), path)
            self.assertEqual(path.read_bytes(), b'package-fixture')
            self.assertFalse(path.with_name(path.name+'.part').exists())
        request=urlopen.call_args.args[0]
        self.assertEqual(request.full_url, self.asset()['url'])
        self.assertEqual(request.get_header('Accept'), 'application/octet-stream')
        self.assertEqual(urlopen.call_args.kwargs['timeout'], 30)
        sleep.assert_called_once_with(1)

    @patch.object(release.time, 'sleep')
    @patch.object(release, 'urlopen', side_effect=RemoteDisconnected('connection lost'))
    def test_asset_stops_after_three_connection_failures(self, urlopen, sleep):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'package.dmg'
            with self.assertRaises(RemoteDisconnected):
                release.download_asset(self.asset(), path)
            self.assertEqual(list(Path(folder).iterdir()), [])
        self.assertEqual(urlopen.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    @patch.object(release.time, 'sleep')
    @patch.object(release, 'urlopen')
    def test_invalid_asset_does_not_replace_an_existing_verified_file(self, urlopen, sleep):
        for data in (b'short', b'changed-fixture', b'package-fixture-with-extra-bytes'):
            with self.subTest(data=data), tempfile.TemporaryDirectory() as folder:
                path=Path(folder)/'package.dmg'
                path.write_bytes(b'existing-verified-package')
                urlopen.return_value=io.BytesIO(data)
                with self.assertRaises(ValueError):
                    release.download_asset(self.asset(), path)
                self.assertEqual(path.read_bytes(), b'existing-verified-package')
                self.assertFalse(path.with_name(path.name+'.part').exists())
        sleep.assert_not_called()

    @patch.object(release.time, 'sleep')
    @patch.object(release, 'urlopen')
    def test_asset_retries_temporary_http_error_but_stops_on_permission_errors(self, urlopen, sleep):
        for code in (403, 502):
            with self.subTest(code=code), tempfile.TemporaryDirectory() as folder:
                urlopen.reset_mock(); sleep.reset_mock()
                urlopen.side_effect=[HTTPError(self.asset()['url'], code, 'failed', {}, None), io.BytesIO(b'package-fixture')]
                if code==403:
                    with self.assertRaises(HTTPError):
                        release.download_asset(self.asset(), Path(folder)/'package.dmg')
                    self.assertEqual(urlopen.call_count, 1)
                    sleep.assert_not_called()
                else:
                    release.download_asset(self.asset(), Path(folder)/'package.dmg')
                    self.assertEqual(urlopen.call_count, 2)

    @patch.object(release, 'urlopen')
    def test_asset_requires_the_expected_repository_and_sha256(self, urlopen):
        for values in ({'url':'https://example.test/file'}, {'digest':''}, {'size':0}, {'name':'other.dmg'}):
            with self.subTest(values=values), tempfile.TemporaryDirectory() as folder:
                with self.assertRaises(ValueError):
                    release.download_asset(dict(self.asset(), **values), Path(folder)/'package.dmg')
        urlopen.assert_not_called()

    @patch.object(release.time, 'sleep')
    @patch.object(release.time, 'time', return_value=100)
    @patch.object(release, 'urlopen')
    def test_rate_limit_waits_for_the_github_reset(self, urlopen, now, sleep):
        response = unittest.mock.MagicMock()
        response.__enter__.return_value = io.BytesIO(b'{"tag_name":"v4.6.4"}')
        urlopen.side_effect = [HTTPError(release.API, 403, 'rate limited',
                             {'X-RateLimit-Remaining':'0', 'X-RateLimit-Reset':'180'}, None), response]
        self.assertEqual(release.github('releases/latest'), {'tag_name': 'v4.6.4'})
        sleep.assert_called_once_with(81)

    @patch.object(release.time, 'sleep')
    @patch.object(release, 'urlopen', side_effect=HTTPError(release.API, 403, 'denied', {}, None))
    def test_permission_errors_are_not_retried(self, urlopen, sleep):
        with self.assertRaises(HTTPError):
            release.github('releases/latest')
        sleep.assert_not_called()

    @patch.dict(os.environ, {'GITHUB_TOKEN': 'test-credential'})
    @patch.object(release, 'urlopen')
    def test_github_queries_use_the_ci_credential(self, urlopen):
        urlopen.return_value.__enter__.return_value = io.BytesIO(b'{"tag_name":"v4.6.4"}')
        self.assertEqual(release.github('releases/latest'), {'tag_name': 'v4.6.4'})
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, release.API + 'releases/latest')
        self.assertEqual(request.get_header('Authorization'), 'Bearer test-credential')

    def test_version(self):
        self.assertEqual(release.choose('4.6.2', '', False), '4.6.3')
        self.assertEqual(release.choose('4.6.2', '4.7.0', False), '4.7.0')
        self.assertEqual(release.choose('4.6.2', '4.6.2', True), '4.6.2')
        for version, retry in [('4.6.1', True), ('', True), ('4.6.2', False), ('4.7/1', False)]:
            with self.assertRaises(ValueError):
                release.choose('4.6.2', version, retry)

    def test_match_build_and_revision(self):
        tag = release.tag_for('4.6.3', '113')
        run = dict(head_sha='abc', event='push', display_title='Desktop ' + tag)
        others = [dict(run, head_sha='def'), dict(run, event='workflow_dispatch'),
                  dict(run, display_title='Desktop desktop-ci/4.6.3/112')]
        self.assertIsNone(release.matching_run(others, tag, 'abc'))
        self.assertEqual(release.matching_run(others + [run], tag, 'abc'), run)

    @patch.object(release.time, 'sleep')
    @patch.object(release, 'github')
    def test_wait_tracks_one_run_and_propagates_failure(self, github, sleep):
        first = dict(id=9, head_sha='abc', event='push', display_title='Desktop tag', status='queued')
        for result in ['success', 'failure', 'cancelled']:
            github.side_effect = [{'workflow_runs': [first]}, dict(status='completed', conclusion=result)]
            if result == 'success':
                release.wait('tag', 'abc')
            else:
                with self.assertRaises(RuntimeError):
                    release.wait('tag', 'abc')
            github.assert_called_with('actions/runs/9')
