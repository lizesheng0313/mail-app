import unittest
from unittest.mock import patch

import desktop_release as release


class DesktopReleaseTest(unittest.TestCase):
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
