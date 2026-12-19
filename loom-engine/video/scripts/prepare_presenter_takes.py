"""Prepare the presenter opening takes for the intro input.

The renderer's ``intro`` input is only the OPENING recording (the first ~10.2s,
306 frames at 30fps). The owner records complete ~5 minute presenter videos, so
this script extracts just the opening from each complete take, writes
``<out-dir>/intro-<name>.mp4`` and, with ``--verify-parity``, proves that two
takes are identical after the opening (the shared body).

The ffmpeg/ffprobe invocations are kept in small pure helpers so the logic can
be unit-tested on a machine without ffmpeg:

    build_probe_command, parse_duration_output, ensure_long_enough,
    build_extract_command, build_framemd5_command, parse_frame_md5s,
    first_difference, output_path_for, should_skip

Usage:
    prepare_presenter_takes.py --source tanishka=Tanishka.mp4 \
        --source gagan=Gagan.mp4 --verify-parity
"""
from __future__ import annotations

import argparse
import math
import re
import subprocess
import sys
from pathlib import Path
from typing import Iterable, List, NamedTuple, Optional, Sequence

DEFAULT_OPENING_SECONDS = 10.2
MIN_TAIL_SECONDS = 1.0
FRAME_SECONDS = 1.0 / 30.0

_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
_TB_RE = re.compile(r"^#tb\s+(\d+):\s*(\d+)/(\d+)")


class PreparationError(Exception):
    """A readable, expected failure (bad source, short video, ffmpeg, ...)."""


class Source(NamedTuple):
    name: str
    path: Path


class FrameHash(NamedTuple):
    index: int
    time: float
    md5: str


class FrameDifference(NamedTuple):
    index: int
    time: float
    md5_a: Optional[str]
    md5_b: Optional[str]


class SummaryRow(NamedTuple):
    take: str
    duration: str
    output: str
    status: str


# ---------------------------------------------------------------------------
# Small formatting helpers
# ---------------------------------------------------------------------------

def format_seconds(value: float) -> str:
    """Format seconds compactly for ffmpeg: 10.2 -> '10.2', 10.0 -> '10'."""
    text = f"{float(value):.6f}".rstrip("0").rstrip(".")
    return text or "0"


def parse_duration_output(text: str) -> float:
    """Parse the stdout of the ffprobe duration probe."""
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.upper() in {"N/A", "NAN"}:
            raise PreparationError(f"ffprobe returned no duration ({line!r})")
        try:
            value = float(line)
        except ValueError as exc:
            raise PreparationError(f"ffprobe returned an unreadable duration: {line!r}") from exc
        if not math.isfinite(value) or value < 0:
            raise PreparationError(f"ffprobe returned an invalid duration: {line!r}")
        return value
    raise PreparationError("ffprobe returned no duration")


def duration_matches(actual: float, expected: float, tolerance: float = FRAME_SECONDS) -> bool:
    """True when a probed duration is within one frame of the requested cut."""
    return abs(float(actual) - float(expected)) <= tolerance + 1e-6


def ensure_long_enough(
    name: str,
    duration: float,
    opening_seconds: float = DEFAULT_OPENING_SECONDS,
    min_tail_seconds: float = MIN_TAIL_SECONDS,
) -> None:
    """Refuse a source that has no usable body after the opening."""
    minimum = float(opening_seconds) + float(min_tail_seconds)
    if float(duration) < minimum:
        raise PreparationError(
            f"{name}: video is {float(duration):.2f}s long, needs at least "
            f"{minimum:.2f}s (opening {format_seconds(opening_seconds)}s + "
            f"{format_seconds(min_tail_seconds)}s tail)"
        )


# ---------------------------------------------------------------------------
# Sources and output containment
# ---------------------------------------------------------------------------

def validate_take_name(name: str) -> str:
    if not _NAME_RE.match(name) or name in {".", ".."}:
        raise PreparationError(
            f"invalid take name {name!r}: use letters, digits, '.', '_' or '-' "
            "with no path separators"
        )
    return name


def parse_source(text: str) -> Source:
    """Parse one NAME=PATH argument. The path may itself contain '='."""
    name, separator, path = text.partition("=")
    if not separator:
        raise PreparationError(f"invalid --source {text!r}: expected NAME=PATH")
    name = name.strip()
    path = path.strip()
    if not name:
        raise PreparationError(f"invalid --source {text!r}: the take name is empty")
    if not path:
        raise PreparationError(f"invalid --source {text!r}: the path is empty")
    validate_take_name(name)
    return Source(name=name, path=Path(path))


def parse_sources(values: Iterable[str]) -> List[Source]:
    sources = [parse_source(value) for value in values]
    seen = set()
    for source in sources:
        if source.name in seen:
            raise PreparationError(f"duplicate take name {source.name!r}")
        seen.add(source.name)
    return sources


def _is_within(root: Path, path: Path) -> bool:
    root_parts = root.resolve().parts
    path_parts = path.resolve().parts
    return path_parts[: len(root_parts)] == root_parts


