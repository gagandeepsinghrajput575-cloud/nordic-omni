"""Local leads board for the Windows render kit. Loopback only, no sends."""
import argparse
import json
import mimetypes
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import lead_pipeline as pipeline

CONFIG = pipeline.load_config()
ENV = pipeline.read_env()
STORE = pipeline.Store(pipeline.DATA / 'leads.json')
RUNNER = pipeline.Runner(STORE, CONFIG, ENV)


def clean_fields(payload):
    if not isinstance(payload, dict):
        raise ValueError('Expected a JSON object.')
    values = {}
    for key in pipeline.FIELD_KEYS:
        if key not in payload:
            continue
        value = payload[key]
        if value is None:
            value = ''
        if not isinstance(value, (str, int, float)):
            raise ValueError(key + ' must be text.')
        value = str(value).strip()
        if len(value) > pipeline.FIELD_LIMITS[key]:
            raise ValueError(key + ' is too long.')
        values[key] = value
    if 'company' in values and not values['company']:
        raise ValueError('Company name cannot be empty.')
    return values


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server_version = 'ScalixLeads'

    def log_message(self, format, *args):
        return

    def _host_ok(self):
        port = self.server.server_port
        return self.headers.get('Host') in {f'127.0.0.1:{port}', f'localhost:{port}'}

    def _origin_ok(self):
        origin = self.headers.get('Origin')
        if not origin:
            return True
        port = self.server.server_port
        return origin in {f'http://127.0.0.1:{port}', f'http://localhost:{port}'}

    def _send(self, status, body, content_type, extra=None):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, value, status=200):
        self._send(status, json.dumps(value, ensure_ascii=False).encode('utf-8'),
                   'application/json; charset=utf-8')

    def _error(self, status, message):
        self._json({'error': message}, status)

    def _body(self, limit=2 * 1024 * 1024):
        length = int(self.headers.get('Content-Length') or 0)
        if length > limit:
            raise ValueError('Request body is too large.')
        return self.rfile.read(length) if length else b''

    def _payload(self):
        raw = self._body()
        if not raw:
            return {}
        value = json.loads(raw.decode('utf-8'))
        if not isinstance(value, dict):
            raise ValueError('Expected a JSON object.')
        return value

    def do_GET(self):
        if not self._host_ok():
            return self._error(403, 'Forbidden host.')
        parts = urlsplit(self.path)
        path = parts.path
        query = parse_qs(parts.query)
        try:
            if path in ('/', '/index.html'):
                return self._send(200, PAGE.encode('utf-8'), 'text/html; charset=utf-8')
            if path == '/api/state':
                return self._json(self._state())
            match = re.fullmatch(r'/api/leads/([a-z0-9-]+)', path)
            if match:
                return self._lead(match.group(1))
            match = re.fullmatch(r'/api/leads/([a-z0-9-]+)/log', path)
            if match:
                offset = (query.get('offset') or ['0'])[0]
                try:
                    offset = int(offset)
                except ValueError:
                    offset = 0
                text, new_offset = pipeline.read_log(match.group(1), offset)
                return self._json({'text': text, 'offset': new_offset})
            match = re.fullmatch(r'/media/([a-z0-9-]+)/(.+)', path)
            if match:
                return self._media(match.group(1), match.group(2))
            self._error(404, 'Not found.')
        except OSError as error:
            self._error(500, type(error).__name__ + ': ' + str(error))

    def do_POST(self):
        if not self._host_ok():
            return self._error(403, 'Forbidden host.')
        if not self._origin_ok():
            return self._error(403, 'Forbidden origin.')
        path = urlsplit(self.path).path
        try:
            if path == '/api/leads':
                payload = self._payload()
                company = str(payload.get('company') or '').strip()
                if not company:
                    raise ValueError('Company name is required.')
                slug = pipeline.slugify_danish(company)
                if STORE.get(slug):
                    return self._error(409, 'That company already exists.')
                values = clean_fields(payload)
                values.pop('company', None)
                lead = STORE.put(pipeline.new_lead(company, **values))
                return self._json({'lead': lead})
            if path == '/api/leads/import':
                text = self._payload().get('csv')
                if not isinstance(text, str) or not text.strip():
                    raise ValueError('Paste CSV text first.')
                return self._json(STORE.import_csv(text))
            if path == '/api/run/cancel':
                RUNNER.cancel()
                return self._json({'cancelled': True})
            match = re.fullmatch(r'/api/leads/([a-z0-9-]+)/(run|fields|delete)', path)
            if not match:
                return self._error(404, 'Not found.')
            slug, action = match.groups()
            lead = STORE.get(slug)
            if not lead:
                return self._error(404, 'Unknown lead.')
            payload = self._payload()
            if action == 'run':
                stages = payload.get('stages')
                if stages is not None and (not isinstance(stages, list)
                                           or any(s not in pipeline.STAGES for s in stages)):
                    raise ValueError('Unknown stage.')
                return self._json(RUNNER.submit(slug, stages, bool(payload.get('force')),
                                               bool(payload.get('preview')), bool(payload.get('approve')),
                                               payload.get('presenter')))
            if action == 'fields':
                values = clean_fields(payload)

                def change(item):
                    item.update(values)

                return self._json({'lead': STORE.update(slug, change)})
            STORE.remove(slug)
            return self._json({'removed': True})
        except ValueError as error:
            self._error(400, str(error))

    def _state(self):
        leads = STORE.all()
        ordered = sorted(leads.values(), key=lambda item: item.get('updated', ''), reverse=True)
        return {
            'leads': [pipeline.summary(lead) for lead in ordered],
            'runner': RUNNER.state(),
            'stages': [{'id': stage, 'label': pipeline.STAGE_LABELS[stage]} for stage in pipeline.STAGES],
            'system': pipeline.system_checks(CONFIG, ENV),
            'config': {'webBaseUrl': CONFIG['webBaseUrl'], 'publicBaseUrl': CONFIG['publicBaseUrl'],
                       'dataDir': str(pipeline.DATA),
                       'render': {'concurrency': CONFIG['renderConcurrency'],
                                  'gl': CONFIG['renderGl'],
                                  'imageFormat': CONFIG['renderImageFormat']}},
        }

    def _lead(self, slug):
        lead = STORE.get(slug)
        if not lead:
            return self._error(404, 'Unknown lead.')
        self._json({'lead': lead, 'artifacts': pipeline.artifacts_for(CONFIG, slug),
                    'logSize': pipeline.log_size(slug), 'runner': RUNNER.state()})

    def _media(self, slug, rest):
        if not pipeline.SLUG.fullmatch(slug):
            return self._error(404, 'Not found.')
        video = Path(CONFIG['videoDir'])
        public = video / 'public'
        if rest in ('video', 'preview'):
            target = video / 'out' / (slug + ('-preview.mp4' if rest == 'preview' else '.mp4'))
        elif rest.startswith('file/'):
            target = public / rest[5:]
            try:
                resolved = target.resolve(strict=True)
                allowed = (public / 'prospect' / slug).resolve(strict=True)
            except OSError:
                return self._error(404, 'Not found.')
            if not resolved.is_relative_to(allowed) or resolved.suffix.lower() not in {
                    '.png', '.jpg', '.jpeg', '.webp'}:
                return self._error(404, 'Not found.')
            target = resolved
        else:
            return self._error(404, 'Not found.')
        if not target.is_file():
            return self._error(404, 'Not found.')
        content_type = mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
        self._send_file(target, content_type)

    def _send_file(self, path, content_type):
        size = path.stat().st_size
        start, end = 0, size - 1
        status = 200
        header = (self.headers.get('Range') or '').strip()
        if header:
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', header)
            if not match or (not match.group(1) and not match.group(2)):
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            if match.group(1):
                start = int(match.group(1))
            if match.group(2):
                end = min(int(match.group(2)), size - 1)
            if not match.group(1) and match.group(2):
                start = max(0, size - int(match.group(2)))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            status = 206
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1))
        self.send_header('Cache-Control', 'no-store')
        if status == 206:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        with path.open('rb') as stream:
            stream.seek(start)
            remaining = end - start + 1
            while remaining > 0:
                block = stream.read(min(65536, remaining))
                if not block:
                    break
                try:
                    self.wfile.write(block)
                except (BrokenPipeError, ConnectionResetError):
                    break
                remaining -= len(block)


