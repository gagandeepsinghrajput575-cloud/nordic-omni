"""Render prepared prospects from a private shared folder."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path, PurePosixPath

ID = re.compile(r'[a-f0-9]{32}')
SLUG = re.compile(r'[a-z0-9-]{1,100}')
IMAGE = {'.png', '.jpeg', '.jpg', '.webp'}
SCREENS = {'today', 'inbox', 'aiAssistant', 'detail', 'setup', 'typed',
           'receptionistToggle', 'gbpUpload', 'draftQuoteVat', 'formalQuoteVat', 'review'}


def file_hash(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def save(path, value):
    pending = path.with_suffix('.tmp')
    pending.write_text(json.dumps(value), encoding='utf-8')
    pending.replace(path)


def safe_path(name):
    path = PurePosixPath(name)
    if (not path.parts or name != path.as_posix() or path.is_absolute() or '..' in path.parts
            or any(not re.fullmatch(r'[a-zA-Z0-9_.-]+', part) for part in path.parts)):
        raise ValueError('Invalid asset path')
    return path


def needed_files(source, slug):
    props = json.loads((source/'render_props.json').read_text(encoding='utf-8'))
    if props['prospect']['meta']['slug'] != slug or props['prospectBaseDir'] != 'prospect/' + slug:
        raise ValueError('Prospect identity mismatch')
    screens = props['appScreenshots']
    assets = props['prospect']['assets']
    photos = assets['photos']
    if set(screens) != SCREENS or len(photos) != 3:
        raise ValueError('Expected eleven app screenshots and three project photos')
    files = list(screens.values()) + [photo['file'] for photo in photos]
    files += [assets[key] for key in ('site_hero', 'site_contact') if assets.get(key)]
    captures = (props['prospect'].get('gbp') or {}).get('captures') or {}
    files += [f'prospect/{slug}/gbp_card_{language}.png' for language in ('da', 'en') if captures.get(language)]
    if not assets.get('site_hero') and not captures:
        raise ValueError('Missing website or Maps capture')
    result = {'render_props.json'}
    for name in files:
        path = safe_path(name)
        if path.parts[:2] != ('prospect', slug) or path.suffix.lower() not in IMAGE:
            raise ValueError('Unexpected prospect asset')
        result.add(PurePosixPath(*path.parts[2:]).as_posix())
    return result


def inventory(source, slug):
    files = {}
    for name in sorted(needed_files(source, slug)):
        path = source.joinpath(*safe_path(name).parts)
        if path.resolve() != path or not path.is_file() or not path.stat().st_size:
            raise ValueError('Missing, empty or redirected asset: ' + name)
        files[name] = file_hash(path)
    return files


def run_one(shared, kit, render=subprocess.run):
    for job in sorted((shared / 'requests').glob('*/ready.json')):
        if not ID.fullmatch(job.parent.name) or job.resolve() != job:
            continue
        result = shared / 'results' / job.parent.name
        try:
            result.mkdir(parents=True, exist_ok=False)
        except FileExistsError:
            continue
        status = result/'status.json'
        log_path = result/'render.log'
        save(status, {'state': 'rendering'})
        try:
            request = json.loads(job.read_text(encoding='utf-8'))
            slug = request['slug']
            caller = request.get('presenter','gagan')
            if caller not in ('gagan','tanishka'):
                raise ValueError('Unknown presenter')
            take = kit/f'takes/intro-{caller}.mov'
            if caller == 'gagan' and not take.exists():
                take = kit/'takes/intro.mov'
            expected = request['files']
            if not SLUG.fullmatch(slug) or request['id'] != job.parent.name:
                raise ValueError('Invalid job identity')
            source = job.parent/'prospect'
            if inventory(source, slug) != expected:
                raise ValueError('Input packet is incomplete or changed')
            video = kit/'loom-engine/video'
            with tempfile.TemporaryDirectory(prefix='worker-', dir=video/'out') as work:
                local = Path(work).resolve()
                stage = video/'public/prospect'/slug
                with tempfile.TemporaryDirectory(prefix='worker-input-', dir=stage.parent) as backup:
                    previous = Path(backup)/slug
                    if stage.exists():
                        stage.rename(previous)
                    try:
                        for name in expected:
                            dest = stage.joinpath(*safe_path(name).parts)
                            dest.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copyfile(source.joinpath(*safe_path(name).parts), dest)
                        if inventory(stage, slug) != expected:
                            raise ValueError('Input changed during transfer')
                        output = local/'video.mp4'
                        with log_path.open('w', encoding='utf-8') as log:
                            render([sys.executable, str(video/'scripts/render_prospect.py'),
                                    '--props', str(stage/'render_props.json'), '--output', str(output),
                                    '--caller', caller, '--intro', str(take), '--outro', str(kit/'takes/outro.mov')],
                                   cwd=video, check=True, stdout=log, stderr=subprocess.STDOUT, timeout=3600)
                        if not output.is_file() or not output.stat().st_size:
                            raise ValueError('Render exited without a new video')
                        pending = result/'render.partial'
                        shutil.copyfile(output, pending)
                        digest = file_hash(output)
                        if file_hash(pending) != digest:
                            raise ValueError('Returned video checksum mismatch')
                        pending.replace(result/'video.mp4')
                    finally:
                        if stage.exists():
                            shutil.rmtree(stage)
                        if previous.exists():
                            previous.rename(stage)
            info = {'state': 'ready', 'sha256': digest, 'id': job.parent.name, 'slug': slug}
        except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError) as error:
            info = {'state': 'failed', 'detail': type(error).__name__,
                    'id': job.parent.name}
            with log_path.open('a', encoding='utf-8') as log:
                print(f'Worker: {error}', file=log)
        save(status, info)
        return info
    return None


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('shared', type=Path)
    parser.add_argument('--watch', action='store_true')
    args = parser.parse_args()
    shared = args.shared.resolve()
    while True:
        try:
            info = run_one(shared, Path(__file__).resolve().parent)
            if info or not args.watch:
                print(info, flush=True)
        except OSError as error:
            print(f'Shared folder unavailable: {type(error).__name__}', flush=True)
            if not args.watch:
                raise
        if not args.watch:
            break
        time.sleep(5)