def output_path_for(out_dir: Path, name: str) -> Path:
    """Resolve the output for a take and refuse anything outside ``out_dir``."""
    validate_take_name(name)
    root = Path(out_dir).resolve()
    candidate = (root / f"intro-{name}.mp4").resolve()
    if candidate.parent != root or not _is_within(root, candidate):
        raise PreparationError(f"refusing to write outside {root}: {candidate}")
    return candidate


def should_skip(output: Path, source: Path, force: bool = False) -> bool:
    """Idempotence: skip an existing, non-empty output newer than its source."""
    if force:
        return False
    try:
        output_stat = Path(output).stat()
        source_stat = Path(source).stat()
    except OSError:
        return False
    return output_stat.st_size > 0 and output_stat.st_mtime >= source_stat.st_mtime


# ---------------------------------------------------------------------------
# ffmpeg command builders (pure, no process is started)
# ---------------------------------------------------------------------------

def build_probe_command(ffprobe: str, source: Path) -> List[str]:
    return [
        ffprobe,
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(source),
    ]


def build_extract_command(
    ffmpeg: str,
    source: Path,
    output: Path,
    opening_seconds: float = DEFAULT_OPENING_SECONDS,
    reencode: bool = False,
) -> List[str]:
    """Build the opening extraction. Stream copy first, re-encode as fallback."""
    command = [
        ffmpeg,
        "-nostdin", "-hide_banner", "-v", "error", "-y",
        "-i", str(source),
        "-t", format_seconds(opening_seconds),
        "-map", "0:v:0",
        "-map", "0:a?",
    ]
    if reencode:
        command += [
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k",
        ]
    else:
        command += ["-c", "copy", "-avoid_negative_ts", "make_zero"]
    command.append(str(output))
    return command


def build_framemd5_command(
    ffmpeg: str,
    source: Path,
    opening_seconds: float = DEFAULT_OPENING_SECONDS,
) -> List[str]:
    """Hash every video frame after the opening.

    ``-ss`` is an output option (after ``-i``) so the seek is frame-accurate:
    both takes must land on the same frame for the parity comparison to be
    meaningful.
    """
    return [
        ffmpeg,
        "-nostdin", "-hide_banner", "-v", "error",
        "-i", str(source),
        "-ss", format_seconds(opening_seconds),
        "-map", "0:v:0",
        "-f", "framemd5",
        "-",
    ]


# ---------------------------------------------------------------------------
# framemd5 parsing and comparison
# ---------------------------------------------------------------------------

def parse_frame_md5s(text: str) -> List[FrameHash]:
    """Parse ``ffmpeg -f framemd5`` output into ordered frame hashes."""
    time_bases = {}
    counters = {}
    frames: List[FrameHash] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith("#"):
            match = _TB_RE.match(line)
            if match:
                stream = int(match.group(1))
                numerator, denominator = int(match.group(2)), int(match.group(3))
                time_bases[stream] = (numerator, denominator)
            continue
        fields = [field.strip() for field in line.split(",")]
        if len(fields) < 6:
            continue
        try:
            stream = int(fields[0])
            pts = int(fields[2])
        except ValueError:
            continue
        index = counters.get(stream, 0)
        counters[stream] = index + 1
        numerator, denominator = time_bases.get(stream, (1, 1))
        time = pts * numerator / denominator if denominator else float(pts)
        frames.append(FrameHash(index=index, time=time, md5=fields[5]))
    return frames


def first_difference(
    frames_a: Sequence[FrameHash],
    frames_b: Sequence[FrameHash],
) -> Optional[FrameDifference]:
    """Return the first differing frame, or None when the two lists match."""
    for frame_a, frame_b in zip(frames_a, frames_b):
        if frame_a.md5 != frame_b.md5:
            return FrameDifference(frame_a.index, frame_a.time, frame_a.md5, frame_b.md5)
    if len(frames_a) == len(frames_b):
        return None
    index = min(len(frames_a), len(frames_b))
    frame_a = frames_a[index] if index < len(frames_a) else None
    frame_b = frames_b[index] if index < len(frames_b) else None
    reference = frame_a or frame_b
    return FrameDifference(
        index,
        reference.time if reference else 0.0,
        frame_a.md5 if frame_a else None,
        frame_b.md5 if frame_b else None,
    )


# ---------------------------------------------------------------------------
# Process-running wrappers
# ---------------------------------------------------------------------------

def probe_duration(ffprobe: str, source: Path, runner=subprocess.run) -> float:
    result = runner(build_probe_command(ffprobe, source), capture_output=True, text=True)
    if result.returncode != 0:
        detail = (result.stderr or "").strip()
        raise PreparationError(f"ffprobe could not read {source}" + (f": {detail}" if detail else ""))
    return parse_duration_output(result.stdout)


