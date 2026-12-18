"""Read-only checks and explicitly requested Agency actions for run_outreach."""
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen
from http.client import HTTPSConnection

from PIL import Image, ImageDraw, ImageStat
from playwright.sync_api import sync_playwright


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(stream):
    sha = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b''):
        sha.update(block)
    return sha.hexdigest()


def sha(path):
    with path.open('rb') as f:
        return digest(f)


def phone(raw):
    value = re.sub('[ -]', '', raw)
    require(re.fullmatch(r'(?:\+45)?[0-9]{8}', value), 'Use a Danish number with eight digits.')
    return '+45' + value[-8:]


def message(name, link):
    body = f'Hej {name}, tak for snakken. Her er videoen og jeres AI-demo fra Scalix Elite: {link}'
    basic = "@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉÄÖÑÜ§¿äöñüà¤¡"
    extra = '^{}\\[~]|€'
    units = 0
    for c in body:
        require(c in basic or c in extra or re.fullmatch(r'[A-Za-z0-9 !"%&\x27()*+,./:;<=>?#-]', c),
                'Non-GSM character. Review SMS manually.')
        units += 2 if c in extra else 1
    require(units <= 306, 'SMS exceeds two segments.')
    return {'body': body, 'gsm_units': units, 'segments': 1 if units <= 160 else 2}


def inspect_images(root, paths, sheet):
    board = Image.new('RGB', (960, 174*((len(paths)+2)//3)), '#202020')
    draw = ImageDraw.Draw(board)
    hashes = {}
    for i, (label, rel) in enumerate(paths.items()):
        file = (root/rel).resolve()
        require(file.is_relative_to(root.resolve()) and file.is_file(), 'Missing or mismatched '+label)
        with Image.open(file) as im:
            require(min(im.size) >= 300, 'Small '+label)
            if label.startswith('ui-'):
                require(im.size == (2880,1800), 'Expected 2x UI '+label)
            im.thumbnail((312,148))
            require(ImageStat.Stat(im.convert('L')).stddev[0] > 3, 'Blank '+label)
            x, y = i%3*320, i//3*174
            board.paste(im, (x,y))
            draw.text((x+4,y+150), label, fill='white')
        hashes[label] = sha(file)
    photos = [h for k,h in hashes.items() if k.startswith('photo')]
    require(len(set(photos)) == len(photos), 'Duplicate project photos.')
    board.save(sheet, quality=90)
    return hashes


def check_video(movie, folder):
    streams = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams',
                                                 '-of','json',movie]))['streams']
    v = next(s for s in streams if s['codec_type']=='video')
    a = next(s for s in streams if s['codec_type']=='audio')
    require((v['width'],v['height'],v['codec_name'],v['r_frame_rate'],int(v['nb_frames'])) ==
            (1920,1080,'h264','30/1',9177), 'Video format or frame count mismatch.')
    require(a['codec_name']=='aac' and all(abs(float(s['duration'])-305.9)<.05 for s in (v,a)),
            'Audio/video duration or codec mismatch.')
    times = [4,7,15,21,30,43,55,98,127,145,160,169,181,190,197,234,241,250,279,296,301]
    select = '+'.join('eq(n\\,%d)' % (t*30) for t in times)
    result = subprocess.run(['ffmpeg','-nostdin','-y','-hide_banner','-xerror','-threads','2',
        '-i',movie,'-vf',f'blackdetect=d=0.5:pix_th=0.04,select={select},scale=384:216,tile=3x7',
        '-frames:v','1','-update','1',folder/'film.jpg','-map','0:v','-map','0:a','-f','null','-'],
        stderr=subprocess.PIPE, text=True, check=True)
    require('black_start:' not in result.stderr, 'Review extended black frames in film.')
    return {'frames':9177,'duration':float(v['duration']),'samples_seconds':times}


