"""Time one cold render and one render that reuses the shot cache."""
import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

KIT = Path(__file__).resolve().parent
VIDEO = KIT / 'loom-engine/video'
SCRIPTS = VIDEO / 'scripts'
CACHE = VIDEO / 'out/.shot-cache'


def cache_stats():
    files = [path for path in CACHE.glob('*') if path.is_file()] if CACHE.is_dir() else []
    return {'files': len(files), 'bytes': sum(path.stat().st_size for path in files)}


def machine():
    info = {'platform': platform.platform(), 'cpu_count': os.cpu_count(),
            'python': platform.python_version()}
    try:
        output = subprocess.check_output(
            ['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader'],
            text=True, timeout=10).strip()
        info['gpu'] = output.splitlines()[0] if output else ''
    except (OSError, subprocess.SubprocessError):
        info['gpu'] = ''
    return info


def check_inputs(slugs, takes):
    problems = []
    notes = []
    for take in takes:
        if not take.is_file():
            problems.append('missing camera take: ' + str(take))
    for slug in slugs:
        props = VIDEO / 'public/prospect' / slug / 'render_props.json'
        if not props.is_file():
            problems.append(f'missing prepared prospect: {props}')
    if not (VIDEO / 'node_modules').is_dir():
        notes.append('node_modules is missing. Run Setup.cmd before rendering.')
    if not (VIDEO / 'out/master/intro/body.mp4').is_file():
        problems.append('missing master body.mp4')
    for tool in ('node', 'ffmpeg', 'ffprobe'):
        if not shutil.which(tool):
            notes.append(tool + ' is not on PATH.')
    free = shutil.disk_usage(KIT).free / (1024 ** 3)
    if free < 10:
        notes.append(f'only {free:.1f} GB free on disk')
    return problems, notes


def render(slug, concurrency, image_format, gl, preview, suffix):
    props = VIDEO / 'public/prospect' / slug / 'render_props.json'
    output = VIDEO / 'out' / f'{slug}-bench-{suffix}.mp4'
    command = [sys.executable, str(SCRIPTS / 'render_prospect.py'),
               '--props', str(props), '--output', str(output),
               '--intro', str(KIT / 'takes/intro-gagan.mov'), '--outro', str(KIT / 'takes/outro.mov'),
               '--concurrency', str(concurrency), '--image-format', image_format]
    if gl:
        command += ['--gl', gl]
    if preview:
        command.append('--preview')
    print('$ ' + ' '.join(command), flush=True)
    started = time.perf_counter()
    result = subprocess.run(command, cwd=VIDEO)
    elapsed = time.perf_counter() - started
    if result.returncode:
        raise SystemExit(f'Render failed with exit code {result.returncode}.')
    size = output.stat().st_size if output.is_file() else 0
    return elapsed, output, size


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--slug', default='heide-aps', help='Prospect rendered first (cold cache)')
    parser.add_argument('--warm-slug', help='Second prospect. Defaults to the same slug (warm cache)')
    parser.add_argument('--concurrency', type=int, default=4)
    parser.add_argument('--image-format', choices=['png', 'jpeg'], default='jpeg')
    parser.add_argument('--gl', choices=['angle', 'egl', 'swiftshader', 'swangle', 'vulkan', 'angle-egl'])
    parser.add_argument('--preview', action='store_true', help='Render only the opening and first scenes')
    parser.add_argument('--fresh', action='store_true', help='Move the existing shot cache aside first')
    parser.add_argument('--check', action='store_true', help='Validate inputs and print the plan only')
    parser.add_argument('--report', type=Path, help='Report base path (default out/benchmark-<time>)')
    args = parser.parse_args()
    warm_slug = args.warm_slug or args.slug
    takes = (KIT / 'takes/intro-gagan.mov', KIT / 'takes/outro.mov')
    problems, notes = check_inputs([args.slug, warm_slug], takes)
    plan = {
        'cold': args.slug,
        'warm': warm_slug,
        'concurrency': max(1, min(args.concurrency, 8, os.cpu_count() or 4)),
        'image_format': args.image_format,
        'gl': args.gl or 'default',
        'preview': args.preview,
        'fresh': args.fresh,
        'cache': str(CACHE),
    }
    print(json.dumps({**plan, 'machine': machine()}, indent=2), flush=True)
    for note in notes:
        print('note: ' + note, flush=True)
    if problems:
        for problem in problems:
            print('problem: ' + problem, flush=True)
        raise SystemExit(1)
    if args.check:
        print('check ok', flush=True)
        return
    backup = None
    if args.fresh and CACHE.exists():
        backup = VIDEO / 'out' / f'.shot-cache-backup-{datetime.now():%Y%m%d-%H%M%S}'
        CACHE.rename(backup)
        print('Existing shot cache moved to ' + str(backup), flush=True)
    before = cache_stats()
    cold_seconds, cold_output, cold_size = render(
        args.slug, plan['concurrency'], args.image_format, args.gl, args.preview, 'cold')
    after_cold = cache_stats()
    warm_seconds, warm_output, warm_size = render(
        warm_slug, plan['concurrency'], args.image_format, args.gl, args.preview, 'warm')
    after_warm = cache_stats()
    speedup = cold_seconds / warm_seconds if warm_seconds else 0
    report = {
        'date': datetime.now().isoformat(timespec='seconds'),
        'machine': machine(),
        'plan': plan,
        'cache_backup': str(backup) if backup else '',
        'runs': [
            {'label': 'cold', 'slug': args.slug, 'seconds': round(cold_seconds, 1),
             'output': str(cold_output), 'bytes': cold_size,
             'cache_files': after_cold['files'], 'cache_bytes': after_cold['bytes']},
            {'label': 'warm', 'slug': warm_slug, 'seconds': round(warm_seconds, 1),
             'output': str(warm_output), 'bytes': warm_size,
             'cache_files': after_warm['files'], 'cache_bytes': after_warm['bytes']},
        ],
        'speedup': round(speedup, 2),
        'cache_before': before,
    }
    base = args.report or VIDEO / 'out' / f'benchmark-{datetime.now():%Y%m%d-%H%M%S}'
    base = Path(base)
    base.parent.mkdir(parents=True, exist_ok=True)
    (base.with_suffix('.json')).write_text(json.dumps(report, indent=2), encoding='utf-8')
    lines = [
        '# Render benchmark', '',
        f"- Date: {report['date']}",
        f"- Machine: {report['machine']['platform']} · {report['machine']['cpu_count']} CPUs"
        + (f" · {report['machine']['gpu']}" if report['machine'].get('gpu') else ''),
        f"- Settings: {plan['concurrency']} tabs · {plan['image_format']} · gl={plan['gl']}"
        + (' · preview' if plan['preview'] else ''),
        f"- Cold: {args.slug} in {cold_seconds:.1f}s",
        f"- Warm: {warm_slug} in {warm_seconds:.1f}s",
        f"- Speedup: {speedup:.2f}x",
        f"- Shot cache: {after_warm['files']} files, {after_warm['bytes'] / (1024 ** 2):.0f} MB",
    ]
    if backup:
        lines.append(f'- Previous cache moved to: {backup}')
    (base.with_suffix('.md')).write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines), flush=True)
    print('\nReports: ' + str(base.with_suffix('.md')) + ' and ' + str(base.with_suffix('.json')), flush=True)


if __name__ == '__main__':
    main()
