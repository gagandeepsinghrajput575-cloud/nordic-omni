"""Scalix outreach renderer. See web/docs/sms.md for input and demo access requirements."""
import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from PIL import Image
import tempfile
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
VIDEO = SCRIPTS.parent
SCRAPER = VIDEO.parent / 'scraper'
PUBLIC = VIDEO / 'public'
sys.path.insert(0, str(SCRAPER))
from scrape_prospect import slugify_danish
from loom_intro import TAKES, check_take, CAPTIONS, DURATION, FPS, FRAMES, START, ffmpeg, intro_assets

# Exclusive end frame and exact dependencies, in body time (intro adds 306 frames).
# Overlapping transitions deliberately include both inputs.
CUTS = [
    (209,'name'), (219,'name p0 p1'), (704,'p0 p1 p2'), (855,''),
    (1143,'inbox'), (1311,''), (1428,'p1'), (2509,''), (2757,'p1'),
    (3278,''), (3433,'inbox'), (3553,'detail'), (3779,'receptionistToggle'),
    (3885,'today'), (4256,''), (4568,'gbpUpload'), (4619,'draftQuoteVat'),
    (4812,'formalQuoteVat'), (5205,'p0 p1 p2'), (5372,'gbpUpload p0 p1 p2'),
    (5510,'review'), (5715,'p0 p1 p2'), (6507,''), (6691,'aiAssistant'),
    (6800,'site'), (7094,'setup'), (7251,'typed'), (7520,''), (7665,'aiAssistant'),
    (7811,''), (7995,'aiAssistant'),
]
CACHE = VIDEO/'out/.shot-cache'
REMOTION_CLI = VIDEO/'node_modules/@remotion/cli/remotion-cli.js'
PRIVATE = {'receptionistToggle', 'gbpUpload', 'draftQuoteVat', 'formalQuoteVat', 'review'}


def fingerprint(path):
    with path.open('rb') as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024*1024), b''):
            digest.update(block)
        return digest.hexdigest()


def dependencies(data, master):
    assets = data['prospect']['assets']
    values = {'name': data['prospect']['company']['name'], 'master': fingerprint(master)}
    for key, path in data['appScreenshots'].items():
        values[key] = fingerprint(PUBLIC/path)
    values['site'] = fingerprint(PUBLIC/assets['site_hero']) if assets.get('site_hero') else values.get('setup')
    for i in range(3):
        values[f'p{i}'] = fingerprint(PUBLIC/assets['photos'][i]['file']) if i < len(assets['photos']) else None
    files = [VIDEO/'src'/name for name in ('Opening.tsx','Continuation.tsx','PrintKit.tsx','timeline/wordSync.ts')]
    files += [PUBLIC/'english.json', PUBLIC/'timeline_words.json']
    for folder in ('master','opening'):
        files.extend(sorted(p for p in (PUBLIC/folder).rglob('*') if p.is_file()))
    values['style'] = [data.get('showSubtitles'), [(p.name, fingerprint(p)) for p in files]]
    return values


def shot_key(start, end, keys, values):
    inputs = [values[k] for k in (['style'] + keys.split() if keys else ['master'])]
    return CACHE/f'{start}-{end}-{hashlib.sha256(json.dumps(inputs).encode()).hexdigest()}.mp4'


def link_or_copy(source, dest):
    try:
        os.link(source, dest)
    except OSError:
        shutil.copyfile(source, dest)


def intro_signature(inputs):
    """Stable hash over every input that can change the rendered intro."""
    return hashlib.sha256(json.dumps(inputs, sort_keys=True, default=str).encode()).hexdigest()


def intro_cache_hit(cache_dir, signature):
    """Return the cached intro for this signature, or None.

    An empty or truncated file is a miss: a cache that accepts one would ship
    a broken opening.
    """
    path = Path(cache_dir)/f'intro-{signature}.mp4'
    return path if path.is_file() and path.stat().st_size > 0 else None


