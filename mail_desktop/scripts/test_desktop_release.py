import unittest
import io
import os
from urllib.error import HTTPError
from unittest.mock import patch

import desktop_release as release


class DesktopReleaseTest(unittest.TestCase):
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