PAGE = r'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Scalix Leads · Windows board</title>
<style>
:root{--bg:#111512;--surface:#171d19;--surface-2:#1d2520;--text:#edf2ec;--muted:#9aa79e;--border:#2b352e;--border-strong:#3a473e;--accent:#d4a853;--accent-ink:#171204;--ok:#7fd1a0;--warn:#e5c36b;--bad:#e08a7a;--run:#8ab6e0;--mono:"Cascadia Mono","SF Mono",Consolas,ui-monospace,monospace;--sans:"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 var(--sans);-webkit-font-smoothing:antialiased}
.glow{position:fixed;inset:-20% auto auto -10%;width:60vw;height:60vw;background:radial-gradient(circle,rgba(212,168,83,.10),transparent 62%);pointer-events:none;z-index:0}
.top{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 24px 13px;border-bottom:1px solid var(--border);background:linear-gradient(180deg,rgba(23,29,25,.92),rgba(17,21,18,.65));backdrop-filter:blur(8px)}
.brand{display:flex;align-items:center;gap:12px}
.mark{display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--border-strong);border-radius:9px;color:var(--accent);font-size:18px;background:var(--surface)}
h1{font-size:15px;margin:0;letter-spacing:.2px}
.brand p{margin:1px 0 0;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.14em}
.system{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border:1px solid var(--border);border-radius:999px;font-size:11px;color:var(--muted);background:rgba(23,29,25,.7)}
.pill i{width:6px;height:6px;border-radius:50%;background:var(--muted)}
.pill.ok i{background:var(--ok);box-shadow:0 0 8px rgba(127,209,160,.5)}
.pill.off i{background:var(--bad)}
.shell{position:relative;z-index:1;display:grid;grid-template-columns:320px minmax(0,1fr);min-height:calc(100vh - 65px)}
.rail{border-right:1px solid var(--border);padding:16px 14px 24px;min-height:0}
.rail-tools{display:flex;gap:8px;margin-bottom:10px}
input,textarea,select{font:inherit;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:9px 10px;width:100%}
input:focus-visible,textarea:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
#search{flex:1}
button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid transparent;padding:9px 13px;background:var(--surface-2);color:var(--text);transition:background .15s ease,border-color .15s ease}
button:hover{border-color:var(--border-strong)}
button:disabled{opacity:.45;cursor:not-allowed}
.primary{background:var(--accent);color:var(--accent-ink);font-weight:600}
.primary:hover{background:#e0b963}
.ghost{background:transparent;border-color:var(--border)}
.danger{background:transparent;border-color:rgba(224,138,122,.45);color:var(--bad)}
.small{padding:6px 10px;font-size:12.5px}
.import{margin:0 0 12px;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
.import label{display:block;font-size:11px;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.12em}
.import textarea{font-family:var(--mono);font-size:12px;resize:vertical}
.import input[type=file]{margin-top:8px;font-size:12px;padding:6px}
.row{display:flex;gap:8px;margin-top:8px}
.hint{margin:8px 0 0;font-size:12px;color:var(--muted)}
.problems{margin:10px 0 0;padding-left:18px;color:var(--bad);font-size:12.5px;line-height:1.7}
.leads{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:calc(100vh - 250px);overflow:auto}
.lead{display:flex;flex-direction:column;gap:5px;width:100%;text-align:left;padding:11px 12px;background:transparent;border:1px solid transparent;border-radius:10px}
.lead:hover{background:var(--surface)}
.lead.selected{background:var(--surface-2);border-color:var(--border-strong);box-shadow:inset 2px 0 0 var(--accent)}
.lead-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.lead-name{font-weight:600;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tag{font-size:10px;color:var(--accent);border:1px solid rgba(212,168,83,.4);padding:1px 6px;border-radius:999px;text-transform:uppercase;letter-spacing:.1em;white-space:nowrap}
.lead-sub{font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dots{display:flex;gap:5px;align-items:center}
.dot{width:7px;height:7px;border-radius:50%;background:#3a473e;display:inline-block}
.dot.passed{background:var(--ok)}
.dot.running{background:var(--run);animation:pulse 1.2s ease-in-out infinite}
.dot.failed{background:var(--bad)}
.running-label{font-style:normal;font-size:10px;color:var(--run);text-transform:uppercase;letter-spacing:.1em;margin-left:4px}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}
.empty,.placeholder{color:var(--muted);font-size:13px;padding:8px 2px}
.detail{padding:22px 26px 60px;min-width:0}
.lead-head h2{margin:0;font-size:22px;letter-spacing:-.01em}
.lead-head .meta{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;color:var(--muted);font-size:12.5px;margin-top:6px}
.lead-head a{color:var(--accent);text-decoration:none}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:16px 0 20px}
.check{display:inline-flex;align-items:center;gap:7px;color:var(--muted);font-size:12.5px}
.check input{width:auto}
.stage-grid{border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--surface);margin-bottom:22px}
.stage-row{display:grid;grid-template-columns:150px 92px minmax(0,1fr) 64px auto;gap:10px;align-items:center;padding:11px 14px;border-bottom:1px solid var(--border)}
.stage-row:last-child{border-bottom:0}
.stage-name{font-weight:600;font-size:13px}
.chip{justify-self:start;font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;padding:3px 8px;border-radius:999px;border:1px solid var(--border)}
.chip.pending{color:var(--muted)}
.chip.running{color:var(--run);border-color:rgba(138,182,224,.4)}
.chip.passed{color:var(--ok);border-color:rgba(127,209,160,.4)}
.chip.failed{color:var(--bad);border-color:rgba(224,138,122,.4)}
.stage-detail{color:var(--muted);font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stage-time{color:var(--muted);font:12px var(--mono)}
.section{margin-bottom:22px}
.section h3{margin:0 0 10px;font-size:11.5px;text-transform:uppercase;letter-spacing:.14em;color:var(--muted);font-weight:600}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px 12px;border:1px solid var(--border);border-radius:12px;padding:14px;background:var(--surface)}
.fields label{display:flex;flex-direction:column;gap:5px;font-size:10.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.1em}
.fields button{justify-self:start;align-self:end}
.artifacts{border:1px solid var(--border);border-radius:12px;background:var(--surface);padding:14px}
.artifacts video{width:100%;max-height:420px;border-radius:8px;background:#000;display:block;margin-bottom:12px}
.links{display:flex;flex-wrap:wrap;gap:8px}
.links a{font-size:12.5px;color:var(--text);text-decoration:none;border:1px solid var(--border);padding:5px 10px;border-radius:999px;background:var(--surface-2)}
.links a:hover{border-color:var(--accent);color:var(--accent)}
.console{border:1px solid var(--border);border-radius:12px;background:#0c0f0d;overflow:hidden}
.console header{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--border);color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.12em}
#log{margin:0;padding:12px 14px;height:280px;overflow:auto;font:12px/1.55 var(--mono);white-space:pre-wrap;word-break:break-word;color:#c8d3ca}
#log .err{color:var(--bad)}
@media (max-width:860px){.shell{grid-template-columns:1fr}.rail{border-right:0;border-bottom:1px solid var(--border)}.leads{max-height:260px}.detail{padding:18px 16px 50px}.stage-row{grid-template-columns:1fr auto;grid-template-areas:"name chip" "detail detail" "time run"}.stage-name{grid-area:name}.chip{grid-area:chip}.stage-detail{grid-area:detail;white-space:normal}.stage-time{grid-area:time}.stage-row button{grid-area:run}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="glow" aria-hidden="true"></div>
<header class="top">
  <div class="brand"><span class="mark" aria-hidden="true">◉</span><div><h1>Scalix Leads</h1><p>Windows render board</p></div></div>
  <div class="system" id="system" role="status" aria-live="polite"></div>
</header>
<main class="shell">
  <aside class="rail">
    <div class="rail-tools">
      <input id="search" type="search" placeholder="Search leads" aria-label="Search leads">
      <button id="import-toggle" class="ghost" type="button">Import</button>
    </div>
    <label class="hint" for="presenter" style="display:block;margin:0 0 10px">Presenter version
      <select id="presenter" aria-label="Presenter version" style="margin-top:4px">
        <option value="tanishka">Tanishka version</option>
        <option value="gagan">Gagan version</option>
      </select>
    </label>
    <form id="import-form" class="import" hidden>
      <label for="csv">Paste CSV</label>
      <textarea id="csv" rows="5" placeholder="company_name,prospect_name,city,trade,website_url,gbp_url"></textarea>
      <input id="csv-file" type="file" accept=".csv,.tsv,.txt" aria-label="Load a CSV file">
      <div class="row">
        <button type="submit" class="primary small">Add leads</button>
        <button type="button" class="ghost small" id="import-cancel">Close</button>
      </div>
      <p class="hint" id="import-note"></p>
    </form>
    <ul class="leads" id="leads"></ul>
    <p class="empty" id="leads-empty">No leads yet. Import a CSV to start.</p>
  </aside>
  <section class="detail" id="detail" aria-live="polite">
    <div class="placeholder">Select a lead to see its stages.</div>
  </section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = (value) => /^https?:\/\//i.test(String(value || '')) ? String(value) : '';
const LABELS = {assets:'Assets', demo:'Demo', screens:'Screens', film:'Film', publish:'Publish'};
const state = {meta:null, slug:localStorage.getItem('scalix.lead')||'', detail:null, logOffset:0, logSlug:'', fieldSlug:'', fieldsSig:'', artSig:'', force:false, approve:false};
const stageIds = () => (state.meta && state.meta.stages ? state.meta.stages : ['assets','demo','screens','film','publish'].map((id) => ({id}))).map((stage) => stage.id);

async function api(path, options) {
  const res = await fetch(path, options);
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || data || res.statusText);
  return data;
}
const post = (path, body) => api(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body || {})});

function fmtTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return isNaN(date) ? '' : date.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
}