def intro_inputs(clip, site, card, master, caller='gagan'):
    """Every input loom_intro.py reads: the take, overlays, captions, timing,
    its own code, the caption font, the bed and the body it extends."""
    return {
        'clip': fingerprint(clip),
        'site': fingerprint(site) if site else None,
        'card': fingerprint(card) if card else None,
        'caller': caller, 'take': TAKES[caller],
        'opening': {'start': START, 'frames': FRAMES, 'fps': FPS, 'duration': DURATION},
        'script': fingerprint(SCRIPTS/'loom_intro.py'),
        'fonts': fingerprint(SCRIPTS/'render_fonts.py'),
        'font_override': os.environ.get('LOOM_CAPTION_FONT'),
        'bed': fingerprint(PUBLIC/'audio/calm_documentary_bed.wav'),
        'first_frame': hashlib.sha256(subprocess.check_output(['ffmpeg','-v','error','-i',master,
            '-frames:v','1','-f','image2pipe','-c:v','png','-'])).hexdigest(),
        'timebase': subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0',
            '-show_entries','stream=time_base','-of','csv=p=0',master],text=True).strip(),
    }


def save_shot(scene, target, count):
    actual = subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0',
        '-show_entries','stream=nb_frames','-of','csv=p=0',scene])
    if int(actual) != count:
        raise RuntimeError(f'Incomplete shot: {scene}')
    if not target.exists():
        link_or_copy(scene, target)


def run(*args):
    subprocess.run(list(map(str, args)), cwd=VIDEO, check=True)


def recording(path, pattern):
    if path:
        return path.resolve(strict=True)
    matches = list((Path.home() / 'Downloads').glob(pattern))
    if len(matches) != 1:
        raise ValueError(f'Specify the camera take explicitly. Found {len(matches)} for {pattern}')
    return matches[0]


def prepare(args):
    if args.props:
        return args.props.resolve(strict=True)
    if args.bundle:
        bundle = args.bundle.resolve(strict=True)
    else:
        if not args.website and not args.gbp:
            raise ValueError('Supply --website and/or --gbp.')
        root = SCRAPER / 'out'
        options = []
        for key in ('website', 'gbp', 'city', 'trade'):
            value = getattr(args, key)
            if value:
                options.extend(['--' + key, value])
        run(sys.executable, SCRAPER/'scrape_prospect.py', '--name', args.name, *options,
            '--gbp-lang', 'da', '--out', root, '--profile-dir', VIDEO/'out/.maps-profile')
        bundle = root / slugify_danish(args.name) / 'prospect_bundle.json'
    data = json.loads(bundle.read_text(encoding='utf-8'))
    slug = data['meta']['slug']
    if not data['assets'].get('site_hero') and (args.no_gbp or not data.get('gbp', {}).get('captures')):
        raise ValueError('No usable website or profile capture. Check the links and network or supply saved assets.')
    run(sys.executable, SCRIPTS/'customize_prospect_ui.py', '--bundle', bundle,
        *(['--no-gbp'] if args.no_gbp else []), *(['--preview'] if args.preview else []))
    return PUBLIC/('prospect-preview' if args.preview else 'prospect')/slug/'render_props.json'


def browser_for_render(work):
    override = os.getenv('LOOM_BROWSER')
    if override:
        return override
    from playwright.sync_api import sync_playwright
    with sync_playwright() as playwright:
        binary = Path(playwright.chromium.executable_path)
    if os.name == 'nt':
        return str(binary) if binary.is_file() else None
    version = next((part.name.split('-')[-1] for part in binary.parents
                    if part.name.startswith('chromium-')), None)
    if version:
        root = next(part.parent for part in binary.parents if part.name == 'chromium-' + version)
        shell = next((root / ('chromium_headless_shell-' + version)).glob('*/chrome-headless-shell'), None)
        if shell:
            wrapper = work / 'loom-browser'
            wrapper.write_text('#!/bin/sh\nexec ' + shlex.quote(str(shell)) +
                               ' --single-process --disable-gpu "$@"\n')
            wrapper.chmod(0o700)
            return str(wrapper)
    return str(binary) if binary.exists() else None


