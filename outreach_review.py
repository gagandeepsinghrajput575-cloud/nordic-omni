"""Local review UI for run_outreach.py. Does not dispatch messages."""
import hashlib
import html
import json
import re
import secrets
import os
import shutil
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

VIDEO = Path(__file__).resolve().parent / 'loom-engine/video'
OUT = VIDEO / 'out'
JOBS = OUT / 'outreach'
sys.path.insert(0, str(VIDEO.parent/'windows-kit'))
from worker import inventory
TOKEN = secrets.token_urlsafe(32)
SLUG = re.compile(r'[a-z0-9-]+')
SHARED = Path(os.environ['OUTREACH_SHARED']).expanduser().resolve() if os.getenv('OUTREACH_SHARED') else None
STAGES = ('assets', 'demo', 'screens', 'film', 'publication', 'conversation', 'sms')
LABELS = ('Source assets', 'Demo setup', 'App capture', 'Video render', 'Published link', 'Voice and chat', 'SMS draft')


def load(path):
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def transfer(slug):
    if not SHARED or not SLUG.fullmatch(slug):
        return {}, None
    job = load(JOBS/slug/'transfer.json')
    request_id = job.get('id', '')
    if not isinstance(request_id, str) or not re.fullmatch(r'[a-f0-9]{32}', request_id):
        return {}, None
    folder = SHARED/'results'/request_id
    result = load(folder/'status.json')
    if result.get('state') == 'ready' and (result.get('id') != request_id or result.get('slug') != slug):
        result = {'state': 'failed'}
    return {**job, 'state': result.get('state', 'queued')}, folder


def media(slug, name):
    if not SLUG.fullmatch(slug):
        return None
    paths = {
        'assets': JOBS / slug / 'assets.jpg',
        'screens': JOBS / slug / 'screens.jpg',
        'film': JOBS / slug / 'film.jpg',
        'website': VIDEO / 'public/prospect' / slug / 'website_home.png',
        'video': OUT / (slug + '.mp4'),
    }
    data, result = transfer(slug)
    if name == 'video' and result:
        if data.get('state') != 'ready':
            return None
        paths['video'] = result/'video.mp4'
    path = paths.get(name)
    if path and path.resolve() == path and path.is_file():
        return path
    return None


def snapshot(slug, job, state):
    draft = state.get('sms')
    if not isinstance(draft, dict) or not all(state.get('steps', {}).get(s) == 'passed' for s in STAGES):
        return None
    if not job.get('link') or not job.get('phone') or state.get('link') != job['link']:
        return None
    if draft.get('recipient') != job['phone'] or not isinstance(draft.get('body'), str) or job['link'] not in draft['body']:
        return None
    video = media(slug, 'video')
    if not video or not state.get('movie'):
        return None
    with video.open('rb') as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != state['movie']:
        return None
    # Recheck the bundle so a changed draft or identity cannot inherit approval.
    payload = {'company': job['company'], 'link': job['link'], 'draft': draft, 'video_sha256': digest.hexdigest()}
    return payload, hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def esc(value):
    return html.escape(str(value), quote=True)