function appendLog(text) {
  const log = $('log');
  if (!log) return;
  const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 40;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const span = document.createElement('span');
    span.textContent = line + '\n';
    if (/error|failed|traceback/i.test(line)) span.className = 'err';
    log.appendChild(span);
  }
  while (log.childNodes.length > 500) log.removeChild(log.firstChild);
  if (stick) log.scrollTop = log.scrollHeight;
}

function renderSystem(checks) {
  $('system').innerHTML = checks.map((check) =>
    `<span class="pill ${check.ok ? 'ok' : 'off'}" title="${esc(check.detail || '')}"><i></i>${esc(check.label)}</span>`).join('');
}

function renderLeads(leads, runner) {
  const query = $('search').value.trim().toLowerCase();
  const visible = leads.filter((lead) => !query || (lead.company + ' ' + lead.city + ' ' + lead.trade).toLowerCase().includes(query));
  $('leads-empty').hidden = leads.length > 0;
  $('leads').innerHTML = visible.map((lead) => `
    <li><button type="button" class="lead ${lead.slug === state.slug ? 'selected' : ''}" data-slug="${esc(lead.slug)}">
      <span class="lead-top"><span class="lead-name">${esc(lead.company)}</span>${lead.tenant ? '<span class="tag">demo</span>' : ''}</span>
      <span class="lead-sub">${esc([lead.city, lead.trade].filter(Boolean).join(' · ') || 'No city or trade yet')}</span>
      <span class="dots">${stageIds().map((stage) =>
        `<i class="dot ${esc(lead.stages[stage]?.state || 'pending')}" title="${LABELS[stage]}: ${esc(lead.stages[stage]?.state || 'pending')}"></i>`).join('')}${runner.current && runner.current.slug === lead.slug ? '<em class="running-label">running</em>' : ''}</span>
    </button></li>`).join('');
}