KNOWLEDGE_REVIEW = """() => {
  const details = [...document.querySelectorAll('details')].find(d => d.textContent.includes('Review extracted knowledge'));
  const sections = {};
  if (details) {
    details.open = true;
    for (const heading of details.querySelectorAll('h4')) {
      const list = heading.nextElementSibling;
      if (list && list.tagName === 'UL') sections[heading.textContent.trim()] = [...list.querySelectorAll('li')].map(li => li.textContent.trim());
    }
  }
  const counts = {};
  for (const cell of document.querySelectorAll('dl > div')) {
    const label = cell.querySelector('dt')?.textContent.trim();
    const value = cell.querySelector('dd')?.textContent.trim();
    if (label && value) counts[label] = parseInt(value.replace(/[^0-9]/g, ''), 10) || 0;
  }
  const warnings = [...document.querySelectorAll('.notice-warning p')].map(p => p.textContent.trim()).filter(t => t && t !== 'Review notes');
  const summary = document.querySelector('div.surface-raised p')?.textContent.trim() || '';
  const badge = document.querySelector('div.surface-raised span')?.textContent.trim() || '';
  return {counts, warnings, summary, badge, sections};
}"""

DEFAULT_KNOWLEDGE_RULES = {
    'minimums': {'Services': 1, 'FAQs': 1, 'Rules': 1, 'Questions': 1},
    'require_sections': ['Services', 'Guardrails', 'Qualification'],
    'forbidden': ['lorem ipsum', 'placeholder', 'todo', 'dansk byg', 'undefined', 'null'],
    'require_terms': [],
    'max_warnings': 0,
    'forbid_fallback': True,
}


def knowledge_problems(review, rules=None):
    rules = {**DEFAULT_KNOWLEDGE_RULES, **(rules or {})}
    problems = []
    for label, minimum in (rules.get('minimums') or {}).items():
        count = (review.get('counts') or {}).get(label, 0)
        if count < int(minimum):
            problems.append(f'{label}: {count} < {minimum}')
    sections = review.get('sections') or {}
    for title in rules.get('require_sections') or []:
        if not sections.get(title):
            problems.append('missing section: ' + title)
    lines = [review.get('summary') or ''] + list(review.get('warnings') or [])
    for items in sections.values():
        lines.extend(items)
    text = ' '.join(lines).casefold()
    for term in rules.get('forbidden') or []:
        if re.search(r'(?<![a-zæøå])' + re.escape(term.casefold()) + r'(?![a-zæøå])', text):
            problems.append('forbidden text: ' + term)
    for term in rules.get('require_terms') or []:
        if term and term.casefold() not in text:
            problems.append('missing required term: ' + term)
    warnings = review.get('warnings') or []
    if len(warnings) > int(rules.get('max_warnings', 0)):
        problems.append(f'{len(warnings)} review warnings')
    if rules.get('forbid_fallback') and 'fallback' in (review.get('badge') or '').casefold():
        problems.append('AI compilation fell back')
    return problems