class Review(BaseHTTPRequestHandler):
    def safe_host(self):
        return self.headers.get('Host') in {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}

    def page(self, slug):
        leads = sorted(p.parent.name for p in JOBS.glob('*/job.json') if SLUG.fullmatch(p.parent.name))
        if 'heide-aps' not in leads and media('heide-aps', 'video'):
            leads.append('heide-aps')
        slug = slug if slug in leads else next(iter(leads), '')
        folder = JOBS / slug
        job, state = load(folder/'job.json'), load(folder/'status.json')
        company = job.get('company', 'Heide ApS' if slug else 'No leads yet')
        nav = ''.join(f'<a class="lead{" selected" if lead == slug else ""}" href="/?lead={lead}">{esc(load(JOBS/lead/"job.json").get("company", "Heide ApS" if lead == "heide-aps" else lead))}</a>' for lead in leads)
        rows = ''.join(f'<li><span>{label}</span><small>{esc("Running" if state.get("current") == key and str(state.get("next","")).startswith(("Running","Capturing","Collecting")) else state.get("steps",{}).get(key,"Pending").title())}</small></li>' for key,label in zip(STAGES,LABELS))
        assets = ''.join(f'<details><summary>{label}</summary><a href="/media/{slug}/{key}" target="_blank" rel="noopener"><img loading="lazy" src="/media/{slug}/{key}" alt="{label}"></a></details>' for key,label in [('website','Homepage'),('assets','Source photo sheet'),('screens','App screenshot sheet'),('film','Video contact sheet')] if media(slug,key))
        video = f'<video controls preload="metadata" src="/media/{slug}/video"></video>' if media(slug,'video') else '<div class="empty">The finished video will appear here after rendering.</div>'
        draft = state.get('sms')
        approval = '<p>Review and publish the video, then verify the demo to unlock SMS approval.</p>'
        if isinstance(draft, dict):
            approval += f'<p>To {esc(draft.get("recipient",""))}</p><pre>{esc(draft.get("body",""))}</pre>'
            final = snapshot(slug, job, state)
            if final and load(folder/'approval.json').get('fingerprint') == final[1]:
                approval += '<p class="good">Approved for this exact draft and video. SMS has not been sent.</p>'
            elif final:
                approval += f'<form method="post" action="/approve"><input type="hidden" name="token" value="{TOKEN}"><input type="hidden" name="lead" value="{slug}"><input type="hidden" name="fingerprint" value="{final[1]}"><label><input type="checkbox" name="confirmed" required> I reviewed the video and the recipient agreed to receive this SMS.</label><button>Approve SMS draft</button></form>'
        sent_job, _ = transfer(slug)
        handoff = ''
        if SHARED and job and (not sent_job or sent_job.get('state') == 'failed') and (VIDEO/'public/prospect'/slug/'render_props.json').is_file():
            handoff = f'<form method="post" action="/queue"><input type="hidden" name="token" value="{TOKEN}"><input type="hidden" name="lead" value="{slug}"><button name="channel" value="sms">Queue for SMS</button> <button name="channel" value="email">Queue for email</button></form>'
        if sent_job:
            handoff = f'<p>Windows render · {esc(sent_job["channel"])} · {esc(sent_job.get("state", "queued"))}</p>'
        progress = state.get('next') or ('Sample video for preview only.' if slug else 'Prepare a job with run_outreach.py, then reload this page.')
        self.html(f'<header><span>Scalix Elite</span><a href="/?lead={slug}">Refresh progress</a></header><div class="layout"><aside><h2>Leads</h2>{nav}<h2>Progress</h2><ol>{rows}</ol></aside><main><h1>{esc(company)}</h1><p>{esc(progress)}</p>{handoff}<section><h2>Video preview</h2>{video}</section><section><h2>Previous outputs</h2>{assets or "<p>No review assets yet.</p>"}</section><section><h2>Before sending</h2>{approval}</section></main></div>')

    def html(self, body):
        content = ('''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Outreach review</title><style>
        *{box-sizing:border-box}body{margin:0;background:#101413;color:#ecf0ea;font:16px system-ui,sans-serif}header{display:flex;justify-content:space-between;padding:22px 5%;border-bottom:1px solid #343d37;font-weight:650}a{color:#b9ecc8}.layout{display:grid;grid-template-columns:250px minmax(0,1fr);gap:32px;max-width:1350px;margin:auto;padding:30px 5%}h1{font-size:clamp(30px,5vw,52px);margin:0}h2{font-size:17px}p,small{color:#c4cdc6}section,aside{background:#1a211d;border:1px solid #343d37;border-radius:12px;padding:18px}aside{align-self:start}section{margin:20px 0}.lead{display:block;padding:10px;border-radius:8px;text-decoration:none}.selected{background:#343d37}ol{padding:0;list-style:none}li{display:flex;justify-content:space-between;gap:10px;margin:12px 0}video,img{display:block;width:100%;border-radius:8px;background:#101413}video{aspect-ratio:16/9}summary{padding:12px 0;cursor:pointer}.empty{padding:30px;background:#101413}pre{white-space:pre-wrap;overflow-wrap:anywhere}label{display:block;margin:14px 0}button{color:#101413;background:#b9ecc8;border:0;border-radius:8px;font:inherit;font-weight:700;padding:12px 16px;cursor:pointer}.good{color:#b9ecc8}@media(max-width:720px){.layout{grid-template-columns:1fr;gap:18px}}
        </style>''' + body + '</html>').encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if not self.safe_host():
            return self.send_error(403)
        url = urlsplit(self.path)
        if url.path == '/':
            return self.page(parse_qs(url.query).get('lead', [''])[0])
        match = re.fullmatch(r'/media/([a-z0-9-]+)/([a-z]+)', url.path)
        path = media(*match.groups()) if match else None
        if not path:
            return self.send_error(404)
        with path.open('rb') as stream:
            stream.seek(0, 2)
            size = stream.tell()
            start, end = 0, size - 1
            range_header = self.headers.get('Range')
            if range_header:
                requested = re.fullmatch(r'bytes=(\d+)-(\d*)', range_header)
                if not requested:
                    return self.send_error(416)
                start = int(requested[1])
                end = min(end, int(requested[2])) if requested[2] else end
                if start > end:
                    return self.send_error(416)
            self.send_response(206 if range_header else 200)
            self.send_header('Content-Type', {'.mp4':'video/mp4','.jpg':'image/jpeg','.png':'image/png'}[path.suffix])
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Content-Length', str(end-start+1))
            if range_header:
                self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
            self.end_headers()
            stream.seek(start)
            remaining = end-start+1
            while remaining:
                block = stream.read(min(remaining, 1024*1024))
                if not block:
                    break
                try:
                    self.wfile.write(block)
                except (BrokenPipeError, ConnectionResetError):
                    break
                remaining -= len(block)

    def do_POST(self):
        if self.path not in ('/approve', '/queue') or not self.safe_host() or self.headers.get('Origin') != 'http://' + self.headers['Host']:
            return self.send_error(403)
        length = self.headers.get('Content-Length', '')
        if not length.isdecimal() or not 0 < int(length) <= 4096:
            return self.send_error(400)
        form = {k:v[0] for k,v in parse_qs(self.rfile.read(int(length)).decode('utf-8', 'replace')).items()}
        slug = form.get('lead', '')
        if not secrets.compare_digest(form.get('token', ''), TOKEN) or not SLUG.fullmatch(slug):
            return self.send_error(403)
        folder = JOBS / slug
        if self.path == '/queue':
            return self.queue(slug, form.get('channel', ''))
        if form.get('confirmed') != 'on':
            return self.send_error(403)
        final = snapshot(slug, load(folder/'job.json'), load(folder/'status.json'))
        if not final or final[1] != form.get('fingerprint'):
            return self.send_error(409, 'Video or draft changed. Reload and review it again.')
        pending = folder / f'approval-{secrets.token_hex(8)}.tmp'
        with pending.open('x', encoding='utf-8') as stream:
            json.dump({'approved': final[0], 'fingerprint': final[1]}, stream, indent=2)
        pending.replace(folder/'approval.json')
        self.send_response(303)
        self.send_header('Location', f'/?lead={slug}')
        self.end_headers()

    def queue(self, slug, channel):
        folder = JOBS/slug
        source = VIDEO/'public/prospect'/slug
        if not SHARED or channel not in ('sms', 'email') or not load(folder/'job.json'):
            return self.send_error(400, 'An existing lead and shared folder are required.')
        if not (source/'render_props.json').is_file():
            return self.send_error(409, 'Capture the prospect app screens first.')
        if not SHARED.is_dir():
            return self.send_error(409, 'Mount the shared folder first.')
        try:
            files = inventory(source, slug)
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return self.send_error(409, 'Prospect captures are missing or invalid.')
        lock = folder/'transfer.lock'
        try:
            lock.mkdir()
        except FileExistsError:
            return self.send_error(409, 'A transfer is being staged.')
        try:
            previous, _ = transfer(slug)
            if previous and previous.get('state') != 'failed':
                return self.send_error(409, 'A render is already queued for this lead.')
            request_id = secrets.token_hex(16)
            packet = SHARED/'requests'/request_id
            for name in files:
                dest = packet/'prospect'/name
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source/name, dest)
            if inventory(packet/'prospect', slug) != files:
                return self.send_error(409, 'Captures changed during transfer. Retry after capture finishes.')
            manifest = {'id': request_id, 'slug': slug, 'channel': channel, 'files': files}
            (packet/'pending.json').write_text(json.dumps(manifest), encoding='utf-8')
            local_pending = folder/'transfer.pending'
            local_pending.write_text(json.dumps(manifest), encoding='utf-8')
            record = folder/'transfer.json'
            local_pending.replace(record)
            try:
                (packet/'pending.json').replace(packet/'ready.json')
            except OSError:
                if previous:
                    record.write_text(json.dumps({k:v for k,v in previous.items() if k != 'state'}), encoding='utf-8')
                else:
                    record.unlink(missing_ok=True)
                raise
        except (OSError, ValueError, KeyError):
            return self.send_error(502, 'Could not stage the render on the shared folder.')
        finally:
            lock.rmdir()
        self.send_response(303)
        self.send_header('Location', f'/?lead={slug}')
        self.end_headers()


if __name__ == '__main__':
    import os
    os.umask(0o077)
    server = ThreadingHTTPServer(('127.0.0.1', 3112), Review)
    print('Outreach review listening at http://127.0.0.1:3112', flush=True)
    server.serve_forever()
