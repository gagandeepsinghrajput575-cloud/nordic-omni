"""Prepend Tanishka's Dec 15 take to a matching prospect master.
python3 loom_intro.py --clip take.mov --prospect path/to/slug --master body.mp4 --out full.mp4
Optional --gbp verified.png. Requires ffmpeg, ffprobe, numpy, opencv-python and Pillow.
Use website_home.png or site_hero.png, and pass --gbp explicitly for folders without render_props.json.
"""
import argparse
import shutil
import os
from functools import lru_cache
from pathlib import Path
import subprocess
import tempfile
import json
import cv2 as cv
import numpy as np
from render_fonts import bold_caption_font
from PIL import Image, ImageDraw

FPS = 30
FRAMES = 306
START = 4.2
DURATION = FRAMES / FPS
CAPTIONS = [
    (.12, 'Hi, Tanishka here.'),
    (1.81, 'So this was the video'),
    (2.78, 'Gagan was talking about earlier.'),
    (4.84, 'We’ve looked into your current setup'),
    (6.35, 'and put something together'),
    (7.78, 'especially for you.'),
    (9.00, 'Let’s take a quick look.'),
    (10.04, ''),
]


# The caller changes. Both takes feature Tanishka on camera.
TAKES = {
    'gagan': (START, 124, 4.3, CAPTIONS),
    'tanishka': (1.6, 204, 2.7, [
        (.18, 'Hi, Tanishka here.'), (1.84, 'So this is the video'),
        (2.82, 'I was talking about earlier.'), (4.65, 'We have looked into your current setup'),
        (6.22, 'and put something together'), (7.51, 'especially for you.'),
        (8.69, 'So let’s take a quick look.'), (9.98, ''),
    ]),
}


def check_take(path, caller):
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',path]))
    video=next(v for v in info['streams'] if v['codec_type']=='video')
    duration=float(video['duration'])
    if not TAKES[caller][0]+DURATION <= duration < 60 or video['height'] != 1080 or video['width'] < 1080+TAKES[caller][1]:
        raise ValueError('Expected the original short camera recording, not a finished movie or cropped opening.')
    if not any(v['codec_type']=='audio' for v in info['streams']):
        raise ValueError('Opening requires camera audio')


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', *map(str, args)], check=True)


def ease(t, start, length):
    x = min(1, max(0, (t - start) / length))
    return x*x*(3-2*x)


def load_image(path):
    image = cv.imread(str(path))
    if image is None:
        raise ValueError(f'Cannot read {path}')
    return image