function ensureDetailShell(lead) {
  if (state.fieldSlug === lead.slug && $('log')) return;
  $('detail').innerHTML = `
    <div class="lead-head" id="lead-head"></div>
    <div class="actions" id="actions"></div>
    <div class="stage-grid" id="stage-grid"></div>
    <div class="section" id="knowledge-section"></div>
    <div class="section" id="artifacts-section"></div>
    <div class="section" id="fields-section"></div>
    <div class="console"><header><span>Run log</span><button type="button" class="ghost small" id="log-clear">Clear view</button></header><pre id="log" role="log" aria-live="polite"></pre></div>`;
  state.fieldSlug = lead.slug;
  state.fieldsSig = '';
  state.artSig = '';
  $('log-clear').addEventListener('click', () => { $('log').textContent = ''; });
}

async function runLead(stages, preview) {
  const force = Boolean(preview) || state.force;
  try {
    await post(`/api/leads/${encodeURIComponent(state.slug)}/run`, {stages, force, preview:Boolean(preview), approve:state.approve, presenter:$('presenter').value});
  } catch (error) {
    appendLog('Run failed: ' + error.message + '\n');
  }
  refresh();
}

async function saveFields(event) {
  event.preventDefault();
  const fields = {};
  for (const input of event.currentTarget.querySelectorAll('input[name]')) fields[input.name] = input.value;
  try { await post(`/api/leads/${encodeURIComponent(state.slug)}/fields`, fields); await refresh(); }
  catch (error) { appendLog('Save failed: ' + error.message + '\n'); }
}

