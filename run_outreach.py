"""Resumable Mac outreach preparation. No SMS dispatch or automatic deployment."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
VIDEO = ROOT/'loom-engine/video'
SCRAPER = ROOT/'loom-engine/scraper'
SCRIPTS = VIDEO/'scripts'
PUBLIC = VIDEO/'public'
JOBS = VIDEO/'out/outreach'
sys.path[:0] = [str(SCRIPTS), str(SCRAPER)]
from scrape_prospect import slugify_danish
from outreach_checks import agency, check_video, inspect_images, message, phone, require, sha, verify_public, upload_signed

STEPS = ['assets','demo','screens','film','publication','conversation','sms']


def signature(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def save(file, obj):
    tmp = file.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2)+'\n')
    tmp.replace(file)


def load(file):
    return json.loads(file.read_text())


def url(value):
    if not value:
        return ''
    u = urlsplit(value)
    require(u.scheme in ('https','http') and u.hostname and not u.username,'Use a complete website or Maps link.')
    return value


def identity(job, data):
    require(data['meta']['slug']==job['slug'] and data['company']['name']==job['company'],
            'Prospect name or slug mismatch. Do not reuse another company’s assets.')
    for key in ('city','trade'):
        require(data['company'][key]==job[key],'Mismatched '+key)
    for field, raw in [('website',data['company'].get('website_url')),('gbp',data.get('gbp',{}).get('url'))]:
        if raw and job[field]:
            require(raw.rstrip('/')==job[field].rstrip('/'),'Source changed: '+field)


def images(job, data, folder, props=False):
    identity(job,data)
    assets = data['assets']
    paths = {}
    if assets.get('site_hero'):
        paths['website'] = assets['site_hero']
    for lang,cap in data.get('gbp',{}).get('captures',{}).items():
        require(lang in ('da','en'),'Unknown listing locale.')
        paths['maps-'+lang] = f'gbp_card_{lang}.png' if props else cap['screenshot']
    require(paths,'No usable homepage or Maps screenshot. Fix links and retry --refresh.')
    for i,item in enumerate(assets['photos']):
        paths['photo'+str(i+1)] = item['file']
    if props:
        prefix = 'prospect/'+job['slug']+'/'
        paths.update({'ui-'+k:v for k,v in props['appScreenshots'].items()})
        for k,v in list(paths.items()):
            if not k.startswith('maps-'):
                require(v.startswith(prefix),'Foreign prospect path '+k)
                paths[k] = v[len(prefix):]
        for lang in ('da','en'):
            require((folder/f'gbp_card_{lang}.png').exists()==('maps-'+lang in paths),
                    'Stale or missing Maps card. Recapture the prospect.')
        require((folder/'website_home.png').exists()==('website' in paths) and not (folder/'site_hero.png').exists(),
                'Stale or missing website. Recapture the prospect.')
    return paths


def run(script, *args):
    subprocess.run([sys.executable,str(script),*map(str,args)],cwd=ROOT,check=True,
                   env={**os.environ,'LOOM_SINGLE':'1'})


def import_windows_render(folder, props, slug, movie):
    from outreach_review import transfer, inventory
    data, result = transfer(slug)
    require(result and data.get('state') == 'ready', 'Wait for the Windows render in the review dashboard.')
    receipt = load(result/'status.json')
    require(inventory(props.parent, slug) == data.get('files'), 'The prospect captures changed. Queue a new Windows render.')
    source = result/'video.mp4'
    require(source.is_file() and source.resolve() == source, 'Returned MP4 is missing.')
    digest = receipt.get('sha256')
    require(isinstance(digest, str) and re.fullmatch(r'[a-f0-9]{64}', digest), 'Invalid worker receipt.')
    if movie.is_file() and sha(movie) == digest:
        return digest
    temporary = movie.with_suffix('.windows.partial')
    try:
        shutil.copyfile(source, temporary)
        require(sha(temporary) == digest, 'The returned MP4 checksum did not match.')
        temporary.replace(movie)
    finally:
        temporary.unlink(missing_ok=True)
    return digest


def process(args, job, folder):
    slug = job['slug']
    statefile = folder/'status.json'
    state = load(statefile) if statefile.exists() else {}
    state.pop('sms',None)
    state['steps'] = {key:'pending' for key in STEPS}
    state['link'] = job['link']
    def write(note):
        state['next'] = note
        save(statefile,state)
    def step(key):
        state['current'] = key
        write('Running '+key)
    def done(key):
        state['steps'][key]='passed'
        write('Completed '+key)
    def review(key, content, instruction):
        token = key+'-'+signature([job,content])[:12]
        if args.review==token:
            state[key+'_review'] = token
        require(state.get(key+'_review')==token, instruction+' Then repeat with --review '+token)
    try:
        step('assets')
        require(job['city'].strip() and job['trade'].strip(),
                'Add verified city and trade in job.json, then resume. Do not guess.')
        bundle = folder/'sources'/slug/'prospect_bundle.json'
        request_key = signature([job[k] for k in ('website','gbp','company','city','trade')])
        if args.refresh or not bundle.exists() or state.get('request_key')!=request_key:
            require(job['website'] or job['gbp'],'Supply a website or GBP link.')
            state.pop('request_key',None)
            write('Collecting sources')
            flags = []
            for k in ('website','gbp'):
                if job[k]:
                    flags += ['--'+k,job[k]]
            run(SCRAPER/'scrape_prospect.py','--name',job['company'],'--city',job['city'],
                '--trade',job['trade'],*flags,'--out',folder/'sources','--gbp-lang','da',
                '--profile-dir',VIDEO/'out/.maps-profile')
            state['request_key']=request_key
        data = load(bundle)
        paths = images(job,data,bundle.parent)
        hashes = inspect_images(bundle.parent,paths,folder/'assets.jpg')
        require(len(data['assets']['photos'])==3,
                'Need three verified projects. Replace missing files and manifest entries in '+str(bundle))
        for other in JOBS.glob('*/status.json'):
            if other.parent != folder:
                previous = load(other).get('asset_hashes',{})
                require(not set(previous.values()).intersection(hashes.values()),
                        'An image matches another prospect: '+other.parent.name+'. Check sources.')
        state['asset_hashes'] = hashes
        source = signature([data,hashes])
        review('assets',source,'Inspect assets.jpg and the source manifest for the right business, address and jobs.')
        done('assets')
        step('demo')
        uid, approved = agency(job,args.create_demo,args.compile_draft)
        if not job.get('tenant'):
            job['tenant'] = uid
            save(folder/'job.json',job)
            # Adding the verified tenant must not invalidate the source review.
            state['assets_review'] = 'assets-'+signature([job,source])[:12]
        require(approved,'Review Knowledge in /agency/clients/'+uid+' and approve accurate facts before resuming.')
        done('demo')
        step('screens')
        props = PUBLIC/'prospect'/slug/'render_props.json'
        capture_key = signature([source,uid,sha(SCRIPTS/'customize_prospect_ui.py'),
                                 [os.getenv(k) for k in ('LOOM_LEAD','LOOM_OFFER_PATH','LOOM_REVIEW_PATH')]])
        if args.recapture or state.get('capture_key')!=capture_key or not props.exists():
            for k in ('LOOM_LEAD','LOOM_OFFER_PATH','LOOM_REVIEW_PATH'):
                require(os.getenv(k),'Set '+k+' for this demo.')
            os.environ['LOOM_TENANT']=uid
            state.pop('capture_key',None)
            write('Capturing demo screens')
            run(SCRIPTS/'customize_prospect_ui.py','--bundle',bundle)
            state['capture_key']=capture_key
        p = load(props)
        paths = images(job,p['prospect'],props.parent,p)
        shots = inspect_images(props.parent,paths,folder/'screens.jpg')
        for label in ('website','maps-da','maps-en'):
            require(shots.get(label)==hashes.get(label),'Mismatched capture '+label)
        for other in (PUBLIC/'prospect').glob('*/render_props.json'):
            if other.parent != props.parent:
                previous = load(other)['prospect']['assets']
                for item in previous['photos']:
                    old = PUBLIC/item['file']
                    if old.is_file():
                        require(sha(old) not in shots.values(), 'Project photo reused from '+other.parent.name)
        review('screens',[source,p,shots],'Inspect screens.jpg and full UI for old names, private details and prices.')
        done('screens')
        step('film')
        movie = VIDEO/'out'/(slug+'.mp4')
        deps = [VIDEO/'out/master/intro/body.mp4',PUBLIC/'audio/calm_documentary_bed.wav',
                PUBLIC/'english.json',PUBLIC/'timeline_words.json']
        for base in (VIDEO/'src',SCRIPTS,PUBLIC/'master',PUBLIC/'opening'):
            deps.extend(sorted(f for f in base.rglob('*') if f.is_file() and '__pycache__' not in f.parts))
        if getattr(args, 'windows_render', False):
            digest = import_windows_render(folder, props, slug, movie)
            if state.get('movie') != digest or state.get('render_key') != 'windows-' + digest:
                state['qa'] = check_video(movie, folder)
            state['movie'] = digest
            state['render_key'] = 'windows-' + digest
        else:
            for pattern in ('Movie*15-12-26*5.53*3.mov','Movie*15-12-26*1.56*2.mov'):
                takes = list((Path.home()/'Downloads').glob(pattern))
                require(len(takes)==1,'Expected one camera take in Downloads for '+pattern)
                deps.extend(takes)
            render_key = signature([p,shots,[(str(f),f.stat().st_size,f.stat().st_mtime_ns) for f in deps]])
            if args.rerender or state.get('render_key')!=render_key or not movie.exists() or sha(movie)!=state.get('movie'):
                run(SCRIPTS/'render_prospect.py','--props',props)
                state['qa'] = check_video(movie,folder)
                state['movie'] = sha(movie)
                state['render_key'] = render_key
        review('film',state['movie'],'Watch '+str(movie)+' and inspect film.jpg for wrong branding and captions.')
        done('film')
        step('publication')
        staged = folder/(job['workspace']+'.mp4')
        if not staged.exists() or sha(staged)!=state['movie']:
            tmp = folder/'staged.partial'
            shutil.copyfile(movie,tmp)
            tmp.replace(staged)
        if args.upload and state.get('uploaded')!=state['movie']:
            upload_signed(staged,job['workspace'],os.getenv('OUTREACH_SIGNED_PUT',''))
            state['uploaded']=state['movie']
            write('Upload accepted. Checking published showcase.')
        require(args.verify_live or args.upload,'Publish '+str(staged)+' on the configured media host. Resume with --verify-live.')
        verify_public(job,state['movie'])
        done('publication')
        step('conversation')
        review('conversation',state['movie'],'Test public voice, chat, prices and @human. Keep --verify-live.')
        done('conversation')
        step('sms')
        state['sms'] = dict(recipient=job['phone'],**message(job['company'],job['link']))
        done('sms')
        write('Draft ready. Confirm recipient and authorization separately. No message sent.')
        print(state['sms']['body'])
        return 0
    except Exception as exc:
        state['steps'][state['current']]='blocked'
        recovery = {
            'assets':'Check website and Maps reachability. Retry --refresh.',
            'demo':'Check Agency login and existing demo before retrying creation. Review Knowledge.',
            'screens':'Check port 3111, demo access, sample lead, offer and review paths. Retry --recapture.',
            'film':'Check FFmpeg, camera takes and archived body. Retry --rerender.',
            'publication':'Check the public slug, HTTPS media and chat route. Retry --verify-live.'}
        note = (str(exc) if isinstance(exc,ValueError) else
                type(exc).__name__+'. '+recovery.get(state['current'],'Inspect the current step.'))
        write(note)
        return 2
    finally:
        print(statefile)
        print(state['next'])


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--company')
    group.add_argument('--resume')
    for key in ('website','gbp','city','trade','phone','workspace','review'):
        parser.add_argument('--'+key,default='')
    for key in ('refresh','create-demo','compile-draft','recapture','rerender','verify-live','upload','status','windows-render'):
        parser.add_argument('--'+key,action='store_true')
    args=parser.parse_args()
    os.umask(0o077)
    slug=args.resume or slugify_danish(args.company)
    require(re.fullmatch('[a-z0-9-]+',slug),'Invalid prospect slug.')
    folder=JOBS/slug
    folder.mkdir(parents=True,exist_ok=True)
    with (JOBS/'.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        path=folder/'job.json'
        if args.status:
            print((folder/'status.json').read_text())
            return 0
        if args.company:
            require(not path.exists(),'Job exists. Use --resume '+slug)
            require(args.website or args.gbp,'Supply --website or --gbp.')
            workspace=args.workspace or slug
            require(re.fullmatch('[a-z0-9-]+',workspace),'Invalid demo slug.')
            job=dict(company=args.company.strip(),phone=phone(args.phone),slug=slug,
                     website=url(args.website),gbp=url(args.gbp),city=args.city,trade=args.trade,
                     workspace=workspace,link='https://scalixelite.com/showcase/'+workspace)
            save(path,job)
        else:
            require(not any((args.website,args.gbp,args.phone,args.workspace,args.city,args.trade)),
                    'Edit the private job.json to correct inputs, then resume with --refresh.')
            job=load(path)
        require(job['slug']==slug==slugify_danish(job['company']) and re.fullmatch('[a-z0-9-]+',job['workspace'])
                and job['link']=='https://scalixelite.com/showcase/'+job['workspace']
                and phone(job['phone'])==job['phone'],'Invalid saved identity.')
        return process(args,job,folder)


if __name__=='__main__':
    try:
        sys.exit(main())
    except (ValueError,OSError,KeyError) as error:
        sys.exit(str(error))
