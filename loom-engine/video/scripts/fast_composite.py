"""Manifest-driven fast compositor for the Scalix prospect film.

Planning, validation and orchestration are pure: no ffmpeg is needed to load a
manifest, build a segment plan, dispatch a scene handler or validate a report.
Media encoding is delegated to injectable callables (``assemble_plan``) or to
the CLI's pilot encoder, which only shells out when it actually renders.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import subprocess
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

FPS = 30
SIZE = (1920, 1080)
FRAMES = 9177
OPENING_FRAMES = 306
POINT_COUNT = 27
KIND_MASTER = 'master'
KIND_SCENE = 'scene'
SEGMENT_KINDS = (KIND_MASTER, KIND_SCENE)
SCENE_INPUTS = {
    'phone': frozenset({'name'}),
    'dashboard': frozenset({'inbox'}),
    'screenshot': frozenset({'site'}),
}
SCRIPTS = Path(__file__).resolve().parent
VIDEO = SCRIPTS.parent
PUBLIC = VIDEO / 'public'
PILOT_SCRIPTS = VIDEO.parent / 'fast-render-pilot' / 'scripts'


@dataclass(frozen=True)
class Point:
    id: int
    start: int
    end: int
    inputs: Tuple[str, ...]
    mode: str

    @property
    def frames(self) -> int:
        return self.end - self.start


@dataclass(frozen=True)
class Manifest:
    fps: int
    size: Tuple[int, int]
    frames: int
    points: Tuple[Point, ...]
    path: Optional[Path] = None


@dataclass(frozen=True)
class Segment:
    kind: str
    start: int
    end: int
    scene: Optional[str] = None

    def __post_init__(self):
        if self.kind not in SEGMENT_KINDS:
            raise ValueError(f'unknown segment kind {self.kind!r}; expected one of {SEGMENT_KINDS}')
        if self.kind == KIND_SCENE and not self.scene:
            raise ValueError('scene segments require a scene name')
        if self.kind == KIND_MASTER and self.scene is not None:
            raise ValueError('master segments cannot name a scene')
        if self.end <= self.start:
            raise ValueError(f'segment end {self.end} must be after start {self.start}')

    @property
    def frames(self) -> int:
        return self.end - self.start

    def as_dict(self) -> Dict[str, object]:
        return {'kind': self.kind, 'scene': self.scene, 'start': self.start, 'end': self.end}


class Plan(list):
    """A list of Segments with the unsupported point ids and the film length."""

    def __init__(self, segments: Iterable[Segment] = (), unsupported: Iterable[int] = (),
                 frames: Optional[int] = None):
        super().__init__(segments)
        self.unsupported = list(unsupported)
        self.frames = frames


def validate_manifest(data) -> List[str]:
    """Return every problem with a manifest document, in readable form."""
    problems: List[str] = []
    if not isinstance(data, Mapping):
        return ['manifest must be a JSON object']
    if data.get('fps') != FPS:
        problems.append(f'fps must be {FPS}, got {data.get("fps")!r}')
    if data.get('size') != list(SIZE):
        problems.append(f'size must be {list(SIZE)}, got {data.get("size")!r}')
    frames = data.get('frames')
    if frames != FRAMES:
        problems.append(f'frames must be {FRAMES}, got {frames!r}')
    limit = frames if isinstance(frames, int) and not isinstance(frames, bool) and frames > 0 else FRAMES
    points = data.get('points')
    if not isinstance(points, list):
        problems.append('points must be a list')
        return problems
    if len(points) != POINT_COUNT:
        problems.append(f'points must contain {POINT_COUNT} entries, got {len(points)}')
    seen_ids = set()
    previous_start = None
    first_range = None
    for index, point in enumerate(points):
        label = f'points[{index}]'
        if not isinstance(point, Mapping):
            problems.append(f'{label} must be an object')
            continue
        missing = [key for key in ('id', 'start', 'end', 'inputs', 'mode') if key not in point]
        if missing:
            problems.append(f'{label} missing {", ".join(missing)}')
        point_id = point.get('id')
        if not isinstance(point_id, int) or isinstance(point_id, bool):
            problems.append(f'{label}.id must be an integer')
        elif point_id in seen_ids:
            problems.append(f'{label}.id {point_id} is duplicated')
        else:
            seen_ids.add(point_id)
        start, end = point.get('start'), point.get('end')
        for key, value in (('start', start), ('end', end)):
            if not isinstance(value, int) or isinstance(value, bool):
                problems.append(f'{label}.{key} must be an integer')
        if isinstance(start, int) and isinstance(end, int):
            if not 0 <= start < end <= limit:
                problems.append(f'{label} range [{start},{end}) must satisfy 0 <= start < end <= {limit}')
            if previous_start is not None and start < previous_start:
                problems.append(f'{label} starts at {start}, before the previous start {previous_start}; ranges must be in order')
            previous_start = start
            if first_range is None:
                first_range = (start, end)
        inputs = point.get('inputs')
        if (not isinstance(inputs, list) or not inputs
                or any(not isinstance(value, str) or not value for value in inputs)):
            problems.append(f'{label}.inputs must be a non-empty list of input names')
        mode = point.get('mode')
        if not isinstance(mode, str) or not mode.strip():
            problems.append(f'{label}.mode must be a non-empty string')
    if first_range != (0, OPENING_FRAMES):
        start, end = first_range if first_range else ('?', '?')
        problems.append(f'the opening point must span [0,{OPENING_FRAMES}), got [{start},{end})')
    for index, point in enumerate(points[1:], start=1):
        if isinstance(point, Mapping) and isinstance(point.get('start'), int) and point['start'] < OPENING_FRAMES:
            problems.append(f'points[{index}] starts at {point["start"]}, inside the opening [0,{OPENING_FRAMES})')
    return problems


def load_manifest(path) -> Manifest:
    path = Path(path)
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except OSError as error:
        raise ValueError(f'cannot read manifest {path}: {error}') from error
    except json.JSONDecodeError as error:
        raise ValueError(f'manifest {path} is not valid JSON: {error}') from error
    problems = validate_manifest(data)
    if problems:
        detail = '\n'.join(f'  - {problem}' for problem in problems)
        raise ValueError(f'invalid manifest {path}:\n{detail}')
    points = tuple(Point(item['id'], item['start'], item['end'], tuple(item['inputs']), item['mode'])
                   for item in data['points'])
    return Manifest(data['fps'], tuple(data['size']), data['frames'], points, path)


def _scene_for_point(point: Point) -> Optional[str]:
    inputs = set(point.inputs)
    if not inputs:
        return None
    for scene, known in SCENE_INPUTS.items():
        if inputs <= known:
            return scene
    return None


def plan_segments(manifest: Manifest) -> Plan:
    """Cover [0, frames) exactly once, merging adjacent segments of the same kind."""
    boundaries = {0, manifest.frames}
    for point in manifest.points:
        boundaries.add(point.start)
        boundaries.add(point.end)
    ordered = sorted(boundaries)
    unsupported = [point.id for point in manifest.points if _scene_for_point(point) is None]
    raw: List[Segment] = []
    for start, end in zip(ordered, ordered[1:]):
        if end <= start:
            continue
        owners = [point for point in manifest.points if point.start <= start and end <= point.end]
        if owners:
            owner = max(owners, key=lambda point: (point.start, point.id))
            scene = _scene_for_point(owner)
            raw.append(Segment(KIND_SCENE if scene else KIND_MASTER, start, end, scene))
        else:
            raw.append(Segment(KIND_MASTER, start, end))
    merged: List[Segment] = []
    for segment in raw:
        if merged and merged[-1].kind == segment.kind and merged[-1].scene == segment.scene:
            previous = merged.pop()
            merged.append(Segment(previous.kind, previous.start, segment.end, previous.scene))
        else:
            merged.append(segment)
    cursor = 0
    for segment in merged:
        assert segment.start == cursor, f'plan gap or overlap at frame {cursor}'
        cursor = segment.end
    assert cursor == manifest.frames, f'plan covers {cursor} frames, expected {manifest.frames}'
    return Plan(merged, unsupported, manifest.frames)


_PILOT = None


def load_pilot_module(path=None):
    """Load the pilot composite (and its render_fonts sibling) from its path."""
    global _PILOT
    source = Path(path) if path else PILOT_SCRIPTS / 'pilot_composite.py'
    name = '_loom_pilot_composite'
    if name in sys.modules:
        return sys.modules[name]
    if not source.is_file():
        raise FileNotFoundError(f'pilot composite not found: {source}')
    spec = importlib.util.spec_from_file_location(name, source)
    if spec is None or spec.loader is None:
        raise ImportError(f'cannot load pilot composite from {source}')
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    folder = str(source.parent)
    added = folder not in sys.path
    if added:
        sys.path.insert(0, folder)
    try:
        spec.loader.exec_module(module)
    except Exception:
        sys.modules.pop(name, None)
        raise
    finally:
        if added:
            sys.path.remove(folder)
    _PILOT = module
    return module


def _pilot():
    global _PILOT
    if _PILOT is None:
        _PILOT = load_pilot_module()
    return _PILOT


def _phone(frame, index, name):
    return _pilot().phone(frame, index, name)


def _dashboard(black, white, index, image, dy=0):
    return _pilot().dashboard(black, white, index, image, dy)


def screenshot(image, quad, size=None):
    """Warp an image onto a four-point quad (TL, TR, BR, BL). Pure OpenCV math."""
    import cv2
    import numpy as np

    points = np.asarray(quad, dtype=np.float32)
    if points.shape != (4, 2):
        raise ValueError('quad must be four (x, y) points in TL, TR, BR, BL order')
    height, width = image.shape[:2]
    if size is None:
        origin = np.floor(points.min(axis=0))
        far = np.ceil(points.max(axis=0))
        size = (max(1, int(far[0] - origin[0])), max(1, int(far[1] - origin[1])))
        points = points - origin
    source = np.float32([[0, 0], [width, 0], [width, height], [0, height]])
    matrix = cv2.getPerspectiveTransform(source, points)
    return cv2.warpPerspective(image, matrix, tuple(size))


SCENE_HANDLERS = {
    'phone': _phone,
    'dashboard': _dashboard,
    'screenshot': screenshot,
}


def scene_handler(scene: str):
    """Return the handler registered for a scene, or raise a readable ValueError."""
    try:
        return SCENE_HANDLERS[scene]
    except KeyError:
        known = ', '.join(sorted(SCENE_HANDLERS))
        raise ValueError(f'unknown scene {scene!r}; known scenes: {known}') from None


def _encoder_callable(encoder, kind: str):
    if isinstance(encoder, Mapping):
        if kind in encoder:
            return encoder[kind]
        raise ValueError(f'encoder mapping has no {kind!r} callable')
    name = 'copy_master' if kind == KIND_MASTER else 'render_scene'
    function = getattr(encoder, name, None) or getattr(encoder, kind, None)
    if not callable(function):
        raise ValueError(f'encoder has no {name} callable')
    return function


def assemble_plan(segments, encoder) -> List[object]:
    """Call the encoder for each segment in order and validate the frame total.

    ``encoder`` is either a mapping with ``master`` and ``scene`` callables or an
    object with ``copy_master(segment)`` and ``render_scene(segment)`` methods.
    """
    outputs: List[object] = []
    cursor = 0
    for segment in segments:
        if segment.start != cursor:
            raise ValueError(f'plan is not contiguous at frame {cursor}: segment starts at {segment.start}')
        call = _encoder_callable(encoder, segment.kind)
        outputs.append(call(segment))
        cursor = segment.end
    expected = getattr(segments, 'frames', cursor)
    if expected is not None and cursor != expected:
        raise ValueError(f'assembled {cursor} frames, expected {expected}')
    return outputs


def _old_names(prospect) -> List[str]:
    if not prospect:
        return []
    if isinstance(prospect, str):
        return [prospect.strip()] if prospect.strip() else []
    if isinstance(prospect, (list, tuple, set)):
        names: List[str] = []
        for item in prospect:
            names.extend(_old_names(item))
        return list(dict.fromkeys(names))
    if isinstance(prospect, Mapping):
        names = []
        for key in ('oldNames', 'old_names', 'previousNames', 'previous_names'):
            if key in prospect:
                names.extend(_old_names(prospect[key]))
        company = prospect.get('company')
        if isinstance(company, Mapping):
            for key in ('oldNames', 'old_names', 'previousNames', 'previous_names'):
                if key in company:
                    names.extend(_old_names(company[key]))
        if 'prospect' in prospect:
            names.extend(_old_names(prospect['prospect']))
        return list(dict.fromkeys(names))
    return []


def validate_output(paths, manifest: Manifest, prospect=None, texts=None) -> List[str]:
    """Check an encoder report against a manifest.

    ``paths`` is a mapping with optional keys ``total_frames`` (int),
    ``segments`` (entries with ``scene``, ``start``, ``end``, optional ``frames``
    and ``path``), ``inputs`` (input name -> file) and ``texts`` (rendered copy).
    """
    problems: List[str] = []
    if not isinstance(paths, Mapping):
        return ['paths must be a mapping']
    inputs = paths.get('inputs') or {}
    if not isinstance(inputs, Mapping):
        problems.append('paths.inputs must be a mapping of input name to file')
        inputs = {}
    segments = paths.get('segments')
    total = paths.get('total_frames')
    if segments is not None:
        if isinstance(segments, Sequence) and not isinstance(segments, str):
            segments = list(segments)
        else:
            problems.append('paths.segments must be a list')
            segments = []
        if total is None:
            total = sum(int(entry.get('frames', int(entry['end']) - int(entry['start']))) for entry in segments)
    if total is not None and int(total) != manifest.frames:
        problems.append(f'total frames {total} != manifest frames {manifest.frames}')
    if segments is not None:
        plan = plan_segments(manifest)
        planned = {(segment.scene, segment.start, segment.end) for segment in plan if segment.kind == KIND_SCENE}
        reported = set()
        for entry in segments:
            scene = entry.get('scene')
            if not scene:
                continue
            start, end = int(entry['start']), int(entry['end'])
            reported.add((scene, start, end))
            expected = end - start
            frames = entry.get('frames')
            if frames is not None and int(frames) != expected:
                problems.append(f'scene {scene} at {start}-{end} has {frames} frames, expected {expected}')
            output = entry.get('path')
            if output is not None and not Path(output).is_file():
                problems.append(f'scene {scene} output missing: {output}')
        for scene, start, end in sorted(planned - reported):
            problems.append(f'missing scene segment: {scene} {start}-{end}')
        for scene, start, end in sorted(reported - planned):
            problems.append(f'unexpected scene segment: {scene} {start}-{end}')
    required = {'master'}
    for point in manifest.points:
        if _scene_for_point(point):
            required.update(point.inputs)
    for name in sorted(required):
        if name not in inputs:
            problems.append(f'missing input: {name}')
        else:
            path = Path(inputs[name])
            if not path.is_file():
                problems.append(f'missing input file: {name} ({path})')
    words = list(texts or [])
    if not words and isinstance(paths.get('texts'), Sequence) and not isinstance(paths.get('texts'), str):
        words = list(paths['texts'])
    for word in words:
        for old in _old_names(prospect):
            if old.casefold() in str(word).casefold():
                problems.append(f'old company name {old!r} in text: {word!r}')
    return problems


def timecode(frame: int, fps: int = FPS) -> str:
    seconds = frame / fps
    minutes = int(seconds // 60)
    return f'{minutes}:{seconds - minutes * 60:05.2f}'


def format_plan(plan: Plan, manifest: Optional[Manifest] = None) -> str:
    fps = manifest.fps if manifest else FPS
    frames = manifest.frames if manifest else (plan[-1].end if plan else 0)
    lines = [f'Fast composite plan: {frames} frames at {fps} fps ({frames / fps:.2f} s)']
    lines.append(f'Segments: {len(plan)}')
    for segment in plan:
        label = KIND_MASTER if segment.kind == KIND_MASTER else f'scene:{segment.scene}'
        lines.append(f'  {timecode(segment.start, fps)}-{timecode(segment.end, fps)}  '
                     f'{segment.frames:>5} frames  {label}')
    ids = ', '.join(str(value) for value in plan.unsupported) or 'none'
    lines.append(f'Unsupported points ({len(plan.unsupported)}): {ids}')
    return '\n'.join(lines)


def _run(command) -> None:
    subprocess.run([str(part) for part in command], check=True)


class PilotEncoder:
    """Frame-level encoder for the fast CLI path. Requires ffmpeg at run time."""

    def __init__(self, master, props, work, plates=None, fps: int = FPS,
                 size: Tuple[int, int] = SIZE, threads: int = 3):
        self.master = Path(master)
        self.props = Path(props)
        self.work = Path(work)
        self.work.mkdir(parents=True, exist_ok=True)
        self.plates = Path(plates) if plates else PILOT_SCRIPTS.parent / 'out' / 'plate-lab'
        self.fps = fps
        self.size = size
        self.threads = threads
        self.data = json.loads(self.props.read_text(encoding='utf-8'))
        self.name = str((self.data.get('prospect') or {}).get('company', {}).get('name', '')).strip()
        self.parts: List[Path] = []

    def copy_master(self, segment: Segment) -> Path:
        destination = self.work / f'master-{segment.start:05d}-{segment.end:05d}.mp4'
        _run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{segment.start / self.fps:.6f}',
              '-i', self.master, '-frames:v', segment.frames, '-an', '-c:v', 'libx264',
              '-threads', self.threads, '-preset', 'veryfast', '-crf', '15',
              '-pix_fmt', 'yuv420p', destination])
        self.parts.append(destination)
        return destination

    def _capture(self, name: str):
        import cv2
        capture = cv2.VideoCapture(str(self.plates / (name + '.mkv')))
        if not capture.isOpened():
            raise FileNotFoundError(f'missing plate: {self.plates / (name + ".mkv")}')
        return capture

    def _image(self, relative):
        import cv2
        path = Path(relative)
        candidates = [path] if path.is_absolute() else [self.props.parent / path, PUBLIC / path]
        for candidate in candidates:
            if candidate.is_file():
                image = cv2.imread(str(candidate))
                if image is None:
                    raise ValueError(f'cannot read image: {candidate}')
                return image
        raise FileNotFoundError(f'image not found: {relative}')

    def _quad(self, scene: str):
        configured = ((self.data.get('fastComposite') or {}).get('quads') or {}).get(scene)
        if configured:
            if len(configured) != 4:
                raise ValueError(f'fastComposite.quads.{scene} must contain four points')
            return configured
        width, height = self.size
        box_width, box_height = 1280, 800
        x, y = (width - box_width) // 2, (height - box_height) // 2
        return [[x, y], [x + box_width, y], [x + box_width, y + box_height], [x, y + box_height]]

    def _encode(self, destination: Path, frames: int, frame_at) -> None:
        width, height = self.size
        with subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24',
                               '-s', f'{width}x{height}', '-r', str(self.fps), '-i', '-', '-an',
                               '-c:v', 'libx264', '-threads', str(self.threads), '-preset', 'veryfast',
                               '-crf', '14', '-pix_fmt', 'yuv420p', str(destination)],
                              stdin=subprocess.PIPE) as encoder:
            for index in range(frames):
                encoder.stdin.write(memoryview(frame_at(index)))
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError(f'encoding failed: {destination}')

    def render_scene(self, segment: Segment) -> Path:
        handler = scene_handler(segment.scene)
        destination = self.work / f'scene-{segment.scene}-{segment.start:05d}-{segment.end:05d}.mp4'
        captures = []
        if segment.scene == 'phone':
            capture = self._capture('phone')
            captures.append(capture)

            def frame_at(index):
                frame = capture.read()[1]
                if frame is None:
                    raise RuntimeError('Missing or incomplete plate: phone')
                return handler(frame, index, self.name)
        elif segment.scene == 'dashboard':
            black, white = self._capture('black'), self._capture('white')
            captures.extend([black, white])
            image = self._image(self.data['appScreenshots']['inbox'])
            dy = _pilot().alignment(image)

            def frame_at(index):
                first, second = black.read()[1], white.read()[1]
                if first is None or second is None:
                    raise RuntimeError('Missing or incomplete plate: dashboard')
                return handler(first, second, index, image, dy)
        else:
            assets = (self.data.get('prospect') or {}).get('assets') or {}
            source = assets.get('site_hero') or self.data.get('appScreenshots', {}).get('inbox')
            if not source:
                raise ValueError(f'scene {segment.scene!r} needs prospect.assets.site_hero or an inbox capture')
            image = self._image(source)
            quad = self._quad(segment.scene)

            def frame_at(index):
                return handler(image, quad, self.size)
        try:
            self._encode(destination, segment.frames, frame_at)
        finally:
            for capture in captures:
                capture.release()
        self.parts.append(destination)
        return destination

    def finish(self, output) -> Path:
        if not self.parts:
            raise ValueError('nothing to assemble')
        listing = self.work / 'parts.txt'
        listing.write_text(''.join(f"file '{part.name}'\n" for part in self.parts), encoding='utf-8')
        joined = self.work / 'joined.mp4'
        _run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listing,
              '-c', 'copy', joined])
        output = Path(output)
        output.parent.mkdir(parents=True, exist_ok=True)
        if self.master.is_file():
            _run(['ffmpeg', '-v', 'error', '-y', '-i', joined, '-i', self.master,
                  '-map', '0:v:0', '-map', '1:a?', '-c:v', 'copy', '-c:a', 'aac',
                  '-b:a', '256k', '-shortest', output])
        else:
            joined.replace(output)
        return output


LENS_KEYS = ('image', 'box', 'focus_from', 'focus_to', 'move', 'duration', 'at', 'pointer', 'accent')
PRINT_KEYS = ('image', 'x', 'y', 'w', 'h', 'angle', 'u', 'gray')


def load_scene_table(path, manifest):
    """Load the per-point fast-scene table and check it against the manifest.

    The table (fast-scenes.json) holds, per personalization point, the layers a
    handler must draw and the JSX-derived expressions for their parameters. It is
    data, never code: nothing here is evaluated.
    """
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    points = data.get('points') or {}
    spans = {str(point.id): (point.start, point.end) for point in manifest.points}
    problems = []
    for point_id, entry in points.items():
        if point_id not in spans:
            problems.append(f'point {point_id} is not in the manifest')
            continue
        span = entry.get('span')
        if not span or tuple(span) != spans[point_id]:
            problems.append(f'point {point_id} span {span} != manifest {list(spans[point_id])}')
        layers = entry.get('layers') or []
        if not layers:
            problems.append(f'point {point_id} has no layers')
        for index, layer in enumerate(layers):
            handler = layer.get('handler')
            if handler == 'lens':
                required = LENS_KEYS
            elif handler == 'print':
                required = PRINT_KEYS
            else:
                problems.append(f'point {point_id} layer {index}: unknown handler {handler!r}')
                continue
            missing = [key for key in required if key not in layer]
            if missing:
                problems.append(f'point {point_id} layer {index}: missing {missing}')
    if problems:
        raise ValueError('Scene table problems: ' + '; '.join(problems))
    return points


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--props', type=Path)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--mode', choices=('fast', 'remotion-fallback'), default='fast')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--master', type=Path, help='Full-length master video for master segments')
    parser.add_argument('--plates', type=Path, help='Directory holding phone/black/white plates')
    parser.add_argument('--allow-partial', action='store_true',
                        help='Render even when some personalization points are not covered (not for prospects)')
    args = parser.parse_args(argv)
    manifest = load_manifest(args.manifest)
    plan = plan_segments(manifest)
    if args.dry_run:
        print(format_plan(plan, manifest))
        return 0
    if not args.props or not args.out:
        parser.error('--props and --out are required unless --dry-run is set')
    if args.mode == 'remotion-fallback':
        _run([sys.executable, SCRIPTS / 'render_prospect.py', '--props', args.props,
              '--output', args.out])
        return 0
    if not args.master:
        parser.error('--master is required for fast mode')
    # A partial plan would silently ship a barely personalized video: the
    # unsupported points would show the master's generic content instead of the
    # prospect's. Refuse by default so the board falls back to Remotion.
    if plan.unsupported and not args.allow_partial:
        print('Fast render cannot cover every personalization point yet: '
              + ', '.join(str(point) for point in plan.unsupported)
              + '. Use the Remotion render, or pass --allow-partial on purpose.',
              file=sys.stderr)
        return 2
    work = args.out.parent / (args.out.stem + '-work')
    encoder = PilotEncoder(args.master, args.props, work, plates=args.plates)
    assemble_plan(plan, encoder)
    print(encoder.finish(args.out))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())