function renderDetail() {
  const detail = state.detail;
  if (!detail) { $('detail').innerHTML = '<div class="placeholder">Select a lead to see its stages.</div>'; state.fieldSlug = ''; return; }
  const lead = detail.lead;
  ensureDetailShell(lead);
  const runner = detail.runner || {};
  const running = Boolean(runner.current && runner.current.slug === lead.slug);
  const render = (state.meta && state.meta.config && state.meta.config.render) || {};
  const publicBase = (state.meta && state.meta.config && state.meta.config.publicBaseUrl) || '';
  const demoLink = lead.showcase_url || (publicBase ? publicBase + '/showcase/' + lead.slug : '');
  $('lead-head').innerHTML = `
    <h2>${esc(lead.company)}</h2>
    <div class="meta">
      <span>${esc([lead.city, lead.trade].filter(Boolean).join(' · ') || 'City and trade not set')}</span>
      ${safeUrl(lead.website) ? `<a href="${esc(safeUrl(lead.website))}" target="_blank" rel="noopener">Website</a>` : ''}
      ${safeUrl(lead.gbp) ? `<a href="${esc(safeUrl(lead.gbp))}" target="_blank" rel="noopener">Google listing</a>` : ''}
      ${safeUrl(demoLink) ? `<a href="${esc(demoLink)}" target="_blank" rel="noopener">Client demo</a>` : ''}
      ${safeUrl(lead.youtube_url) ? `<a href="${esc(lead.youtube_url)}" target="_blank" rel="noopener">YouTube</a>` : ''}
      ${lead.phone ? `<span>${esc(lead.phone)}</span>` : ''}
      ${lead.tenant ? `<span class="tag">tenant ${esc(String(lead.tenant).slice(0, 8))}…</span>` : ''}
    </div>`;
  $('actions').innerHTML = `
    <button type="button" class="primary" id="run-demo" ${running ? 'disabled' : ''}>Run demo</button>
    <button type="button" class="ghost" id="run-preview" ${running ? 'disabled' : ''}>Preview render</button>
    ${running ? '<button type="button" class="danger" id="cancel-run">Cancel</button>' : '<button type="button" class="danger" id="remove-lead">Remove</button>'}
    <label class="check"><input type="checkbox" id="force" ${state.force ? 'checked' : ''}> Force rerun passed stages</label>
    <label class="check"><input type="checkbox" id="approve-knowledge" ${state.approve ? 'checked' : ''}> Auto-approve knowledge</label>
    <span class="hint">Render: ${esc(render.concurrency || 1)} tabs · ${esc(render.imageFormat || 'png')} · ${esc(render.gl || 'default GL')}</span>`;
  if ($('force')) $('force').addEventListener('change', (event) => { state.force = event.target.checked; });
  if ($('approve-knowledge')) $('approve-knowledge').addEventListener('change', (event) => { state.approve = event.target.checked; });
  $('run-demo').addEventListener('click', () => runLead(stageIds()));
  $('run-preview').addEventListener('click', () => runLead(['film'], true));
  if ($('cancel-run')) $('cancel-run').addEventListener('click', async () => { await post('/api/run/cancel', {}); refresh(); });
  if ($('remove-lead')) $('remove-lead').addEventListener('click', async () => {
    if (!confirm('Remove this lead from the board? Rendered files stay on disk.')) return;
    await post(`/api/leads/${encodeURIComponent(lead.slug)}/delete`, {});
    state.slug = '';
    state.logSlug = '';
    refresh();
  });
  const stages = (state.meta && state.meta.stages) || ['assets','demo','screens','film','publish'].map((id) => ({id, label:LABELS[id]}));
  $('stage-grid').innerHTML = stages.map(({id, label}) => {
    const stage = (lead.stages && lead.stages[id]) || {state:'pending'};
    return `<div class="stage-row">
      <span class="stage-name">${esc(label)}</span>
      <span class="chip ${esc(stage.state)}">${esc(stage.state)}</span>
      <span class="stage-detail" title="${esc(stage.detail || '')}">${esc(stage.detail || '')}</span>
      <span class="stage-time">${fmtTime(stage.at)}${stage.seconds ? ' · ' + Math.round(stage.seconds) + 's' : ''}</span>
      <button type="button" class="ghost small" data-stage="${esc(id)}" ${running ? 'disabled' : ''}>Run</button>
    </div>`;
  }).join('');
  $('stage-grid').querySelectorAll('button[data-stage]').forEach((button) =>
    button.addEventListener('click', () => runLead([button.dataset.stage])));
  const artifacts = detail.artifacts || {};
  const knowledge = artifacts.knowledge;
  if (knowledge) {
    const counts = Object.entries(knowledge.counts || {}).map(([key, value]) =>
      `<span>${esc(key)}: ${esc(value)}</span>`).join('');
    const problems = (knowledge.problems || []).map((item) => `<li>${esc(item)}</li>`).join('');
    $('knowledge-section').innerHTML = `<h3>Knowledge check</h3><div class="artifacts">
      <div class="links">${counts || '<span class="empty">No extraction counts yet.</span>'}</div>
      ${problems ? `<ul class="problems">${problems}</ul>` : '<p class="hint">All extraction rules passed.</p>'}
    </div>`;
  } else {
    $('knowledge-section').innerHTML = '';
  }
  const images = artifacts.images || [];
  const signature = [artifacts.video, artifacts.preview, images.map((item) => item.path).join()].join('|');
  if (signature !== state.artSig) {
    state.artSig = signature;
    const player = artifacts.video || artifacts.preview
      ? `<video controls preload="metadata" src="${esc(artifacts.video || artifacts.preview)}"></video>` : '';
    const links = images.map((item) =>
      `<a href="/media/${esc(lead.slug)}/file/${esc(item.path)}" target="_blank" rel="noopener">${esc(item.label)}</a>`).join('');
    $('artifacts-section').innerHTML = `<h3>Preview and output</h3><div class="artifacts">${player}<div class="links">${links || '<span class="empty">No prospect captures yet.</span>'}</div></div>`;
  }
  const field = (key, label, placeholder) =>
    `<label>${esc(label)}<input name="${key}" value="${esc(lead[key] || '')}" placeholder="${esc(placeholder || '')}"></label>`;
  const fieldsSig = ['tenant','lead_id','offer_path','review_path','showcase_url','website','gbp','city','trade','phone'].map((key) => lead[key] || '').join('|');
  const form = $('fields-form');
  if (!form || (state.fieldsSig !== fieldsSig && !form.contains(document.activeElement))) {
    state.fieldsSig = fieldsSig;
    $('fields-section').innerHTML = `<h3>Demo inputs</h3><form class="fields" id="fields-form">
      ${field('tenant','Tenant ID','from Demo setup')}
      ${field('lead_id','Demo lead ID','LOOM_LEAD')}
      ${field('offer_path','Offer path','/offer/...')}
      ${field('review_path','Review path','/review/...')}
      ${field('showcase_url','Client demo link','https://.../showcase/slug')}
      ${field('website','Website')}
      ${field('gbp','Google listing')}
      ${field('city','City')}
      ${field('trade','Trade')}
      ${field('phone','Phone')}
      <button type="submit" class="primary small">Save details</button>
    </form>`;
    $('fields-form').addEventListener('submit', saveFields);
  }
}

