"""Lead store and stage runner behind the Windows leads board."""
from __future__ import annotations

import copy
import csv
import http.cookiejar
import io
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

KIT = Path(__file__).resolve().parent
DATA = KIT / 'leads-data'
CONFIG_FILE = KIT / 'leads.config.json'
ENV_FILE = KIT / 'leads.env'

STAGES = ('assets', 'demo', 'screens', 'film', 'publish')
STAGE_LABELS = {
    'assets': 'Source assets',
    'demo': 'Demo setup',
    'screens': 'App capture',
    'film': 'Video render',
    'publish': 'Publish',
}
SCREENS = {'today', 'inbox', 'aiAssistant', 'detail', 'setup', 'typed',
           'receptionistToggle', 'gbpUpload', 'draftQuoteVat', 'formalQuoteVat', 'review'}
SLUG = re.compile(r'[a-z0-9-]{1,60}')
FIELD_KEYS = ('company', 'prospect_name', 'city', 'trade', 'website', 'gbp', 'phone',
              'tenant', 'lead_id', 'offer_path', 'review_path', 'showcase_url')
FIELD_LIMITS = {'tenant': 64, 'lead_id': 160, 'offer_path': 400, 'review_path': 400,
                'website': 400, 'gbp': 400, 'phone': 40, 'city': 120, 'trade': 160,
                'company': 160, 'prospect_name': 120, 'showcase_url': 400}

DEFAULTS = {
    'python': '',
    'videoDir': 'loom-engine/video',
    'scraperDir': 'loom-engine/scraper',
    'scriptsDir': 'loom-engine/video/scripts',
    'webBaseUrl': 'http://localhost:3111',
    'publicBaseUrl': '',
    'sharedDir': '',
    'knowledgeRules': 'knowledge_rules.json',
    'approveKnowledge': False,
    'youtubePrivacy': 'unlisted',
    'renderMode': 'fast',
    'fastFallback': True,
    'renderConcurrency': 4,
    'renderGl': '',
    'renderImageFormat': 'jpeg',
    'allowPhotoFallback': True,
    'fastCaptures': False,
    'intro': 'takes/intro.mov',
    'outro': 'takes/outro.mov',
    'presenter': 'tanishka',
    'presenterTakes': {
        'tanishka': 'takes/intro-tanishka.mov',
        'gagan': 'takes/intro-gagan.mov',
    },
    'scrapeTimeoutSeconds': 900,
    'demoTimeoutSeconds': 900,
    'captureTimeoutSeconds': 900,
    'renderTimeoutSeconds': 3600,
    'publishTimeoutSeconds': 1800,
}

CSV_ALIASES = {
    'company': ('company_name', 'company', 'name', 'virksomhed'),
    'prospect_name': ('prospect_name', 'contact_name', 'contact', 'name_person'),
    'city': ('city', 'by'),
    'trade': ('trade', 'industry', 'category', 'branche'),
    'website': ('website_url', 'website', 'url', 'hjemmeside'),
    'gbp': ('gbp_url', 'gbp', 'maps_url', 'google_maps', 'google_maps_url'),
    'phone': ('phone', 'phone_number', 'telefon', 'mobile'),
    'showcase_url': ('showcase_url', 'demo_url', 'demo_link'),
}


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def slugify_danish(text):
    value = (text or '').strip().lower()
    value = value.replace('æ', 'ae').replace('ø', 'oe').replace('å', 'aa')
    value = re.sub(r'[^a-z0-9]+', '-', value).strip('-')
    if not value:
        raise ValueError('A company name with letters or digits is required.')
    return value[:60].rstrip('-')


def youtube_credentials_missing(env):
    """The YouTube keys the publish stage needs before it may upload."""
    return [key for key in ('YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN')
            if not env.get(key)]