def encode_options(settings=None):
    """Encoder flags for a Remotion render.

    Hardware (NVENC) encoding moves the h264 encode off the CPU, but it is
    incompatible with crf: Remotion falls back to software whenever a crf is
    set. 'if-possible' therefore keeps working on machines without an NVIDIA
    encoder, and quality is controlled with the bitrate instead.
    """
    settings = settings or {}
    hardware = str(settings.get('hardware_acceleration')
                   or os.environ.get('LOOM_HW_ACCEL') or 'if-possible').strip().lower()
    if hardware in ('if-possible', 'required'):
        bitrate = str(settings.get('video_bitrate') or os.environ.get('LOOM_VIDEO_BITRATE') or '8M')
        return ['--hardware-acceleration=' + hardware, '--video-bitrate=' + bitrate]
    return ['--x264-preset=veryfast', '--crf=16']


def render_scene(props, start, end, dest, settings=None):
    composition = 'Opening' if start < 1143 else 'Continuation'
    browser = browser_for_render(dest.parent)
    options = ['--browser-executable=' + browser] if browser else []
    settings = settings or {}
    options.append('--concurrency=' + str(settings.get('concurrency') or 1))
    if settings.get('gl'):
        options.append('--gl=' + str(settings['gl']))
    if settings.get('image_format'):
        options.append('--image-format=' + str(settings['image_format']))
    run('node', REMOTION_CLI, 'render', 'src/'+composition+'.tsx', composition,
        dest, f'--props={props}', f'--frames={start}-{end-1}', '--offthreadvideo-cache-size-in-bytes=134217728',
        '--muted', *encode_options(settings), '--jpeg-quality=96', '--overwrite', *options)


def make_outro(work, setup, take, last_scene, field_y):
    ffmpeg('-ss', '3.766667', '-i', take, '-vf', 'fps=30,crop=1080:1080:188:0,scale=300:300',
           '-frames:v', 891, '-pix_fmt', 'bgr24', '-f', 'rawvideo', work/'face.raw')
    ffmpeg('-i', last_scene, '-vf', 'trim=start_frame=169', '-frames:v', 15,
           '-pix_fmt', 'bgr24', '-f', 'rawvideo', work/'old.raw')
    with subprocess.Popen([sys.executable, SCRIPTS/'loom_outro.py', setup.parent, work,
                           str(field_y)], stdout=subprocess.PIPE) as frames:
        subprocess.run(['ffmpeg','-v','error','-f','rawvideo','-pix_fmt','bgr24','-s','1920x1080',
                        '-r','30','-i','-','-an','-c:v','libx264','-threads','2','-preset','veryfast',
                        '-crf','15','-pix_fmt','yuvj420p','-colorspace','bt470bg',work/'outro.mp4'],
                       stdin=frames.stdout, check=True)
        if frames.wait():
            raise RuntimeError('Outro render failed')


