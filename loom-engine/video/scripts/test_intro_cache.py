"""Unit tests for the intro signature and cache lookup. No ffmpeg is executed."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main

sys.path.insert(0, str(Path(__file__).resolve().parent))

import render_prospect as render


def sample_inputs():
    return {
        'clip': 'a' * 64,
        'site': 'b' * 64,
        'card': None,
        'captions': [[.12, 'Hi, Tanishka here.'], [1.81, 'So this was the video']],
        'opening': {'start': 4.2, 'frames': 306, 'fps': 30, 'duration': 10.2},
        'script': 'c' * 64,
        'fonts': 'd' * 64,
        'font_override': None,
        'bed': 'e' * 64,
        'master': 'f' * 64,
    }


class SignatureTests(TestCase):
    def test_signature_is_stable(self):
        self.assertEqual(render.intro_signature(sample_inputs()),
                         render.intro_signature(sample_inputs()))

    def test_signature_ignores_key_order(self):
        inputs = sample_inputs()
        reordered = dict(reversed(list(inputs.items())))
        self.assertEqual(render.intro_signature(inputs), render.intro_signature(reordered))

    def test_signature_changes_when_any_input_changes(self):
        inputs = sample_inputs()
        changed_values = {
            'clip': 'z' * 64,
            'site': 'z' * 64,
            'card': 'z' * 64,
            'captions': [[.12, 'A different line.']],
            'opening': {'start': 4.2, 'frames': 305, 'fps': 30, 'duration': 10.2},
            'script': 'z' * 64,
            'fonts': 'z' * 64,
            'font_override': '/fonts/Other-Bold.ttf',
            'bed': 'z' * 64,
            'master': 'z' * 64,
        }
        self.assertEqual(set(changed_values), set(inputs))
        baseline = render.intro_signature(inputs)
        for key, value in changed_values.items():
            with self.subTest(input=key):
                changed = dict(inputs, **{key: value})
                self.assertNotEqual(render.intro_signature(changed), baseline)

    def test_signature_serializes_paths(self):
        inputs = sample_inputs()
        inputs['clip'] = Path('/videos/take.mov')
        self.assertEqual(render.intro_signature(inputs),
                         render.intro_signature(dict(inputs, clip='/videos/take.mov')))


class CacheHitTests(TestCase):
    def test_missing_cache_is_a_miss(self):
        with TemporaryDirectory() as tmp:
            self.assertIsNone(render.intro_cache_hit(Path(tmp), 'abc123'))

    def test_written_cache_is_a_hit(self):
        with TemporaryDirectory() as tmp:
            cache = Path(tmp)
            target = cache / 'intro-abc123.mp4'
            target.write_bytes(b'video')
            self.assertEqual(render.intro_cache_hit(cache, 'abc123'), target)

    def test_other_signature_is_a_miss(self):
        with TemporaryDirectory() as tmp:
            cache = Path(tmp)
            (cache / 'intro-abc123.mp4').write_bytes(b'video')
            self.assertIsNone(render.intro_cache_hit(cache, 'def456'))

    def test_empty_cache_entry_still_counts_as_present(self):
        with TemporaryDirectory() as tmp:
            cache = Path(tmp)
            target = cache / 'intro-abc123.mp4'
            target.write_bytes(b'')
            self.assertEqual(render.intro_cache_hit(cache, 'abc123'), target)

    def test_directory_is_not_a_hit(self):
        with TemporaryDirectory() as tmp:
            cache = Path(tmp)
            (cache / 'intro-abc123.mp4').mkdir()
            self.assertIsNone(render.intro_cache_hit(cache, 'abc123'))


if __name__ == '__main__':
    main()