def read_env():
    env = dict(os.environ)
    if ENV_FILE.is_file():
        for raw in ENV_FILE.read_text(encoding='utf-8').splitlines():
            line = raw.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, value = line.split('=', 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in env:
                env[key] = value
    return env


GL_BACKENDS = ('angle', 'egl', 'swiftshader', 'swangle', 'vulkan', 'angle-egl')
RENDER_MODES = ('fast', 'remotion')
FAST_MANIFEST = KIT / 'pilot-manifest.json'


def normalize_render_mode(value):
    """Return a supported render mode, defaulting to fast."""
    mode = str(value or '').strip().lower()
    return mode if mode in RENDER_MODES else 'fast'


def flag(value, default):
    """Read a boolean config value that may be a JSON bool or a text flag."""
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in ('1', 'true', 'yes', 'on'):
        return True
    if text in ('0', 'false', 'no', 'off', ''):
        return False
    return default


def choose_render_path(render_mode, fast_ok, fallback):
    """Decide the film render path.

    Returns ``(path, reason)`` where path is ``'fast'``, ``'remotion'`` or
    ``'error'``. Fast failures fall back to Remotion only when allowed.
    """
    mode = normalize_render_mode(render_mode)
    if mode != 'fast':
        return 'remotion', 'renderMode is remotion'
    if fast_ok:
        return 'fast', 'fast renderer succeeded'
    if fallback:
        return 'remotion', 'fast renderer failed; fastFallback is on'
    return 'error', 'fast renderer failed; fastFallback is off'


def safe_concurrency(value):
    try:
        wanted = int(value)
    except (TypeError, ValueError):
        wanted = 4
    return max(1, min(wanted, 8, os.cpu_count() or 4))


def load_config():
    raw = {}
    if CONFIG_FILE.is_file():
        try:
            loaded = json.loads(CONFIG_FILE.read_text(encoding='utf-8'))
            raw = loaded if isinstance(loaded, dict) else {}
        except ValueError:
            raw = {}
    config = {**DEFAULTS, **{k: v for k, v in raw.items() if k in DEFAULTS}}
    for key in ('videoDir', 'scraperDir', 'scriptsDir'):
        path = Path(str(config[key])).expanduser()
        config[key] = path if path.is_absolute() else KIT / path
    for key in ('intro', 'outro'):
        path = Path(str(config[key])).expanduser()
        config[key] = path if path.is_absolute() else KIT / path
    config['presenter'] = str(config.get('presenter') or 'tanishka').strip().lower()
    config['presenterTakes'] = {
        str(name).strip().lower(): (path if (path := Path(str(value)).expanduser()).is_absolute() else KIT / path)
        for name, value in (config.get('presenterTakes') or {}).items()
    }
    shared = str(config.get('sharedDir') or '').strip()
    config['sharedDir'] = (Path(shared).expanduser() if shared else None)
    config['webBaseUrl'] = str(config['webBaseUrl']).rstrip('/')
    config['publicBaseUrl'] = str(config.get('publicBaseUrl') or '').rstrip('/')
    rules = Path(str(config.get('knowledgeRules') or '')).expanduser()
    config['knowledgeRules'] = rules if rules.is_absolute() else KIT / rules
    config['renderMode'] = normalize_render_mode(config.get('renderMode'))
    config['fastFallback'] = flag(config.get('fastFallback'), True)
    config['renderConcurrency'] = safe_concurrency(config.get('renderConcurrency'))
    gl = str(config.get('renderGl') or '').strip().lower()
    config['renderGl'] = gl if gl in GL_BACKENDS else ''
    image_format = str(config.get('renderImageFormat') or 'png').strip().lower()
    config['renderImageFormat'] = image_format if image_format in ('png', 'jpeg') else 'png'
    return config


class StageError(Exception):
    pass


class SeedUnavailable(Exception):
    """The one-call demo seed cannot be used; the manual flow still works."""


SEED_LOGIN_PATH = '/api/auth/login'
SEED_PATH = '/api/agency/demo-seed'
SEED_FIELDS = {
    'tenant': ('tenantId', 'tenant_id', 'tenant'),
    'lead_id': ('leadId', 'lead_id', 'lead'),
    'offer_path': ('offerPath', 'offer_path', 'offerUrl', 'offer_url'),
    'review_path': ('reviewPath', 'review_path', 'reviewUrl', 'review_url'),
    'showcase_url': ('demoUrl', 'demo_url', 'showcaseUrl', 'showcase_url'),
}


def _post_json(opener, url, payload, timeout=30):
    request = urllib.request.Request(
        url, data=json.dumps(payload).encode('utf-8'), method='POST',
        headers={'Content-Type': 'application/json', 'Accept': 'application/json'})
    with opener.open(request, timeout=timeout) as response:
        raw = response.read()
    return json.loads(raw.decode('utf-8')) if raw else {}


def normalize_seed(data):
    """Map a seed response (camelCase, snake_case or nested under ``seed``) to lead fields."""
    if not isinstance(data, dict):
        return {}
    payload = data.get('seed') if isinstance(data.get('seed'), dict) else data
    seed = {}
    for field, keys in SEED_FIELDS.items():
        for key in keys:
            value = payload.get(key)
            if value:
                seed[field] = str(value).strip()
                break
    return seed


def merge_seed(lead, seed):
    """Return only the seed values for fields the board does not already have.

    The manually entered board fields are overrides: a seed never replaces them.
    """
    updates = {}
    for field, value in (seed or {}).items():
        if not value or field not in FIELD_KEYS:
            continue
        if not str(lead.get(field) or '').strip():
            updates[field] = value
    return updates


def seed_demo(base_url, env, slug, tenant='', opener=None, timeout=30):
    """Log in as the agency operator and seed the demo in one call.

    Raises :class:`SeedUnavailable` when the endpoint is missing (404), the app
    cannot be reached or the response is unusable, so the caller can fall back to
    the manual demo flow without breaking the board.
    """
    base = str(base_url or '').rstrip('/')
    if not base.startswith(('http://', 'https://')):
        raise SeedUnavailable('webBaseUrl must be an http(s) URL to seed the demo.')
    email = env.get('LOOM_EMAIL')
    password = env.get('LOOM_PASSWORD')
    if not email or not password:
        raise SeedUnavailable('Set LOOM_EMAIL and LOOM_PASSWORD to seed the demo automatically.')
    if opener is None:
        opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    try:
        _post_json(opener, base + SEED_LOGIN_PATH, {'email': email, 'password': password}, timeout)
        payload = {'slug': slug}
        if tenant:
            payload['tenantId'] = tenant
        data = _post_json(opener, base + SEED_PATH, payload, timeout)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise SeedUnavailable(
                'Demo seeding endpoint is not available yet (404); using the manual demo flow.') from error
        raise SeedUnavailable(
            f'Demo seeding failed ({error.code}); using the manual demo flow.') from error
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise SeedUnavailable(
            'Demo seeding could not reach the app (' + type(error).__name__ +
            '); using the manual demo flow.') from error
    seed = normalize_seed(data)
    if not seed:
        raise SeedUnavailable('Demo seeding returned no fields; using the manual demo flow.')
    return seed


def is_agency_preview(link):
    """True for agency-console/preview URLs that must never reach a client video."""
    path = urlsplit(str(link or '')).path.lower()
    return path.startswith('/agency') or '/preview' in path


def client_demo_link(lead, public_base=''):
    """Pick the client-facing demo URL, ignoring any agency-preview link."""
    base = str(public_base or '').rstrip('/')
    slug = lead.get('slug') or ''
    fallback = base + '/showcase/' + slug if base and slug else ''
    candidate = str(lead.get('showcase_url') or '').strip()
    if candidate.startswith('/') and base:
        candidate = base + candidate
    if candidate.startswith(('http://', 'https://')) and not is_agency_preview(candidate):
        return candidate
    return fallback


def new_lead(company, **fields):
    lead = {
        'slug': slugify_danish(company),
        'company': company.strip(),
        'prospect_name': '',
        'city': '',
        'trade': '',
        'website': '',
        'gbp': '',
        'phone': '',
        'tenant': '',
        'lead_id': '',
        'offer_path': '',
        'review_path': '',
        'showcase_url': '',
        'youtube_url': '',
        'created': now(),
        'updated': now(),
        'stages': {stage: {'state': 'pending', 'detail': '', 'at': ''} for stage in STAGES},
    }
    for key, value in fields.items():
        if key in FIELD_KEYS and value is not None:
            lead[key] = str(value).strip()
    return lead


def presenter_take(config, presenter=None):
    """The chosen presenter's camera take, with a readable error when absent."""
    name = str(presenter or config.get('presenter') or 'tanishka').strip().lower()
    takes = config.get('presenterTakes') or {}
    if name not in takes:
        raise ValueError('Unknown presenter "' + name + '". Choose ' + ' or '.join(sorted(takes) or ['tanishka']) + '.')
    take = Path(takes[name])
    if not take.is_file():
        raise StageError('Missing camera take for the ' + name + ' version: ' + str(take))
    return take


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.RLock()
        self.data = self._load()

    def _load(self):
        try:
            value = json.loads(self.path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            value = {}
        if not isinstance(value, dict):
            value = {}
        leads = value.get('leads')
        return {'version': 1, 'leads': leads if isinstance(leads, dict) else {}}

    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        pending = self.path.with_suffix('.tmp')
        pending.write_text(json.dumps(self.data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        pending.replace(self.path)

    def all(self):
        with self.lock:
            return copy.deepcopy(self.data['leads'])

    def get(self, slug):
        with self.lock:
            lead = self.data['leads'].get(slug)
            return copy.deepcopy(lead) if lead else None

    def update(self, slug, change):
        with self.lock:
            lead = self.data['leads'].get(slug)
            if lead is None:
                return None
            change(lead)
            lead['updated'] = now()
            self._save()
            return copy.deepcopy(lead)

    def put(self, lead):
        with self.lock:
            self.data['leads'][lead['slug']] = lead
            self._save()
            return copy.deepcopy(lead)

    def remove(self, slug):
        with self.lock:
            removed = self.data['leads'].pop(slug, None)
            if removed:
                self._save()
            return removed is not None

    def import_csv(self, text):
        reader = csv.DictReader(io.StringIO(text.strip()))
        if not reader.fieldnames:
            raise ValueError('The CSV has no header row.')
        added, updated, skipped = [], [], []
        for index, row in enumerate(reader, 2):
            clean = {(key or '').strip().lower(): (value or '').strip()
                     for key, value in row.items() if key}
            values = {}
            for field, aliases in CSV_ALIASES.items():
                values[field] = next((clean[a] for a in aliases if clean.get(a)), '')
            company = values.pop('company')
            if not company:
                skipped.append({'row': index, 'reason': 'No company name'})
                continue
            try:
                slug = slugify_danish(company)
            except ValueError as error:
                skipped.append({'row': index, 'reason': str(error)})
                continue
            existing = self.get(slug)
            if existing:
                def merge(lead, values=values):
                    for key, value in values.items():
                        if value and key in FIELD_KEYS:
                            lead[key] = value
                self.update(slug, merge)
                updated.append(slug)
            else:
                self.put(new_lead(company, **values))
                added.append(slug)
        return {'added': added, 'updated': updated, 'skipped': skipped}


class Runner:
    def __init__(self, store, config, env):
        self.store = store
        self.config = config
        self.env = env
        self.lock = threading.Condition()
        self.log_lock = threading.Lock()
        self.queue = []
        self.job = None
        self.proc = None
        self.cancel = False
        self.last_line = ''
        self.thread = threading.Thread(target=self._loop, name='lead-runner', daemon=True)

    def start(self):
        if not self.thread.is_alive():
            self.thread.start()

    def submit(self, slug, stages=None, force=False, preview=False, approve=False, presenter=None):
        wanted = [stage for stage in STAGES if stage in (stages or STAGES)]
        if not wanted:
            raise ValueError('Choose at least one stage.')
        chosen = str(presenter or '').strip().lower() or None
        with self.lock:
            if self.job and self.job['slug'] == slug:
                raise ValueError('This lead is already running.')
            for queued in self.queue:
                if queued['slug'] == slug:
                    queued['stages'] = [s for s in STAGES if s in set(queued['stages']) | set(wanted)]
                    queued['force'] = queued['force'] or force
                    queued['preview'] = queued['preview'] or preview
                    queued['approve'] = queued['approve'] or approve
                    queued['presenter'] = queued.get('presenter') or chosen
                    self.lock.notify()
                    return {'queued': True, 'merged': True}
            self.queue.append({'slug': slug, 'stages': wanted, 'force': bool(force),
                               'preview': bool(preview), 'approve': bool(approve),
                               'presenter': chosen})
            self.lock.notify()
        return {'queued': True}

    def cancel(self):
        with self.lock:
            self.cancel = True
            self.queue.clear()
            proc = self.proc
            if proc and proc.poll() is None:
                proc.kill()
        return True

    def state(self):
        with self.lock:
            job = dict(self.job) if self.job else None
            return {'current': job, 'queued': [item['slug'] for item in self.queue],
                    'cancelling': self.cancel}

    def _loop(self):
        while True:
            with self.lock:
                while not self.queue:
                    self.lock.wait()
                job = self.queue.pop(0)
                self.job = job
                self.cancel = False
            try:
                self._run(job)
            except Exception as error:
                self._log(job['slug'], 'Runner error: ' + str(error))
            finally:
                with self.lock:
                    self.job = None
                    self.proc = None
                    self.cancel = False

    def _run(self, job):
        slug = job['slug']
        lead = self.store.get(slug)
        if not lead:
            self._log(slug, 'Lead no longer exists.')
            return
        for stage in job['stages']:
            state = (lead.get('stages', {}).get(stage) or {}).get('state')
            if state == 'passed' and not job['force']:
                self._log(slug, f'Skip {STAGE_LABELS[stage]}: already passed.')
                continue
            self._mark(slug, stage, 'running')
            self._log(slug, f'--- {STAGE_LABELS[stage]} started ---')
            started = time.time()
            try:
                getattr(self, '_stage_' + stage)(lead, job['force'])
            except StageError as error:
                self._mark(slug, stage, 'failed', str(error), time.time() - started)
                self._log(slug, f'--- {STAGE_LABELS[stage]} failed: {error} ---')
                return
            except Exception as error:
                detail = f'{type(error).__name__}: {error}'
                self._mark(slug, stage, 'failed', detail, time.time() - started)
                self._log(slug, f'--- {STAGE_LABELS[stage]} failed: {detail} ---')
                return
            elapsed = time.time() - started
            self._mark(slug, stage, 'passed', '', elapsed)
            self._log(slug, f'--- {STAGE_LABELS[stage]} passed in {elapsed:.1f}s ---')
            lead = self.store.get(slug)

    def _mark(self, slug, stage, state, detail='', seconds=None):
        def change(lead):
            entry = {'state': state, 'detail': detail, 'at': now()}
            if seconds is not None:
                entry['seconds'] = round(seconds, 1)
            lead.setdefault('stages', {})[stage] = entry
        self.store.update(slug, change)

    def _log(self, slug, line):
        path = DATA / 'logs' / (slug + '.log')
        path.parent.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime('%H:%M:%S')
        with self.log_lock:
            with path.open('a', encoding='utf-8') as stream:
                stream.write(f'[{stamp}] {line}\n')

    def _python(self):
        return str(self.config.get('python') or sys.executable)

    def _command(self, slug, command, cwd, timeout, extra_env=None):
        env = os.environ.copy()
        env.update(self.env)
        env.update(extra_env or {})
        env['PYTHONUTF8'] = '1'
        env.setdefault('PYTHONIOENCODING', 'utf-8')
        self._log(slug, '$ ' + ' '.join(str(part) for part in command))
        proc = subprocess.Popen([str(part) for part in command], cwd=str(cwd), env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                encoding='utf-8', errors='replace', bufsize=1)
        with self.lock:
            self.proc = proc
        expired = threading.Event()

        def stop():
            expired.set()
            if proc.poll() is None:
                proc.kill()

        timer = threading.Timer(timeout, stop)
        timer.start()
        last = ''
        try:
            if proc.stdout:
                for line in proc.stdout:
                    text = line.rstrip()
                    if text.strip():
                        last = text
                    self._log(slug, text)
            code = proc.wait()
        finally:
            timer.cancel()
            self.last_line = last
            with self.lock:
                self.proc = None
        if self.cancel:
            raise StageError('Cancelled by user.')
        if expired.is_set():
            raise StageError(f'Timed out after {timeout} seconds.')
        if code:
            raise StageError(f'Command exited with code {code}.')

    def _stage_assets(self, lead, force):
        slug = lead['slug']
        if not lead.get('city') or not lead.get('trade'):
            raise StageError('City and trade are required before scraping.')
        jobdir = DATA / 'jobs' / slug
        bundle = jobdir / 'sources' / slug / 'prospect_bundle.json'
        if bundle.is_file() and not force:
            self._log(slug, 'Reusing existing source bundle.')
        else:
            if not lead.get('website') and not lead.get('gbp'):
                raise StageError('Add a website or Google Business Profile link.')
            command = [self._python(), self.config['scraperDir'] / 'scrape_prospect.py',
                       '--name', lead['company'], '--city', lead['city'], '--trade', lead['trade'],
                       '--out', jobdir / 'sources', '--gbp-lang', 'da',
                       '--profile-dir', self.config['videoDir'] / 'out/.maps-profile']
            if lead.get('website'):
                command += ['--website', lead['website']]
            if lead.get('gbp'):
                command += ['--gbp', lead['gbp']]
            self._command(slug, command, self.config['scraperDir'], self.config['scrapeTimeoutSeconds'])
        if not bundle.is_file():
            raise StageError('The scraper produced no prospect_bundle.json.')
        data = json.loads(bundle.read_text(encoding='utf-8'))
        photos = len((data.get('assets') or {}).get('photos') or [])
        if photos != 3 and not self.config.get('allowPhotoFallback'):
            raise StageError(f'Found {photos} project photos; three verified projects are required.')
        if photos < 3:
            self._log(slug, f'Only {photos} project photos found; master fallback images will fill the rest.')

    def _seed_demo(self, lead):
        """Try the one-call seed endpoint; manual board fields always win."""
        slug = lead['slug']
        try:
            seed = seed_demo(self.config['webBaseUrl'], self.env, slug, lead.get('tenant') or '')
        except SeedUnavailable as error:
            self._log(slug, str(error))
            return {}
        updates = merge_seed(lead, seed)
        if updates:
            self.store.update(slug, lambda item: item.update(updates))
            self._log(slug, 'Demo seeded in one call: ' + ', '.join(sorted(updates)) + '.')
        else:
            self._log(slug, 'Demo seed returned no new fields; the existing board values were kept.')
        return updates

    def _stage_demo(self, lead, force):
        slug = lead['slug']
        jobdir = DATA / 'jobs' / slug
        jobdir.mkdir(parents=True, exist_ok=True)
        jobfile = jobdir / 'demo_job.json'
        result = jobdir / 'demo_result.json'
        self._seed_demo(lead)
        lead = self.store.get(slug) or lead
        job = {'company': lead['company'], 'workspace': slug,
               'website': lead.get('website') or '', 'tenant': lead.get('tenant') or ''}
        jobfile.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding='utf-8')
        result.unlink(missing_ok=True)
        command = [self._python(), KIT / 'demo_stage.py', '--job', jobfile, '--result', result,
                   '--scripts', self.config['scriptsDir'], '--create', '--compile-draft',
                   '--report', jobdir / 'knowledge_report.json']
        if (self.job or {}).get('approve') or self.config.get('approveKnowledge'):
            command.append('--approve')
        rules = Path(self.config.get('knowledgeRules') or '')
        if rules.is_file():
            command += ['--rules', rules]
        self._command(slug, command, KIT, self.config['demoTimeoutSeconds'],
                      {'LOOM_BASE_URL': self.config['webBaseUrl']})
        if not result.is_file():
            raise StageError('The demo step produced no result file.')
        data = json.loads(result.read_text(encoding='utf-8'))
        tenant = data.get('tenant') or ''
        if tenant:
            self.store.update(slug, lambda item: item.__setitem__('tenant', tenant))
        if not data.get('approved'):
            raise StageError(f'Knowledge is not approved for tenant {tenant}. '
                             f'Approve it in /agency/clients/{tenant}, then run again.')

    def _stage_screens(self, lead, force):
        slug = lead['slug']
        bundle = DATA / 'jobs' / slug / 'sources' / slug / 'prospect_bundle.json'
        if not bundle.is_file():
            raise StageError('Run Source assets first.')
        base = self.config['webBaseUrl']
        if not base.startswith(('http://', 'https://')):
            raise StageError('webBaseUrl must be an http(s) URL.')
        missing = [key for key in ('LOOM_EMAIL', 'LOOM_PASSWORD') if not self.env.get(key)]
        if missing:
            raise StageError('Set ' + ', '.join(missing) + ' in leads.env.')
        if not lead.get('tenant'):
            raise StageError('Run Demo setup first.')
        for key, label in (('lead_id', 'LOOM_LEAD'), ('offer_path', 'LOOM_OFFER_PATH'),
                           ('review_path', 'LOOM_REVIEW_PATH')):
            if not lead.get(key):
                raise StageError(f'Add {key} for this lead (used as {label}).')
        extra = {'LOOM_TENANT': lead['tenant'], 'LOOM_LEAD': lead['lead_id'],
                 'LOOM_OFFER_PATH': lead['offer_path'], 'LOOM_REVIEW_PATH': lead['review_path']}
        command = [self._python(), self.config['scriptsDir'] / 'customize_prospect_ui.py',
                   '--bundle', bundle, '--base-url', base,
                   '--source-slug', lead['slug'], '--source-name', lead['company']]
        if self.config.get('allowPhotoFallback'):
            command.append('--allow-photo-fallback')
        if self.config.get('fastCaptures'):
            command.append('--fast')
        self._command(slug, command, self.config['scriptsDir'],
                      self.config['captureTimeoutSeconds'], extra)
        props = self.config['videoDir'] / 'public/prospect' / slug / 'render_props.json'
        if not props.is_file():
            raise StageError('No render_props.json was produced.')
        data = json.loads(props.read_text(encoding='utf-8'))
        missing = sorted(SCREENS - set(data.get('appScreenshots') or {}))
        if missing:
            raise StageError('Missing app captures: ' + ', '.join(missing))

    def _stage_film(self, lead, force):
        slug = lead['slug']
        props = self.config['videoDir'] / 'public/prospect' / slug / 'render_props.json'
        if not props.is_file():
            raise StageError('Run App capture first.')
        preview = bool(self.job and self.job.get('preview'))
        intro = presenter_take(self.config, (self.job or {}).get('presenter'))
        outro = Path(self.config['outro'])
        takes = (intro,) if preview else (intro, outro)
        for take in takes:
            if not take.is_file():
                raise StageError('Missing camera take: ' + str(take))
        output = self.config['videoDir'] / 'out' / (slug + ('-preview.mp4' if preview else '.mp4'))
        render_mode = normalize_render_mode(self.config.get('renderMode'))
        fallback = flag(self.config.get('fastFallback'), True)
        render_path = 'remotion'
        if render_mode == 'fast':
            script = Path(self.config['scriptsDir']) / 'fast_composite.py'
            if not script.is_file():
                self._log(slug, 'Fast render unavailable: fast_composite.py was not found at '
                          + str(script) + '; using the Remotion render.')
            else:
                fast_ok, fast_error = self._fast_render(slug, script, props, output)
                render_path, _reason = choose_render_path(render_mode, fast_ok, fallback)
                if render_path == 'error':
                    raise StageError('Fast render failed: ' + fast_error)
                if render_path == 'remotion' and not fast_ok:
                    self._log(slug, 'Fast render failed: ' + fast_error
                              + '; falling back to the Remotion render')
        if render_path == 'remotion':
            concurrency = safe_concurrency(self.config.get('renderConcurrency'))
            gl = self.config.get('renderGl') or ''
            image_format = self.config.get('renderImageFormat') or 'png'
            self._log(slug, f'Render settings: {concurrency} tabs, gl={gl or "default"}, image={image_format}')
            command = [self._python(), self.config['scriptsDir'] / 'render_prospect.py',
                       '--props', props, '--output', output, '--intro', intro, '--outro', outro,
                       '--caller', str((self.job or {}).get('presenter') or self.config['presenter']).lower().strip(),
                       '--concurrency', concurrency, '--image-format', image_format]
            if gl:
                command += ['--gl', gl]
            if preview:
                command.append('--preview')
            self._command(slug, command, self.config['videoDir'], self.config['renderTimeoutSeconds'])
            if not output.is_file() or not output.stat().st_size:
                raise StageError('The renderer produced no video.')
        self._log(slug, 'Render path used: ' + render_path)
        self.store.update(slug, lambda item: item.__setitem__('renderPath', render_path))

    def _fast_render(self, slug, script, props, output):
        """Run the fast composite; return (ok, last error line)."""
        master = self.config['videoDir'] / 'out/master/intro/body.mp4'
        plates = self.config['videoDir'] / 'out/plate-lab'
        command = [self._python(), script, '--manifest', FAST_MANIFEST, '--props', props,
                   '--out', output, '--master', master, '--mode', 'fast']
        if plates.is_dir():
            command += ['--plates', plates]
        try:
            self._command(slug, command, self.config['videoDir'], self.config['renderTimeoutSeconds'])
        except StageError as error:
            return False, (self.last_line or str(error)).strip()
        if not output.is_file() or not output.stat().st_size:
            return False, 'fast_composite.py exited without writing ' + output.name
        return True, ''

    def _stage_publish(self, lead, force):
        slug = lead['slug']
        movie = self.config['videoDir'] / 'out' / (slug + '.mp4')
        if not movie.is_file():
            raise StageError('Render the video first.')
        base = str(self.config.get('publicBaseUrl') or '').rstrip('/')
        link = client_demo_link(lead, base)
        if lead.get('showcase_url') and link != lead['showcase_url']:
            self._log(slug, 'Ignoring an agency-preview link for the video description; using '
                      + (link or 'none') + '.')
        if not link.startswith(('http://', 'https://')) or 'localhost' in link or '127.0.0.1' in link:
            raise StageError('Set a public client demo link (publicBaseUrl or the lead field).')
        result = DATA / 'jobs' / slug / 'youtube_result.json'
        result.unlink(missing_ok=True)
        command = [self._python(), KIT / 'youtube_stage.py', '--video', movie,
                   '--company', lead['company'], '--demo-link', link, '--result', result,
                   '--privacy', self.config.get('youtubePrivacy') or 'unlisted']
        youtube_missing = youtube_credentials_missing(read_env())
        if youtube_missing:
            command.append('--dry-run')
            self._log(slug, 'YouTube credentials missing (' + ', '.join(youtube_missing)
                      + '); publish runs as a DRY RUN - nothing is uploaded.')
        self._command(slug, command, KIT, self.config['publishTimeoutSeconds'])
        if not result.is_file():
            raise StageError('The publish stage produced no result.')
        data = json.loads(result.read_text(encoding='utf-8'))
        url = data.get('watch_url') or ''
        if data.get('dry_run'):
            self._log(slug, 'Publish dry run finished; no YouTube URL was produced.')
        self.store.update(slug, lambda item: item.__setitem__('youtube_url', url))


def read_log(slug, offset):
    path = DATA / 'logs' / (slug + '.log')
    if not SLUG.fullmatch(slug) or not path.is_file():
        return '', 0
    size = path.stat().st_size
    offset = max(0, min(int(offset or 0), size))
    with path.open('rb') as stream:
        stream.seek(offset)
        chunk = stream.read(65536)
    return chunk.decode('utf-8', 'replace'), offset + len(chunk)


def log_size(slug):
    path = DATA / 'logs' / (slug + '.log')
    return path.stat().st_size if path.is_file() else 0


def artifacts_for(config, slug):
    video = Path(config['videoDir'])
    folder = video / 'public/prospect' / slug
    props_file = folder / 'render_props.json'
    result = {'bundle': None, 'props': None, 'video': None, 'preview': None, 'images': [], 'knowledge': None}
    bundle = DATA / 'jobs' / slug / 'sources' / slug / 'prospect_bundle.json'
    report_file = DATA / 'jobs' / slug / 'knowledge_report.json'
    if report_file.is_file():
        try:
            report = json.loads(report_file.read_text(encoding='utf-8'))
        except ValueError:
            report = {}
        result['knowledge'] = {'problems': report.get('problems') or [],
                               'counts': (report.get('review') or {}).get('counts') or {},
                               'warnings': (report.get('review') or {}).get('warnings') or []}
    if SLUG.fullmatch(slug):
        result['bundle'] = str(bundle) if bundle.is_file() else None
        result['props'] = str(props_file) if props_file.is_file() else None
        for key in ('video', 'preview'):
            name = slug + ('-preview.mp4' if key == 'preview' else '.mp4')
            path = video / 'out' / name
            result[key] = f'/media/{slug}/{key}' if path.is_file() else None
        if props_file.is_file():
            try:
                props = json.loads(props_file.read_text(encoding='utf-8'))
            except ValueError:
                props = {}
            assets = (props.get('prospect') or {}).get('assets') or {}
            images = []
            if assets.get('site_hero'):
                images.append({'label': 'Homepage', 'path': assets['site_hero']})
            for name, path in sorted((props.get('appScreenshots') or {}).items()):
                images.append({'label': name, 'path': path})
            result['images'] = images
    return result


def _port_open(url, timeout=0.6):
    try:
        parts = urlsplit(url)
        if not parts.hostname:
            return False
        port = parts.port or (443 if parts.scheme == 'https' else 80)
        with socket.create_connection((parts.hostname, port), timeout=timeout):
            return True
    except (OSError, ValueError):
        return False


def system_checks(config, env):
    checks = [
        {'id': 'python', 'label': 'Python', 'ok': sys.version_info >= (3, 10),
         'detail': sys.version.split()[0]},
        {'id': 'node', 'label': 'Node', 'ok': shutil.which('node') is not None,
         'detail': shutil.which('node') or 'not on PATH'},
        {'id': 'ffmpeg', 'label': 'FFmpeg', 'ok': shutil.which('ffmpeg') is not None and shutil.which('ffprobe') is not None,
         'detail': shutil.which('ffmpeg') or 'not on PATH'},
        {'id': 'renderer', 'label': 'Renderer deps',
         'ok': (Path(config['videoDir']) / 'node_modules').is_dir(),
         'detail': str(Path(config['videoDir']) / 'node_modules')},
        {'id': 'web', 'label': 'Demo app', 'ok': _port_open(config['webBaseUrl']),
         'detail': config['webBaseUrl']},
    ]
    youtube_missing = [key for key in ('YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN')
                       if not env.get(key)]
    checks.append({'id': 'youtube', 'label': 'YouTube',
                   'ok': not youtube_missing,
                   'detail': 'OAuth refresh token' if not youtube_missing else 'missing: ' + ', '.join(youtube_missing)})
    public = str(config.get('publicBaseUrl') or '')
    checks.append({'id': 'public', 'label': 'Client link', 'ok': bool(public),
                   'detail': public or 'set publicBaseUrl for the demo link'})
    credentials = all(env.get(key) for key in ('LOOM_EMAIL', 'LOOM_PASSWORD'))
    owner = [key for key in ('DEMO_OWNER_NAME', 'DEMO_OWNER_PHONE', 'DEMO_OWNER_EMAIL', 'DEMO_INITIAL_PASSWORD')
             if not env.get(key)]
    checks.append({'id': 'credentials', 'label': 'Demo credentials', 'ok': credentials,
                   'detail': 'LOOM_EMAIL and LOOM_PASSWORD' if not credentials
                   else ('owner fields missing: ' + ', '.join(owner) if owner else 'set')})
    shared = config.get('sharedDir')
    checks.append({'id': 'shared', 'label': 'Shared folder', 'ok': bool(shared and Path(shared).is_dir()),
                   'detail': str(shared) if shared else 'optional, not configured'})
    return checks


def summary(lead):
    return {
        'slug': lead['slug'],
        'company': lead.get('company', ''),
        'city': lead.get('city', ''),
        'trade': lead.get('trade', ''),
        'tenant': bool(lead.get('tenant')),
        'showcase': lead.get('showcase_url') or '',
        'youtube': lead.get('youtube_url') or '',
        'updated': lead.get('updated', ''),
        'stages': {stage: lead.get('stages', {}).get(stage, {'state': 'pending'})
                   for stage in STAGES},
    }