def assemble(work, props, master, outro_take, field_y, preview, settings=None):
    entries = []
    cursor = 0
    CACHE.mkdir(exist_ok=True)
    values = dependencies(json.loads(props.read_text(encoding='utf-8')), master)
    for end, keys in CUTS:
        start = cursor
        scene = work/f'scene-{start}.mp4'
        target = shot_key(start, end, keys, values)
        print('Reuse' if target.exists() else 'Build', start, end, keys or 'shared', flush=True)
        if target.exists():
            link_or_copy(target, scene)
        else:
            if keys:
                render_scene(props, start, end, scene, settings)
            else:
                ffmpeg('-ss', start/30, '-i', master, '-frames:v', end-start, '-an',
                       '-c:v', 'libx264', '-threads', 2, '-preset', 'veryfast', '-crf', 15,
                       '-pix_fmt', 'yuvj420p', '-colorspace', 'bt470bg', scene)
            save_shot(scene, target, end-start)
        if end == 7995:
            # The crossfade uses the last assistant frames and the closing take.
            signature = [target.name, field_y, values['setup'], values['formalQuoteVat'],
                         fingerprint(outro_take), fingerprint(SCRIPTS/'loom_outro.py')]
            key = hashlib.sha256(json.dumps(signature).encode()).hexdigest()
            closing = CACHE/f'outro-{key}.mp4'
            transition = CACHE/f'transition-{target.name}'
            if closing.exists():
                link_or_copy(closing, work/'outro.mp4')
            else:
                make_outro(work, PUBLIC / json.loads(props.read_text(encoding='utf-8'))['appScreenshots']['setup'],
                           outro_take, scene, field_y)
                save_shot(work/'outro.mp4', closing, 891)
            if transition.exists():
                link_or_copy(transition, work/'transition.mp4')
            else:
                ffmpeg('-i', scene, '-frames:v', 169, '-an', '-c:v', 'libx264', '-threads', 2,
                       '-crf', 15, '-pix_fmt', 'yuvj420p', work/'transition.mp4')
                save_shot(work/'transition.mp4', transition, 169)
            entries.extend(["file 'transition.mp4'", "file 'outro.mp4'"])
        else:
            entries.append(f"file '{scene.name}'")
        cursor = end
        if preview and end == 704:
            break
    (work/'parts.txt').write_text('\n'.join(entries)+'\n')
    frames = 704 if preview else 8871
    ffmpeg('-f','concat','-safe',0,'-i',work/'parts.txt','-i',master,'-map','0:v','-map','1:a',
           '-c','copy','-t', frames/30, work/'body.mp4')
    return frames


