"""Unit tests for the encoder flags. No render is executed."""
import sys
from pathlib import Path
from unittest import TestCase, main

sys.path.insert(0, str(Path(__file__).resolve().parent))

import render_prospect as render


class EncodeOptionsTest(TestCase):
    def test_software_keeps_crf(self):
        self.assertEqual(render.encode_options({'hardware_acceleration': 'disable'}),
                         ['--x264-preset=veryfast', '--crf=16'])

    def test_hardware_uses_bitrate_never_crf(self):
        options = render.encode_options({'hardware_acceleration': 'if-possible'})
        self.assertIn('--hardware-acceleration=if-possible', options)
        self.assertTrue(any(option.startswith('--video-bitrate=') for option in options))
        self.assertFalse(any(option.startswith('--crf') for option in options),
                         'a crf would silently force software encoding')

    def test_bitrate_is_configurable(self):
        options = render.encode_options({'hardware_acceleration': 'if-possible', 'video_bitrate': '12M'})
        self.assertIn('--video-bitrate=12M', options)

    def test_default_is_if_possible_with_8m(self):
        self.assertEqual(render.encode_options(), ['--hardware-acceleration=if-possible', '--video-bitrate=8M'])


if __name__ == '__main__':
    main()
