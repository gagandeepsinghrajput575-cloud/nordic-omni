"""Unit tests for the pure fast-compositor core. No ffmpeg is required."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fast_composite as fc


def manifest_data():
    points = [
        {'id': 1, 'start': 0, 'end': 306,
         'inputs': ['caller', 'site', 'optionalProfile', 'firstBodyFrame'],
         'mode': 'pilot: source camera and website'},
        {'id': 2, 'start': 306, 'end': 525, 'inputs': ['name'],
         'mode': 'pilot through frame 514, then existing transition'},
        {'id': 3, 'start': 515, 'end': 1010, 'inputs': ['p0', 'p1', 'p2'],
         'mode': 'existing renderer'},
        {'id': 4, 'start': 1161, 'end': 1449, 'inputs': ['inbox'],
         'mode': 'pilot: two passes'},
    ]
    first, count = 1600, 27 - len(points)
    edges = [first + round(index * (9177 - first) / count) for index in range(count + 1)]
    for offset in range(count):
        points.append({'id': 5 + offset, 'start': edges[offset], 'end': edges[offset + 1],
                       'inputs': ['capture'], 'mode': 'existing renderer'})
    return {'fps': 30, 'size': [1920, 1080], 'frames': 9177, 'points': points}


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self.addCleanup(self._temp.cleanup)
        self.tmp = Path(self._temp.name)

    def load(self, data=None):
        path = self.tmp / 'manifest.json'
        path.write_text(json.dumps(manifest_data() if data is None else data), encoding='utf-8')
        return fc.load_manifest(path)

    def test_loads_valid_manifest(self):
        manifest = self.load()
        self.assertEqual((manifest.fps, manifest.size, manifest.frames), (30, (1920, 1080), 9177))
        self.assertEqual(len(manifest.points), 27)
        self.assertEqual(manifest.points[0].id, 1)
        self.assertEqual(manifest.points[0].inputs,
                         ('caller', 'site', 'optionalProfile', 'firstBodyFrame'))

    def test_rejects_bad_fps(self):
        data = manifest_data()
        data['fps'] = 24
        with self.assertRaises(ValueError) as caught:
            self.load(data)
        self.assertIn('fps must be 30', str(caught.exception))

    def test_rejects_wrong_point_count(self):
        data = manifest_data()
        data['points'].pop()
        with self.assertRaises(ValueError) as caught:
            self.load(data)
        self.assertIn('27 entries', str(caught.exception))

    def test_rejects_overlap_into_opening(self):
        data = manifest_data()
        data['points'][1]['start'] = 300
        with self.assertRaises(ValueError) as caught:
            self.load(data)
        self.assertIn('inside the opening', str(caught.exception))

    def test_rejects_out_of_range(self):
        data = manifest_data()
        data['points'][-1]['end'] = 9200
        with self.assertRaises(ValueError) as caught:
            self.load(data)
        self.assertIn('0 <= start < end <= 9177', str(caught.exception))

    def test_lists_every_problem(self):
        data = manifest_data()
        data['fps'] = 24
        data['points'].pop()
        data['points'][-1]['end'] = 9200
        with self.assertRaises(ValueError) as caught:
            self.load(data)
        message = str(caught.exception)
        self.assertIn('fps must be 30', message)
        self.assertIn('27 entries', message)
        self.assertIn('0 <= start < end <= 9177', message)


class PlanTests(unittest.TestCase):
    def setUp(self):
        data = manifest_data()
        points = tuple(fc.Point(p['id'], p['start'], p['end'], tuple(p['inputs']), p['mode'])
                       for p in data['points'])
        self.manifest = fc.Manifest(30, (1920, 1080), 9177, points)
        self.plan = fc.plan_segments(self.manifest)

    def test_plan_covers_film_exactly_once(self):
        self.assertEqual(self.plan[0].start, 0)
        self.assertEqual(self.plan[-1].end, 9177)
        self.assertEqual(sum(segment.frames for segment in self.plan), 9177)
        for previous, segment in zip(self.plan, self.plan[1:]):
            self.assertEqual(previous.end, segment.start)

    def test_expected_segments(self):
        expected = [
            ('master', None, 0, 306),
            ('scene', 'phone', 306, 515),
            ('master', None, 515, 1161),
            ('scene', 'dashboard', 1161, 1449),
            ('master', None, 1449, 9177),
        ]
        self.assertEqual([(s.kind, s.scene, s.start, s.end) for s in self.plan], expected)

    def test_adjacent_master_segments_are_merged(self):
        for previous, segment in zip(self.plan, self.plan[1:]):
            self.assertFalse(previous.kind == segment.kind == 'master')

    def test_unsupported_points_stay_master(self):
        self.assertEqual(self.plan.unsupported, [1, 3] + list(range(5, 28)))
        covered = {segment.scene for segment in self.plan if segment.kind == 'scene'}
        self.assertEqual(covered, {'phone', 'dashboard'})
        self.assertTrue(any(s.kind == 'master' and s.start == 1449 and s.end == 9177
                            for s in self.plan))


class SceneTests(unittest.TestCase):
    def test_registry_dispatch(self):
        for scene in ('phone', 'dashboard', 'screenshot'):
            self.assertTrue(callable(fc.scene_handler(scene)))

    def test_registry_rejects_unknown_scene(self):
        with self.assertRaises(ValueError) as caught:
            fc.scene_handler('hologram')
        self.assertIn('hologram', str(caught.exception))
        self.assertIn('dashboard', str(caught.exception))

    def test_phone_and_dashboard_delegate_to_pilot(self):
        class FakePilot:
            def phone(self, frame, index, name):
                return ('phone', frame, index, name)

            def dashboard(self, black, white, index, image, dy):
                return ('dashboard', black, white, index, image, dy)

        with mock.patch.object(fc, '_PILOT', FakePilot()):
            self.assertEqual(fc.scene_handler('phone')('f', 3, 'Acme'),
                             ('phone', 'f', 3, 'Acme'))
            self.assertEqual(fc.scene_handler('dashboard')('b', 'w', 2, 'img', 4),
                             ('dashboard', 'b', 'w', 2, 'img', 4))


class ValidateOutputTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self.addCleanup(self._temp.cleanup)
        self.tmp = Path(self._temp.name)
        data = manifest_data()
        points = tuple(fc.Point(p['id'], p['start'], p['end'], tuple(p['inputs']), p['mode'])
                       for p in data['points'])
        self.manifest = fc.Manifest(30, (1920, 1080), 9177, points)
        inputs = {}
        for name in ('master', 'name', 'inbox'):
            path = self.tmp / (name + '.bin')
            path.write_bytes(b'x')
            inputs[name] = path
        plan = fc.plan_segments(self.manifest)
        self.report = {
            'total_frames': 9177,
            'segments': [{'scene': s.scene, 'start': s.start, 'end': s.end, 'frames': s.frames}
                         for s in plan if s.kind == 'scene'],
            'inputs': inputs,
        }

    def test_clean_report_has_no_problems(self):
        self.assertEqual(fc.validate_output(self.report, self.manifest), [])

    def test_reports_missing_input(self):
        del self.report['inputs']['name']
        problems = fc.validate_output(self.report, self.manifest)
        self.assertIn('missing input: name', problems)

    def test_reports_wrong_scene_frame_count(self):
        self.report['segments'][0]['frames'] = 200
        problems = fc.validate_output(self.report, self.manifest)
        self.assertTrue(any('has 200 frames, expected 209' in problem for problem in problems), problems)

    def test_reports_wrong_total(self):
        self.report['total_frames'] = 9000
        problems = fc.validate_output(self.report, self.manifest)
        self.assertIn('total frames 9000 != manifest frames 9177', problems)

    def test_reports_old_company_name(self):
        self.report['texts'] = ['Welcome to Old Co ApS', 'New Co']
        problems = fc.validate_output(self.report, self.manifest,
                                      prospect={'oldNames': ['Old Co ApS']})
        self.assertEqual(len(problems), 1)
        self.assertIn('Old Co ApS', problems[0])
        self.assertIn('Welcome to Old Co ApS', problems[0])


class AssembleTests(unittest.TestCase):
    def test_calls_encoder_for_every_segment(self):
        plan = fc.Plan([fc.Segment('master', 0, 10), fc.Segment('scene', 10, 20, 'phone'),
                        fc.Segment('master', 20, 30)], frames=30)
        calls = []
        outputs = fc.assemble_plan(plan, {
            'master': lambda segment: calls.append(('master', segment.start, segment.end)),
            'scene': lambda segment: calls.append((segment.scene, segment.start, segment.end)),
        })
        self.assertEqual(calls, [('master', 0, 10), ('phone', 10, 20), ('master', 20, 30)])
        self.assertEqual(len(outputs), 3)

    def test_rejects_non_contiguous_plan(self):
        with self.assertRaises(ValueError) as caught:
            fc.assemble_plan([fc.Segment('master', 5, 10)], {'master': lambda segment: None})
        self.assertIn('not contiguous', str(caught.exception))

    def test_rejects_wrong_frame_total(self):
        plan = fc.Plan([fc.Segment('master', 0, 10)], frames=20)
        with self.assertRaises(ValueError) as caught:
            fc.assemble_plan(plan, {'master': lambda segment: None})
        self.assertIn('assembled 10 frames, expected 20', str(caught.exception))


class DryRunTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self.addCleanup(self._temp.cleanup)
        self.tmp = Path(self._temp.name)
        self.path = self.tmp / 'manifest.json'
        self.path.write_text(json.dumps(manifest_data()), encoding='utf-8')

    def test_plan_text(self):
        manifest = fc.load_manifest(self.path)
        text = fc.format_plan(fc.plan_segments(manifest), manifest)
        self.assertIn('9177 frames at 30 fps (305.90 s)', text)
        self.assertIn('scene:phone', text)
        self.assertIn('Unsupported points (25)', text)
        self.assertIn('0:00.00-0:10.20', text)

    def test_cli_dry_run_touches_no_ffmpeg(self):
        output = io.StringIO()
        with mock.patch.object(fc.subprocess, 'run') as run, \
                mock.patch.object(fc.subprocess, 'Popen') as popen, \
                contextlib.redirect_stdout(output):
            code = fc.main(['--manifest', str(self.path), '--dry-run'])
        self.assertEqual(code, 0)
        run.assert_not_called()
        popen.assert_not_called()
        text = output.getvalue()
        self.assertIn('Segments: 5', text)
        self.assertIn('305.90 s', text)
        self.assertIn('Unsupported points (25): 1, 3, 5', text)


class SceneTableTests(unittest.TestCase):
    def setUp(self):
        data = manifest_data()
        points = tuple(fc.Point(p['id'], p['start'], p['end'], tuple(p['inputs']), p['mode'])
                       for p in data['points'])
        self.manifest = fc.Manifest(30, (1920, 1080), 9177, points)

    def write(self, data):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        path = Path(directory.name) / 'fast-scenes.json'
        path.write_text(json.dumps(data), encoding='utf-8')
        return path

    def table(self, layers, point_id=5):
        point = next(p for p in self.manifest.points if p.id == point_id)
        return {'points': {str(point_id): {'span': [point.start, point.end], 'layers': layers}}}

    def test_loads_a_matching_table(self):
        layer = {'handler': 'print', 'image': 'p1', 'x': 1, 'y': 2, 'w': 3, 'h': 4,
                 'angle': 't', 'u': 'ease(t, 1, 2)', 'gray': False}
        points = fc.load_scene_table(self.write(self.table([layer])), self.manifest)
        self.assertEqual(list(points), ['5'])

    def test_span_mismatch_is_reported(self):
        layer = {'handler': 'print', 'image': 'p1', 'x': 1, 'y': 2, 'w': 3, 'h': 4,
                 'angle': 't', 'u': '1', 'gray': False}
        data = self.table([layer])
        data['points']['5']['span'] = [0, 10]
        with self.assertRaises(ValueError) as caught:
            fc.load_scene_table(self.write(data), self.manifest)
        self.assertIn('span', str(caught.exception))

    def test_unknown_handler_is_reported(self):
        with self.assertRaises(ValueError) as caught:
            fc.load_scene_table(self.write(self.table([{'handler': 'magic'}])), self.manifest)
        self.assertIn('unknown handler', str(caught.exception))

    def test_missing_layer_key_is_reported(self):
        with self.assertRaises(ValueError) as caught:
            fc.load_scene_table(self.write(self.table([{'handler': 'lens', 'image': 'inbox'}])), self.manifest)
        self.assertIn('missing', str(caught.exception))

    def test_the_real_table_matches_the_real_manifest(self):
        scripts = Path(__file__).resolve().parent
        manifest = fc.load_manifest(scripts.parents[1] / 'windows-kit' / 'pilot-manifest.json')
        points = fc.load_scene_table(scripts / 'fast-scenes.json', manifest)
        self.assertEqual(len(points), 19)


class CoverageGateTests(unittest.TestCase):
    def test_fast_mode_refuses_a_partial_plan(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            manifest = root / 'manifest.json'
            manifest.write_text(json.dumps(manifest_data()), encoding='utf-8')
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = fc.main(['--manifest', str(manifest), '--props', str(root / 'props.json'),
                                '--out', str(root / 'out.mp4'), '--master', str(root / 'master.mp4')])
            self.assertEqual(code, 2, 'a partial plan must fall back to Remotion, never ship')
            self.assertIn('cannot cover every personalization point', stderr.getvalue())
            self.assertIn('--allow-partial', stderr.getvalue())


if __name__ == '__main__':
    unittest.main()