def agency(job, create=False, compile_draft=False, approve=False, rules=None, report_path=None):
    base = (os.getenv('LOOM_BASE_URL') or 'http://localhost:3111').rstrip('/')
    require(re.fullmatch(r'https?://[^/\s]+', base), 'LOOM_BASE_URL must be an http(s) origin.')
    name, slug = job['company'], job['workspace']
    require(os.getenv('LOOM_EMAIL') and os.getenv('LOOM_PASSWORD'), 'Set LOOM_EMAIL and LOOM_PASSWORD.')
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--single-process','--disable-gpu'])
        page = browser.new_page()
        page.set_default_timeout(12000)
        res = page.request.post(base+'/api/auth/login', headers={'Origin':base},
            data={'email':os.environ['LOOM_EMAIL'],'password':os.environ['LOOM_PASSWORD']},
            max_redirects=0)
        require(res.ok,'Agency login failed.')
        def lookup():
            page.goto(base+'/agency',wait_until='domcontentloaded')
            page.get_by_text('Clients & Demos',exact=True).first.wait_for()
            options = page.locator('select option').evaluate_all('els=>els.map(e=>[e.textContent.trim(),e.value])')
            for label, uid in options:
                if label == f'{name} (/{slug})':
                    require(re.fullmatch('[0-9a-fA-F-]{36}',uid),'Invalid tenant ID.')
                    return uid
                require(not label.endswith(f' (/{slug})') and not label.startswith(name+' (/'),
                        'Name or workspace slug already belongs to another demo.')
        uid = lookup()
        if not uid and create:
            require(re.fullmatch('[a-z0-9][a-z0-9-]{1,46}[a-z0-9]', slug), 'Workspace slug must be 3–48 characters.')
            page.goto(base+'/agency/clients/new')
            require(page.url==base+'/agency/clients/new','Unexpected Agency redirect.')
            fields = dict(name=name,slug=slug,ownerName=os.environ['DEMO_OWNER_NAME'],
                          ownerPhone=os.environ['DEMO_OWNER_PHONE'],ownerEmail=os.environ['DEMO_OWNER_EMAIL'],
                          initialPassword=os.environ['DEMO_INITIAL_PASSWORD'])
            for field,value in fields.items():
                page.locator(f'[name="{field}"]').fill(value)
            page.locator('[name="defaultLanguage"]').select_option('da-DK')
            page.get_by_role('button',name='Create workspace').click()
            page.wait_for_url(re.compile(r'/agency/clients/[0-9a-f-]{36}$'))
            uid = lookup()
        require(uid,'No matching demo. Check Agency or explicitly provision a demo.')
        require(not job.get('tenant') or uid==job['tenant'],'Workspace ID changed. Review before proceeding.')
        page.goto(base+'/agency/clients/'+uid)
        page.locator('#workspace-studio-tab-knowledge').click()
        page.locator('#brain-website').wait_for()
        approved = page.get_by_text('Live in the shared knowledge base',exact=False)
        draft = page.get_by_role('button',name='Approve for chat and voice')
        if not approved.count() and compile_draft and not draft.count():
            require(job['website'],'Add verified owner knowledge manually for Maps-only prospects.')
            page.locator('#brain-website').fill(job['website'])
            page.get_by_role('button',name='Compile draft').click()
            draft.wait_for(timeout=100000)
        if draft.count():
            review = page.evaluate(KNOWLEDGE_REVIEW)
            problems = knowledge_problems(review, rules)
            if report_path:
                Path(report_path).write_text(json.dumps({'review': review, 'problems': problems},
                                                        ensure_ascii=False, indent=2), encoding='utf-8')
            require(not problems, 'Knowledge review failed: ' + '; '.join(problems))
            if approve:
                draft.first.click()
                approved.first.wait_for(timeout=30000)
        return uid, approved.is_visible()


def verify_public(job, video_hash):
    link = job['link']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--single-process','--disable-gpu'])
        page = browser.new_page(viewport={'width':390,'height':844})
        page.set_default_timeout(15000)
        response = page.goto(link,wait_until='domcontentloaded')
        require(response and response.ok and page.url.rstrip('/')==link,'Unexpected showcase page or redirect.')
        video = page.locator('.showcase-video-dialog video').first
        video.wait_for()
        title = page.locator('.showcase-video-heading h2').inner_text().strip()
        require(title in ('Se hvad vi har bygget til '+job['company'],
                          'See what we built for '+job['company']), 'Wrong company on showcase.')
        src = video.locator('source').first.evaluate('s=>s.src')
        url = urlsplit(src)
        require(url.scheme=='https' and url.path.endswith('/'+job['workspace']+'.mp4'),
                'Showcase must load the matching slug MP4 over HTTPS.')
        page.wait_for_function("()=>document.querySelector('.showcase-video-dialog video').readyState>=1")
        require(abs(video.evaluate('v=>v.duration')-305.9)<.1,'Wrong remote film duration.')
        page.locator('.showcase-video-close').first.click()
        page.wait_for_url(re.compile(r'view=assistant.*panel=chat'))
        require(page.url.startswith(link+'?'),'Wrong chat workspace.')
        browser.close()
    with urlopen(src,timeout=40) as stream:
        require(stream.headers.get_content_type()=='video/mp4' and digest(stream)==video_hash,
                'Published media differs from the approved MP4.')


def upload_signed(file, slug, signed_url):
    # Never print or persist bearer URLs. Do not follow redirects with write credentials.
    target = urlsplit(signed_url)
    require(target.scheme=='https' and target.hostname and not target.username and target.query
            and target.path.endswith('/'+slug+'.mp4') and not target.fragment,
            'Use an HTTPS signed PUT URL for the exact workspace MP4.')
    client = HTTPSConnection(target.hostname,target.port or 443,timeout=180)
    try:
        with file.open('rb') as body:
            client.request('PUT',target.path+'?'+target.query,body,
                           {'Content-Length':str(file.stat().st_size),'Content-Type':'video/mp4',
                            'If-None-Match':'*'})
        status = client.getresponse().status
        require(status in (200,201,204),f'Upload HTTP {status}. Check object, signing and permissions before retrying.')
    finally:
        client.close()