async function refreshDetail() {
  const slug = state.slug;
  if (!slug) return;
  const detail = await api('/api/leads/' + encodeURIComponent(slug));
  if (slug !== state.slug) return;
  if (state.logSlug !== slug) {
    state.logSlug = slug;
    state.logOffset = detail.logSize || 0;
  }
  state.detail = detail;
  renderDetail();
  const chunk = await api(`/api/leads/${encodeURIComponent(slug)}/log?offset=${state.logOffset}`);
  if (chunk.text) appendLog(chunk.text);
  state.logOffset = chunk.offset;
}

async function refresh() {
  try {
    const meta = await api('/api/state');
    state.meta = meta;
    const leads = meta.leads || [];
    if (!state.slug || !leads.some((lead) => lead.slug === state.slug)) {
      state.slug = leads.length ? leads[0].slug : '';
      state.logSlug = '';
    }
    renderSystem(meta.system || []);
    renderLeads(leads, meta.runner || {});
    if (state.slug) await refreshDetail();
    else { state.detail = null; renderDetail(); }
  } catch (error) {
    renderSystem([{label:'Board unreachable', ok:false, detail:String(error.message || error)}]);
  }
}

$('leads').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-slug]');
  if (!button) return;
  state.slug = button.dataset.slug;
  localStorage.setItem('scalix.lead', state.slug);
  state.logSlug = '';
  refresh();
});
$('search').addEventListener('input', () => {
  if (state.meta) renderLeads(state.meta.leads || [], state.meta.runner || {});
});
$('import-toggle').addEventListener('click', () => {
  const form = $('import-form');
  form.hidden = !form.hidden;
  if (!form.hidden) $('csv').focus();
});
$('import-cancel').addEventListener('click', () => { $('import-form').hidden = true; });
$('csv-file').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  if (file) $('csv').value = await file.text();
});
$('import-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const csv = $('csv').value.trim();
  if (!csv) return;
  try {
    const out = await post('/api/leads/import', {csv});
    $('import-note').textContent = `Added ${out.added.length} · Updated ${out.updated.length} · Skipped ${out.skipped.length}`;
    $('csv').value = '';
    await refresh();
  } catch (error) {
    $('import-note').textContent = 'Import failed: ' + error.message;
  }
});

$('presenter').value = localStorage.getItem('scalix.presenter') || 'tanishka';
$('presenter').addEventListener('change', () => localStorage.setItem('scalix.presenter', $('presenter').value));

(async function loop() { await refresh(); setTimeout(loop, 1500); })();
</script>
</body>
</html>'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=3114)
    args = parser.parse_args()
    RUNNER.start()
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    server.daemon_threads = True
    print(f'Scalix leads board: http://127.0.0.1:{args.port}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