def extract_opening(
    ffmpeg: str,
    ffprobe: str,
    source: Path,
    output: Path,
    opening_seconds: float = DEFAULT_OPENING_SECONDS,
    runner=subprocess.run,
) -> str:
    """Extract the opening, preferring stream copy, falling back to h264/aac."""
    copied = runner(build_extract_command(ffmpeg, source, output, opening_seconds, reencode=False))
    if copied.returncode == 0:
        try:
            actual = probe_duration(ffprobe, output, runner=runner)
        except PreparationError:
            actual = None
        if actual is not None and duration_matches(actual, opening_seconds):
            return "stream copy"

    encoded = runner(build_extract_command(ffmpeg, source, output, opening_seconds, reencode=True))
    if encoded.returncode != 0:
        detail = (encoded.stderr or "").strip()
        raise PreparationError(
            f"ffmpeg could not extract the opening of {source}" + (f": {detail}" if detail else "")
        )
    actual = probe_duration(ffprobe, output, runner=runner)
    if not duration_matches(actual, opening_seconds):
        print(
            f"warning: {output} is {actual:.3f}s, expected {opening_seconds:g}s",
            file=sys.stderr,
        )
    return "re-encoded"


def verify_parity(
    ffmpeg: str,
    sources: Sequence[Source],
    opening_seconds: float = DEFAULT_OPENING_SECONDS,
    runner=subprocess.run,
) -> bool:
    """Prove that the takes are identical after the opening."""
    if len(sources) < 2:
        raise PreparationError("--verify-parity needs at least two --source takes")

    hashes = []
    for source in sources:
        result = runner(
            build_framemd5_command(ffmpeg, source.path, opening_seconds),
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            detail = (result.stderr or "").strip()
            raise PreparationError(
                f"ffmpeg could not hash {source.path}" + (f": {detail}" if detail else "")
            )
        hashes.append((source.name, parse_frame_md5s(result.stdout)))

    base_name, base_frames = hashes[0]
    if not base_frames:
        raise PreparationError(f"no video frames found in {base_name} after the opening")

    ok = True
    for name, frames in hashes[1:]:
        difference = first_difference(base_frames, frames)
        if difference is None:
            print(
                f"parity OK: {base_name} and {name} match after "
                f"{format_seconds(opening_seconds)}s ({len(base_frames)} frames)"
            )
        else:
            ok = False
            print(
                f"parity MISMATCH: {base_name} vs {name}: first difference at frame "
                f"{difference.index} (t={difference.time:.3f}s)"
            )
    return ok


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def format_summary(rows: Sequence[SummaryRow]) -> str:
    headers = ("take", "duration", "output", "status")
    table = [headers, *rows]
    widths = [max(len(str(row[column])) for row in table) for column in range(len(headers))]
    lines = ["  ".join(headers[i].ljust(widths[i]) for i in range(len(headers)))]
    lines.append("  ".join("-" * width for width in widths))
    for row in rows:
        lines.append("  ".join(str(cell).ljust(widths[i]) for i, cell in enumerate(row)))
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Extract the opening take from complete presenter videos.",
    )
    parser.add_argument(
        "--source",
        dest="sources",
        action="append",
        required=True,
        metavar="NAME=PATH",
        help="complete presenter video, repeatable (e.g. tanishka=Tanishka.mp4)",
    )
    parser.add_argument("--out-dir", default=Path("takes"), type=Path, help="output directory (default: takes/)")
    parser.add_argument(
        "--opening-seconds",
        type=float,
        default=DEFAULT_OPENING_SECONDS,
        help=f"length of the opening recording (default: {DEFAULT_OPENING_SECONDS})",
    )
    parser.add_argument("--ffmpeg", default="ffmpeg", help="ffmpeg executable (default: ffmpeg)")
    parser.add_argument("--ffprobe", default="ffprobe", help="ffprobe executable (default: ffprobe)")
    parser.add_argument("--force", action="store_true", help="re-extract even when the output is up to date")
    parser.add_argument(
        "--verify-parity",
        action="store_true",
        help="hash frames after the opening and prove the takes share the same body",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if not math.isfinite(args.opening_seconds) or args.opening_seconds <= 0:
            raise PreparationError("--opening-seconds must be a positive number")
        sources = parse_sources(args.sources)
    except PreparationError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    rows: List[SummaryRow] = []
    failures = 0
    for source in sources:
        try:
            if not source.path.is_file():
                raise PreparationError(f"{source.name}: source not found: {source.path}")
            output = output_path_for(out_dir, source.name)
            duration = probe_duration(args.ffprobe, source.path)
            ensure_long_enough(source.name, duration, args.opening_seconds)

            if should_skip(output, source.path, force=args.force):
                status = "skipped (up to date)"
            else:
                mode = extract_opening(
                    args.ffmpeg,
                    args.ffprobe,
                    source.path,
                    output,
                    args.opening_seconds,
                )
                status = f"written ({mode})"
            rows.append(SummaryRow(source.name, f"{duration:.2f}s", str(output), status))
        except PreparationError as exc:
            failures += 1
            rows.append(SummaryRow(source.name, "-", "-", f"FAILED: {exc}"))

    if rows:
        print(format_summary(rows))

    if args.verify_parity:
        try:
            if not verify_parity(args.ffmpeg, sources, args.opening_seconds):
                failures += 1
        except PreparationError as exc:
            print(f"error: {exc}", file=sys.stderr)
            failures += 1

    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