@lru_cache(None)
def caption(text):
    font = bold_caption_font(49)
    left, top, right, bottom = font.getbbox(text)
    patch = Image.new('RGBA', (right-left+60, 88))
    draw = ImageDraw.Draw(patch)
    draw.rounded_rectangle((0, 0, patch.width-1, 87), radius=18, fill='#101113f5')
    draw.text((30-left, (88-bottom-top)//2), text, font=font, fill='white')
    pixels = np.asarray(patch)
    return pixels[:, :, 2::-1], pixels[:, :, 3:] / 255.0


def render_frames(site, profile, faces, first, captions=CAPTIONS):
    mask = np.zeros((300, 300), np.uint8)
    cv.circle(mask, (150, 150), 150, 255, -1, cv.LINE_AA)
    if profile is not None:
        ph, pw = profile.shape[:2]
        # Keep the entire listing clear of the presenter and captions.
        ratio = min(1460 / pw, 842 / ph)
        card = cv.resize(profile, (round(pw*ratio), round(ph*ratio)), interpolation=cv.INTER_LANCZOS4)
        ch, cw = card.shape[:2]
    for i, face in enumerate(faces):
        t = i / FPS
        h, w = site.shape[:2]
        zoom = 1 + .057 * ease(t, 0, 4.85) + .06 * ease(t, 4.85, 4.9)
        scale = max(1920/w, 1080/(h*.92)) * zoom
        # Anchor the logo while keeping the footer and cookie bar below the crop.
        matrix = np.float64([[scale, 0, (1920-w*scale)*.27], [0, scale, 0]])
        frame = cv.warpAffine(site, matrix, (1920, 1080), flags=cv.INTER_LINEAR)
        if profile is not None and 4.44 < t < 8.92:
            reveal = (1 - (1 - min(1, (t-4.44)/.64))**4) * (1-ease(t, 8.49, .43))
            dim = cv.convertScaleAbs(frame, alpha=.32)
            x = 1920-cw-72
            y = 54 + round((1-reveal)*55)
            dim[y:y+ch, x:x+cw] = card
            cv.rectangle(dim, (x-2, y-2), (x+cw+1, y+ch+1), (238, 242, 245), 3, cv.LINE_AA)
            frame = cv.addWeighted(frame, 1-reveal, dim, reveal, 0)
        cv.circle(frame, (198, 871), 155, (235, 245, 248), -1, cv.LINE_AA)
        cv.copyTo(face, mask, frame[721:1021, 48:348])
        line = next((txt for at, txt in reversed(captions) if t >= at), '')
        if line:
            letters, alpha = caption(line)
            width = letters.shape[1]
            x = 960 - width//2
            region = frame[926:1014, x:x+width]
            region[:] = region * (1-alpha) + letters * alpha
        blend = ease(t, 9.96, .24)
        if blend:
            frame = cv.addWeighted(frame, 1-blend, first, blend, 0)
        yield frame


def intro_assets(folder, prospect):
    """Only use files declared by this run. An absent capture says nothing about listing ownership."""
    assets = prospect['assets']
    captures = (prospect.get('gbp') or {}).get('captures') or {}

    def usable(name):
        file = folder / name
        if not file.is_file() or not file.resolve().is_relative_to(folder.resolve()):
            return None
        try:
            with Image.open(file) as image:
                image.verify()
            return file
        except (OSError, ValueError, SyntaxError):
            return None

    site = usable(Path(assets['site_hero']).name) if assets.get('site_hero') else None
    card = next((file for lang in ('da', 'en') if captures.get(lang)
                 and (file := usable(f'gbp_card_{lang}.png'))), None)
    if site and card:
        return 'website + Google profile', site, card
    if site:
        contact = usable('site_contact.png') if assets.get('site_contact') else None
        return ('website + contact page' if contact else 'website only'), site, contact
    if card:
        return 'Google profile only', card, None
    raise ValueError('No usable company screenshot. Supply a website or a verified profile capture.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ('clip', 'prospect', 'master', 'out'):
        parser.add_argument('--'+field, type=Path, required=True)
    parser.add_argument('--gbp', type=Path)
    parser.add_argument('--manifest', type=Path)
    parser.add_argument('--caller', choices=TAKES, default='gagan')
    parser.add_argument('--cache-video', type=Path)
    args = parser.parse_args()
    check_take(args.clip, args.caller)
    start, crop, gain, captions = TAKES[args.caller]
    if args.out.resolve() in {args.master.resolve(), args.clip.resolve()}:
        parser.error('Choose a separate output path.')
    manifest = args.manifest or args.prospect / 'render_props.json'
    if args.manifest and (not manifest.is_file() or manifest.resolve().parent != args.prospect.resolve()):
        parser.error('Use the current prospect manifest.')
    if manifest.is_file() and not args.gbp:
        mode, site_file, card = intro_assets(args.prospect, json.loads(manifest.read_text(encoding='utf-8'))['prospect'])
        print('Intro:', mode)
    else:
        site_file = args.prospect / 'website_home.png'
        if not site_file.exists():
            site_file = args.prospect / 'site_hero.png'
        # Standalone folders have no capture manifest. Only trust an explicit card.
        card = args.gbp
    profile = load_image(card) if card else None
    if site_file.exists():
        site = load_image(site_file)
    elif profile is not None:
        site = profile
        profile = None
    else:
        parser.error('A website or Google profile screenshot is required.')
    info = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams',
                      '-of', 'json', args.master]))['streams']
    video = next(stream for stream in info if stream['codec_type'] == 'video')
    if (video['width'], video['height'], video['r_frame_rate'], video['codec_name']) != (1920,1080,'30/1','h264'):
        parser.error('Use the 1080p30 H.264 body for this prospect.')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as folder:
        tmp = Path(folder).resolve()
        if args.cache_video and args.cache_video.is_file():
            shutil.copyfile(args.cache_video, tmp/'intro.mp4')
        else:
            ffmpeg('-ss', start, '-i', args.clip, '-vf', f'fps=30,crop=1080:1080:{crop}:0,scale=300:300',
                   '-frames:v', FRAMES, '-pix_fmt', 'bgr24', '-f', 'rawvideo', tmp/'face.raw')
            faces = np.memmap(tmp/'face.raw', mode='r', dtype=np.uint8, shape=(FRAMES,300,300,3))
            ffmpeg('-i', args.master, '-frames:v', 1, tmp/'start.png')
            first = load_image(tmp/'start.png')
            cv.setNumThreads(2)
            with subprocess.Popen(['ffmpeg','-v','error','-f','rawvideo','-pix_fmt','bgr24',
                    '-s','1920x1080','-r','30','-i','-','-an','-c:v','libx264','-threads','2','-preset','veryfast',
                    '-crf','14','-pix_fmt','yuvj420p','-colorspace','bt470bg','-video_track_timescale',
                    video['time_base'].split('/')[1],tmp/'intro.mp4'],stdin=subprocess.PIPE) as encoder:
                for frame in render_frames(site, profile, faces, first, captions):
                    encoder.stdin.write(frame.tobytes())
                encoder.stdin.close()
                if encoder.wait():
                    raise RuntimeError('Intro encode failed')
            # Windows cannot remove the temp dir while this mapping is open.
            faces._mmap.close()
            del faces
            if args.cache_video:
                args.cache_video.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(dir=args.cache_video.parent, delete=False) as stage:
                    with (tmp/'intro.mp4').open('rb') as source:
                        shutil.copyfileobj(source, stage)
                Path(stage.name).replace(args.cache_video)
        try:
            os.link(args.master.resolve(), tmp/'body.mp4')
        except OSError:
            shutil.copyfile(args.master, tmp/'body.mp4')
        (tmp/'clips.txt').write_text("file 'intro.mp4'\nduration 10.2\nfile 'body.mp4'\n")
        bed = Path(__file__).resolve().parents[1]/'public/audio/calm_documentary_bed.wav'
        mix = (
            '[1:a]aresample=48000:first_pts=0,highpass=f=65,pan=stereo|c0=c0|c1=c0,'
            f'acompressor=threshold=0.1:ratio=2:attack=8:release=130,volume={gain}dB,'
            'afade=t=in:d=0.06,afade=t=out:st=10.05:d=0.15[voice];'
            '[2:a]volume=0.5,afade=t=in:d=0.4,afade=t=out:st=9.4:d=0.8[bed];'
            '[voice][bed]amix=inputs=2:normalize=0,apad,atrim=end_sample=489600,asetpts=N/SR/TB[intro];'
            '[intro][3:a]concat=n=2:v=0:a=1[a]'
        )
        ffmpeg('-f','concat','-safe','0','-i',tmp/'clips.txt','-ss',start,'-t',DURATION,'-i',args.clip,
               '-t',DURATION,'-i',bed,'-i',args.master,'-filter_complex',mix,'-map','0:v','-map','[a]',
               '-c:v','copy','-c:a','aac','-b:a','256k','-movflags','+faststart',tmp/'full.mp4')
        (tmp/'full.mp4').replace(args.out)


if __name__ == '__main__':
    main()
