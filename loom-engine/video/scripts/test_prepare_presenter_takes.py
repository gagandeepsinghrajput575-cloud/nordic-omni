"""Unit tests for prepare_presenter_takes.py. No ffmpeg is executed."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main

sys.path.insert(0, str(Path(__file__).resolve().parent))

import prepare_presenter_takes as takes


FRAMEMD5 = """#format: frame checksums
#version: 2
#hash: MD5
#tb 0: 1/30
#media_type 0: video
#codec_id 0: rawvideo
#dimensions 0: 1920x1080
#sar 0: 1/1
0,          0,          0,        1,  3110400, aaaa
0,          1,          1,        1,  3110400, bbbb
0,          2,          2,        1,  3110400, cccc
"""


class DurationTests(TestCase):
    def test_parse_duration_output(self):
        self.assertEqual(takes.parse_duration_output("301.234567\n"), 301.234567)

    def test_parse_duration_uses_first_value(self):
        self.assertEqual(takes.parse_duration_output("\n12.5\n13.0\n"), 12.5)

    def test_parse_duration_refuses_unreadable_values(self):
        for text in ("", "N/A\n", "not-a-number\n", "-4\n", "inf\n"):
            with self.subTest(text=text), self.assertRaises(takes.PreparationError):
                takes.parse_duration_output(text)

    def test_ensure_long_enough_accepts_the_exact_minimum(self):
        takes.ensure_long_enough("gagan", 11.2, 10.2)

    def test_ensure_long_enough_refuses_a_short_video(self):
        with self.assertRaises(takes.PreparationError) as caught:
            takes.ensure_long_enough("gagan", 11.199, 10.2)
        message = str(caught.exception)
        self.assertIn("gagan", message)
        self.assertIn("11.20s", message)
        self.assertIn("10.2s", message)
        self.assertIn("needs at least", message)

    def test_duration_matches_within_one_frame(self):
        self.assertTrue(takes.duration_matches(10.2, 10.2))
        self.assertTrue(takes.duration_matches(10.2 + takes.FRAME_SECONDS, 10.2))
        self.assertFalse(takes.duration_matches(10.2 + 0.5, 10.2))

    def test_format_seconds(self):
        self.assertEqual(takes.format_seconds(10.2), "10.2")
        self.assertEqual(takes.format_seconds(10.0), "10")
        self.assertEqual(takes.format_seconds(0.5), "0.5")


class SourceAndContainmentTests(TestCase):
    def test_parse_source(self):
        source = takes.parse_source("tanishka=/videos/Tanishka final.mp4")
        self.assertEqual(source.name, "tanishka")
        self.assertEqual(source.path, Path("/videos/Tanishka final.mp4"))

    def test_parse_source_keeps_equals_signs_in_the_path(self):
        source = takes.parse_source("gagan=C:/videos/final=cut.mp4")
        self.assertEqual(source.name, "gagan")
        self.assertEqual(source.path, Path("C:/videos/final=cut.mp4"))

    def test_parse_source_refuses_malformed_values(self):
        for text in ("tanishka", "=takes/a.mp4", "tanishka=", ""):
            with self.subTest(text=text), self.assertRaises(takes.PreparationError):
                takes.parse_source(text)

    def test_parse_sources_refuses_duplicate_names(self):
        with self.assertRaises(takes.PreparationError):
            takes.parse_sources(["a=one.mp4", "a=two.mp4"])

    def test_output_path_is_inside_the_out_dir(self):
        with TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "takes"
            output = takes.output_path_for(out_dir, "tanishka")
            self.assertEqual(output.name, "intro-tanishka.mp4")
            self.assertEqual(output.parent, out_dir.resolve())

    def test_output_path_refuses_traversal_and_separators(self):
        with TemporaryDirectory() as tmp:
            for name in ("../evil", "a/b", "a\\b", ".", "..", "", "a:b"):
                with self.subTest(name=name), self.assertRaises(takes.PreparationError):
                    takes.output_path_for(Path(tmp), name)

    def test_output_path_refuses_a_symlink_escape(self):
        with TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "takes"
            out_dir.mkdir()
            outside = Path(tmp) / "outside.mp4"
            outside.write_bytes(b"x")
            (out_dir / "intro-tanishka.mp4").symlink_to(outside)
            with self.assertRaises(takes.PreparationError):
                takes.output_path_for(out_dir, "tanishka")


class SkipTests(TestCase):
    def _touch(self, path, mtime):
        path.write_bytes(b"x")
        os.utime(path, (mtime, mtime))

    def test_missing_output_is_not_skipped(self):
        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.mp4"
            source.write_bytes(b"x")
            self.assertFalse(takes.should_skip(Path(tmp) / "out.mp4", source))

    def test_newer_output_is_skipped(self):
        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.mp4"
            output = Path(tmp) / "out.mp4"
            self._touch(source, 1000)
            self._touch(output, 2000)
            self.assertTrue(takes.should_skip(output, source))

    def test_older_output_is_not_skipped(self):
        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.mp4"
            output = Path(tmp) / "out.mp4"
            self._touch(source, 2000)
            self._touch(output, 1000)
            self.assertFalse(takes.should_skip(output, source))

    def test_force_ignores_a_newer_output(self):
        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.mp4"
            output = Path(tmp) / "out.mp4"
            self._touch(source, 1000)
            self._touch(output, 2000)
            self.assertFalse(takes.should_skip(output, source, force=True))

    def test_empty_output_is_not_skipped(self):
        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.mp4"
            output = Path(tmp) / "out.mp4"
            self._touch(source, 1000)
            output.write_bytes(b"")
            os.utime(output, (2000, 2000))
            self.assertFalse(takes.should_skip(output, source))


class CommandTests(TestCase):
    def test_extract_command_stream_copy(self):
        source = Path("source.mp4")
        output = Path("takes") / "intro-tanishka.mp4"
        cmd = takes.build_extract_command("ffmpeg", source, output, 10.2)
        self.assertEqual(cmd[0], "ffmpeg")
        self.assertEqual(cmd[cmd.index("-i") + 1], str(source))
        self.assertEqual(cmd[cmd.index("-t") + 1], "10.2")
        self.assertEqual(cmd[cmd.index("-c") + 1], "copy")
        self.assertIn("-avoid_negative_ts", cmd)
        self.assertEqual(cmd[-1], str(output))

    def test_extract_command_reencode(self):
        cmd = takes.build_extract_command(
            "ffmpeg", Path("source.mp4"), Path("out.mp4"), 10.2, reencode=True
        )
        self.assertEqual(cmd[cmd.index("-c:v") + 1], "libx264")
        self.assertEqual(cmd[cmd.index("-c:a") + 1], "aac")
        self.assertNotIn("copy", cmd)

    def test_extract_command_maps_optional_audio(self):
        cmd = takes.build_extract_command("ffmpeg", Path("a.mp4"), Path("b.mp4"), 10.2)
        self.assertEqual(cmd.count("-map"), 2)
        self.assertIn("0:a?", cmd)

    def test_framemd5_command_seeks_after_the_input(self):
        cmd = takes.build_framemd5_command("ffmpeg", Path("source.mp4"), 10.2)
        self.assertLess(cmd.index("-i"), cmd.index("-ss"))
        self.assertEqual(cmd[cmd.index("-ss") + 1], "10.2")
        self.assertEqual(cmd[cmd.index("-f") + 1], "framemd5")
        self.assertEqual(cmd[-1], "-")

    def test_probe_command(self):
        cmd = takes.build_probe_command("ffprobe", Path("source.mp4"))
        self.assertEqual(cmd[0], "ffprobe")
        self.assertIn("format=duration", cmd)
        self.assertEqual(cmd[-1], str(Path("source.mp4")))


class FrameHashTests(TestCase):
    def test_parse_frame_md5s(self):
        frames = takes.parse_frame_md5s(FRAMEMD5)
        self.assertEqual([frame.index for frame in frames], [0, 1, 2])
        self.assertEqual([frame.md5 for frame in frames], ["aaaa", "bbbb", "cccc"])
        self.assertEqual(frames[1].time, 1 / 30)
        self.assertEqual(frames[2].time, 2 / 30)

    def test_parse_frame_md5s_ignores_noise(self):
        text = FRAMEMD5 + "\ngarbage\n# another comment\n0, 3\n"
        self.assertEqual(len(takes.parse_frame_md5s(text)), 3)

    def test_identical_lists_have_no_difference(self):
        frames = takes.parse_frame_md5s(FRAMEMD5)
        self.assertIsNone(takes.first_difference(frames, frames))

    def test_first_difference_reports_index_and_timestamp(self):
        frames_a = takes.parse_frame_md5s(FRAMEMD5)
        frames_b = takes.parse_frame_md5s(FRAMEMD5.replace("cccc", "dddd"))
        difference = takes.first_difference(frames_a, frames_b)
        self.assertIsNotNone(difference)
        self.assertEqual(difference.index, 2)
        self.assertAlmostEqual(difference.time, 2 / 30)
        self.assertEqual(difference.md5_a, "cccc")
        self.assertEqual(difference.md5_b, "dddd")

    def test_first_difference_on_an_earlier_frame(self):
        frames_a = takes.parse_frame_md5s(FRAMEMD5)
        frames_b = takes.parse_frame_md5s(FRAMEMD5.replace("bbbb", "zzzz"))
        self.assertEqual(takes.first_difference(frames_a, frames_b).index, 1)

    def test_first_difference_reports_a_length_mismatch(self):
        frames_a = takes.parse_frame_md5s(FRAMEMD5)
        frames_b = takes.parse_frame_md5s(FRAMEMD5)[:2]
        difference = takes.first_difference(frames_a, frames_b)
        self.assertEqual(difference.index, 2)
        self.assertAlmostEqual(difference.time, 2 / 30)
        self.assertIsNone(difference.md5_b)

    def test_empty_lists_have_no_difference(self):
        self.assertIsNone(takes.first_difference([], []))


if __name__ == "__main__":
    main()