def stage_legacy_ui(props, data, work):
    """Mask the retired contact control on older 2x assistant captures only."""
    if 'chatFieldY' in data:
        return props
    for key in ('aiAssistant','formalQuoteVat'):
        source = PUBLIC / data['appScreenshots'][key]
        (work / source.name).write_bytes(source.read_bytes())
    for key in ('setup', 'typed'):
        source = PUBLIC / data['appScreenshots'][key]
        with Image.open(source) as image:
            if image.size != (2880, 1800):
                raise ValueError('Recapture the legacy assistant UI at 2x.')
            image.paste(image.getpixel((2190, 1520)), (2230, 1490, 2440, 1560))
            target = work / source.name
            image.save(target)
            data['appScreenshots'][key] = target.relative_to(PUBLIC).as_posix()
    staged = work/'render_props.json'
    staged.write_text(json.dumps(data))
    return staged


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--name')
    inputs.add_argument('--bundle', type=Path)
    inputs.add_argument('--props', type=Path)
    for option in ('website','gbp','city','trade'):
        parser.add_argument('--'+option)
    parser.add_argument('--no-gbp', action='store_true', help='Website-only render from a website or source bundle')
    parser.add_argument('--intro', type=Path)
    parser.add_argument('--caller', choices=TAKES, default='gagan')
    parser.add_argument('--outro', type=Path)
    parser.add_argument('--output', type=Path, help='Optional destination MP4')
    parser.add_argument('--preview', action='store_true', help='Render the intro and first two photo scenes')
    parser.add_argument('--concurrency', type=int, default=1, help='Parallel Chrome tabs for scene rendering')
    parser.add_argument('--gl', choices=['angle','egl','swiftshader','swangle','vulkan','angle-egl'],
                        help='Chromium GL backend. angle uses the GPU when available.')
    parser.add_argument('--image-format', choices=['png','jpeg'], default='png',
                        help='Frame capture format. jpeg is faster, png is lossless.')
    os.environ.setdefault('LOOM_SINGLE','1')
    args = parser.parse_args()
    if args.no_gbp and (args.gbp or args.props):
        parser.error('Use --no-gbp with --website or --bundle so photo sources can be checked.')
    for tool in ('ffmpeg', 'ffprobe', 'node'):
        if not shutil.which(tool):
            parser.error(f'{tool} must be available on PATH')
    intro = recording(args.intro, 'TANISHKA.mov' if args.caller == 'tanishka' else 'Movie*15-12-26*5.53*3.mov')
    check_take(intro, args.caller)
    outro = None if args.preview else recording(args.outro, 'Movie*15-12-26*1.56*2.mov')
    master = VIDEO/'out/master/intro/body.mp4'
    for dep in (master, PUBLIC/'audio/calm_documentary_bed.wav', REMOTION_CLI):
        if not dep.is_file():
            parser.error(f'Missing render dependency: {dep}')
    if not args.preview and not args.props:
        keys = ('LOOM_EMAIL','LOOM_PASSWORD','LOOM_LEAD','LOOM_OFFER_PATH','LOOM_REVIEW_PATH')
        missing = [key for key in keys if not os.getenv(key)]
        if missing:
            parser.error(f'Missing demo configuration: {", ".join(missing)}. Use --preview or saved --props.')
    props = prepare(args)
    data = json.loads(props.read_text(encoding='utf-8'))
    slug = data['prospect']['meta']['slug']
    allowed = [PUBLIC/'prospect'/slug]
    if args.preview:
        allowed.append(PUBLIC/'prospect-preview'/slug)
    if not re.fullmatch('[a-z0-9-]+',slug) or props.parent not in allowed:
        parser.error('Use render_props.json in the matching public/prospect/<slug> directory.')
    required = {'inbox'} if args.preview else PRIVATE | {'today','inbox','aiAssistant','detail','setup','typed'}
    missing = sorted(required - set(data['appScreenshots']))
    if missing:
        parser.error(f'Missing demo captures: {missing}. Configure local demo access or use --preview.')
    try:
        mode, site_file, card = intro_assets(props.parent, data['prospect'])
    except ValueError as error:
        parser.error(str(error))
    print('Personalization:', mode, flush=True)
    assets = data['prospect']['assets']
    paths = [item['file'] for item in assets['photos']] + list(data['appScreenshots'].values())
    if assets.get('site_hero'):
        paths.append(assets['site_hero'])
    for path in paths:
        file = (PUBLIC/path).resolve()
        if not file.is_relative_to(props.parent) or not file.is_file():
            parser.error(f'Missing or mismatched asset: {path}')
    if data.get('prospectBaseDir') != props.parent.relative_to(PUBLIC).as_posix():
        parser.error('Mismatch between asset folder and prospect')
    output = args.output.resolve() if args.output else VIDEO/'out'/(slug + ('-preview.mp4' if args.preview else '.mp4'))
    if output.suffix.lower() != '.mp4':
        parser.error('Output must end in .mp4')
    output.parent.mkdir(parents=True, exist_ok=True)
    (VIDEO/'out').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        work = Path(temp)
        with tempfile.TemporaryDirectory(dir=PUBLIC, prefix='capture-') as stage:
            render_props = props if args.preview else stage_legacy_ui(props, data, Path(stage))
            frames = assemble(work, render_props, master, outro, data.get('chatFieldY',313), args.preview,
                              {'concurrency':args.concurrency,'gl':args.gl,'image_format':args.image_format})
        signature = intro_signature(intro_inputs(intro, site_file, card, work/'body.mp4',args.caller))
        run(sys.executable, SCRIPTS/'loom_intro.py', '--clip', intro, '--prospect', props.parent, '--manifest', props,
            '--master', work/'body.mp4', '--out', work/'final.mp4', '--caller',args.caller,
            '--cache-video',CACHE/f'opening-{signature}.mp4')
        info = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams',
                          '-of','json',work/'final.mp4']))['streams']
        video = next(s for s in info if s['codec_type']=='video')
        audio = next(s for s in info if s['codec_type']=='audio')
        if ((video['width'],video['height']) != (1920,1080) or int(video['nb_frames']) != frames+306 or video['r_frame_rate'] != '30/1'
                or abs(float(audio['duration']) - (frames+306)/30) > .05):
            raise RuntimeError('Frame count or audio duration mismatch')
        (work/'final.mp4').replace(output)
    print(output)


if __name__ == '__main__':
    main()
