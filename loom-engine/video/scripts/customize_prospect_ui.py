#!/usr/bin/env python3
"""Capture real Nordic-Omni demo screens. Only demo workspaces, never customer sessions.
The portal is entered through the public demo capability (/api/demo/<slug>?next=/portal),
so the agency preview banner can never appear; every app screenshot asserts that.
Set LOOM_DEMO_SLUG to override the showcase slug, LOOM_LEAD for an existing estimate,
LOOM_REVIEW_PATH for an unsubmitted review, LOOM_OFFER_PATH for a separate formal VAT breakdown.
Pass three approved website/GBP project JPGs in display order via --photos.
"""
import argparse, json, os, re, shutil, tempfile
from pathlib import Path
from urllib.parse import quote, urlsplit
from playwright.sync_api import sync_playwright
from PIL import Image, ImageOps

# The agency preview banner lives in web/src/app/(client)/portal/layout.tsx and
# always renders this exit link. Text markers catch the banner even if its
# markup changes. A capture must fail rather than hide this chrome.
AGENCY_CHROME_JS = r"""() => {
  const found = [];
  const text = (document.body?.innerText || '').replace(/\s+/g, ' ');
  for (const marker of ['Agency Preview', 'Forhåndsvisning fra agenturet',
                        'Exit to Agency Console', 'Tilbage til agenturet']) {
    if (text.includes(marker)) found.push('text "' + marker + '"');
  }
  document.querySelectorAll('a[href*="/api/agency/preview-portal"]').forEach((a) => {
    found.push('link ' + a.getAttribute('href'));
  });
  return found;
}"""

def fill_photos(photos, pool, limit=3):
    photos = list(photos or [])
    known = {path.resolve() for path in photos}
    used = []
    for path in pool:
        if len(photos) >= limit:
            break
        if not path.is_file() or path.resolve() in known:
            continue
        photos.append(path)
        known.add(path.resolve())
        used.append(path.name)
    return photos, used


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for k in ('company','slug','city','trade'):
        parser.add_argument('--'+k)
    parser.add_argument('--bundle', type=Path, help='Scraper prospect_bundle.json')
    parser.add_argument('--preview',action='store_true',help='Keep preview assets separate from full captures')
    parser.add_argument('--website')
    parser.add_argument('--cvr')
    parser.add_argument('--photos',nargs=3,type=Path)
    parser.add_argument('--allow-photo-fallback',action='store_true',help='Fill missing project photos from master imagery')
    parser.add_argument('--fallback-photos',nargs='*',type=Path,help='Override the fallback image pool')
    parser.add_argument('--fast',action='store_true',help='Shorter waits between captures')
    parser.add_argument('--base-url',default='http://localhost:3111')
    parser.add_argument('--source-slug',default='dansk-byg')
    parser.add_argument('--source-name',default='Dansk Byg & Renovering ApS')
    parser.add_argument('--video-dir',type=Path,default=Path(__file__).resolve().parents[1])
    parser.add_argument('--sync-app-ui',action='store_true')
    parser.add_argument('--accent',default='#D4A853')
    parser.add_argument('--no-gbp', action='store_true', help='Exclude Maps captures and Maps photos')
    a=parser.parse_args()
    source = {}
    if a.bundle:
        source = json.loads(a.bundle.read_text(encoding='utf-8'))
        if a.no_gbp:
            source['gbp'] = {'captures': {}}
            source['assets']['photos'] = [item for item in source['assets']['photos']
                                          if item.get('source') == 'website']
        company = source['company']
        a.company = a.company or company['name']
        a.slug = a.slug or source['meta']['slug']
        a.city = a.city or company['city']
        a.trade = a.trade or company['trade']
        a.cvr = a.cvr or company.get('cvr_if_found')
        a.website = a.website or company.get('website_url')
        if a.accent == '#D4A853':
            a.accent = source.get('brand', {}).get('accent_hex', a.accent)
    if not all((a.company, a.slug, a.city, a.trade)):
        parser.error('Provide --bundle or --company, --slug, --city and --trade')
    base=a.base_url.rstrip('/')
    demo_slug=(os.getenv('LOOM_DEMO_SLUG') or a.source_slug or '').strip().lower()
    if not re.fullmatch(r'https?://[^/\s]+', base) or not all(re.fullmatch('[a-z0-9-]+',s) for s in (a.slug,demo_slug)):
        parser.error('Use an http(s) app URL and lowercase slugs')
    public=a.video_dir/'public'; prefix=('prospect-preview/' if a.preview else 'prospect/')+a.slug; dest=public/prefix
    dest.mkdir(parents=True,exist_ok=True)
    other_names=set()
    for saved_file in (public/'prospect').glob('*/render_props.json'):
        if saved_file.parent.name != a.slug:
            previous_name=json.loads(saved_file.read_text(encoding='utf-8'))['prospect']['company']['name'].casefold()
            if previous_name and previous_name not in a.company.casefold():
                other_names.add(previous_name)
    initials=''.join(w[0] for w in a.company.split() if w!='&')[:2].upper()
    swaps={a.source_name:a.company,'Dansk Byg & Renovering ApS':a.company,'Dansk Byg & Renovering':a.company,'Dansk Byg':a.company,'Virksomhedsapp':a.city+' · '+a.trade.split(' · ')[0]}
    assets={'site_hero':None,'photos':[]}
    screens={}
    layout = {}
    (a.video_dir/'out').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=a.video_dir/'out') as folder, sync_playwright() as pw:
        stage=Path(folder); ui=stage/'app-ui'; ui.mkdir()
        if a.bundle:
            def resolve_asset(name):
                root = a.bundle.resolve().parent
                path = (root / name).resolve()
                if not path.is_relative_to(root):
                    raise ValueError('Asset outside the prospect folder')
                return path

            scraped = source['assets']
            if not a.photos:
                a.photos = [resolve_asset(item['file']) for item in scraped['photos'][:3]]
            if scraped.get('site_hero'):
                shutil.copyfile(resolve_asset(scraped['site_hero']), stage/'website_home.png')
                assets['site_hero'] = prefix+'/website_home.png'
            if scraped.get('site_contact') and assets['site_hero']:
                contact = resolve_asset(scraped['site_contact'])
                if contact.is_file() and contact.read_bytes() != (stage/'website_home.png').read_bytes():
                    shutil.copyfile(contact, stage/'site_contact.png')
                    assets['site_contact'] = prefix+'/site_contact.png'
            for lang, capture_data in list(source.get('gbp', {}).get('captures', {}).items()):
                if lang in ('da', 'en'):
                    card = resolve_asset(capture_data['screenshot'])
                    if not card.is_file():
                        del source['gbp']['captures'][lang]
                        continue
                    shutil.copyfile(card, stage/f'gbp_card_{lang}.png')
        fallback_used = []
        if a.allow_photo_fallback:
            pool = list(a.fallback_photos or [])
            if not pool:
                pool = [public/'master'/name for name in ('contractor.jpg','desk.jpg','call03.jpg')]
            a.photos, fallback_used = fill_photos(a.photos, pool)
            if fallback_used:
                print('Using master fallback photos: '+', '.join(fallback_used), flush=True)
        if a.photos:
            (stage/'projects').mkdir()
            for i, photo in enumerate(a.photos, 1):
                name = f'projects/{i}.jpg'
                with Image.open(photo) as image:
                    ImageOps.exif_transpose(image).convert('RGB').save(stage/name, quality=95)
                assets['photos'].append({'file':prefix+'/'+name,
                                         **({'fallback':True} if photo.name in fallback_used else {})})
        b=pw.chromium.launch(args=['--single-process','--disable-gpu'] if os.getenv('LOOM_SINGLE') else [])
        opts=dict(viewport={'width':1440,'height':900},device_scale_factor=2,locale='da-DK',color_scheme='dark')
        ctx=b.new_context(**opts)
        page=ctx.new_page()
        page.set_default_timeout(9000)

        def enter_demo():
            """Enter the client portal through the public demo capability.

            This is the same entry a prospect uses. It sets the signed
            omni_demo_tenant cookie and clears omni_preview_tenant, so
            isAgencyPreview is false and no agency chrome can render.
            """
            slug = demo_slug
            ctx.clear_cookies()
            res = page.goto(base + '/api/demo/' + quote(slug) + '?next=/portal',
                            wait_until='domcontentloaded')
            if not res or res.status >= 400 or not urlsplit(page.url).path.startswith('/portal'):
                raise RuntimeError(
                    'Demo workspace "' + slug + '" does not exist or is not an active demo '
                    'workspace (landed on ' + page.url + '). Pass the lead demo slug with '
                    '--source-slug or LOOM_DEMO_SLUG.')
            names = {cookie['name'] for cookie in ctx.cookies()}
            if 'omni_demo_tenant' not in names:
                raise RuntimeError('Demo entry did not set omni_demo_tenant for "' + slug + '"')
            if 'omni_preview_tenant' in names:
                raise RuntimeError('Agency preview cookie survived demo entry for "' + slug + '"')

        def capture(key,name,path,selector,focus=False,step=None,fallback=None,open_selector=None):
            res=page.goto(base+path,wait_until='domcontentloaded')
            if not res or res.status>=400 or '/login' in page.url:raise RuntimeError('Blocked: '+name)
            try:
                el=page.locator(selector).first;el.wait_for(state='attached')
            except Exception:
                if not fallback:raise
                if open_selector:
                    page.locator(open_selector).first.click()
                    page.wait_for_timeout(200 if a.fast else 500)
                el=page.locator(fallback).first;el.wait_for(state='attached')
                print('Fallback target for '+name+': '+fallback,flush=True)
            page.wait_for_timeout(250 if a.fast else 650)
            scrub=r"""({swaps,initials})=>{
              document.querySelectorAll('.showcase-video-dock,[data-portal-guide-root],[role=dialog],nextjs-portal').forEach(e=>e.style.display='none');
              const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
              while(w.nextNode()){
                let n=w.currentNode,t=n.nodeValue;
                if(n.parentElement.closest('script,style,svg'))continue;
                if(t.trim()==='DB')t=initials;
                else for(const [a,b] of Object.entries(swaps)) t=t.split(a).join(b);
                t=t.replace(/\S+@\S+\.\w+/g,'').replace(/\+45[\d ]{8,12}/g,'+45 •• •• •• ••');
                if(n.nodeValue!==t)n.nodeValue=t;
              }
              return document.fonts.ready.then(()=>true)
            }"""
            def personalize(keep_drawer=False):
                page.evaluate(scrub.replace(',[role=dialog]', '') if keep_drawer else scrub,
                              dict(swaps=swaps,initials=initials))
            personalize()
            if step:
                if step=='detail':
                    # Open the first qualified demo enquiry shown in the walkthrough.
                    cards=page.locator('section[data-stage="qualified"] article')
                    if cards.count():
                        cards.first.click(force=True)
                    else:
                        page.get_by_text('Mette Lindholm',exact=False).first.click(force=True)
                    el=page.get_by_text(re.compile('Opsummering fra opkald', re.I)).first
                else:
                    page.get_by_text('Videre til assistent',exact=False).first.click(force=True)
                    el=page.locator('textarea:visible').last
                    el.wait_for(state='visible')
                    if step=='typed':
                        el.fill('Før jeg kører ud, vil jeg gerne kende postnummeret og typen af opgave.')
                page.wait_for_timeout(400 if a.fast else 850)
                personalize(keep_drawer=step=='detail')
            if focus:el.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            page.wait_for_timeout(100 if a.fast else 300)
            if not el.is_visible() or not el.evaluate('e=>e.getBoundingClientRect().top<innerHeight&&e.getBoundingClientRect().bottom>0'):
                raise RuntimeError('Target outside frame: '+name)
            if re.search(r'dansk.?byg',page.locator('body').inner_text(),re.I) and 'dansk byg' not in a.company.lower():raise RuntimeError('Placeholder in '+name)
            visible_text = ' '.join(page.locator('body').inner_text().casefold().split())
            if any(' '.join(old.split()) in visible_text for old in other_names):
                raise RuntimeError('Previous prospect name in '+name+' — check demo workspace and source')
            if step == 'setup':
                layout['chatFieldY'] = round(el.bounding_box()['y'] / 2 - 3)
            if step in ('setup', 'typed'):
                page.get_by_text(re.compile(r'^(Tal med os|Talk to us)$')).evaluate_all(
                    "els => els.forEach(el => (el.closest('button,a') || el).style.visibility='hidden')")
            chrome = page.evaluate(AGENCY_CHROME_JS)
            if chrome:
                raise RuntimeError('Agency chrome visible in '+name+': '+'; '.join(chrome))
            page.screenshot(path=ui/(name+'.png'),animations='disabled')
            screens[key]=prefix+'/app-ui/'+name+'.png';print(name,flush=True)
        demo='/showcase/'+demo_slug
        if not a.preview:
            enter_demo()
        # Bare /showcase/<slug> redirects to the demo portal on the client, so
        # preview keeps the explicit dashboard view to stay on the showcase.
        capture('today','today','/portal' if not a.preview else demo+'?view=dashboard','[data-guide="portal-overview"]')
        capture('inbox','inbox',demo+'?view=leads','button:has-text("Ring op"):visible, a:has-text("Ring op"):visible')
        capture('aiAssistant','ai_assistant',demo+'?view=assistant&panel=call','button:has-text("Test stemmen")')
        capture('detail','detail',demo+'?view=leads','section[data-stage="qualified"] article',step='detail',fallback='text=Mette Lindholm')
        for step in ('setup','typed'):
            capture(step,step,demo+'?view=assistant&panel=call','button:has-text("Test stemmen")',step=step)
        if not a.preview:
            # Demo view is read-only, so the agency-only receptionist switch is
            # replaced by the status badge in the same toolbar slot.
            capture('receptionistToggle','receptionist_toggle','/portal',
                    'button[role=switch][aria-label*="receptionist"]',
                    fallback='span.badge:text-matches("receptionist", "i")')
            capture('gbpUpload','gbp_upload','/portal/chat?view=chat','button:has(svg.lucide-paperclip)',True)
            if os.getenv('LOOM_LEAD'):
                # A saved estimate renders as a VAT card; otherwise the target
                # opens the new-quote form, which still shows the 25% VAT field.
                capture('draftQuoteVat','draft_quote_vat','/portal/leads/'+os.environ['LOOM_LEAD']+'#quote-draft',
                        'article:has-text("25% moms")',True,fallback='#quote-draft form',
                        open_selector='a[href="#quote-draft"]')
        offer=os.getenv('LOOM_OFFER_PATH','')
        if not a.preview and offer.startswith('/offer/'):
            ctx.clear_cookies()
            capture('formalQuoteVat','formal_quote_vat',offer,'text=Opgaveomfang & samlet pris inkl. 25 % moms',True)
            if not page.get_by_text('Ekskl. moms:',exact=False).first.is_visible():
                raise RuntimeError('Missing VAT breakdown')
        review=os.getenv('LOOM_REVIEW_PATH','')
        if not a.preview and review.startswith('/review/'):
            ctx.clear_cookies()
            capture('review','review',review,'textarea')
        if a.website and not a.bundle:
            if urlsplit(a.website).scheme!='https' and not a.bundle:raise ValueError('Use a verified HTTPS company homepage')
            ctx.clear_cookies();p=page;p.emulate_media(color_scheme="light")
            try:
                res=p.goto(a.website,wait_until='domcontentloaded',timeout=22000)
                if not res or not res.ok:raise ValueError()
                p.wait_for_timeout(1800)
                for f in p.frames:
                    btn=f.get_by_role('button',name=re.compile('Afvis alle|Kun nødvendige|Reject all|Afvis$|Decline',re.I)).first
                    if btn.is_visible():btn.click(timeout=1200);break
                p.locator('#cookie-notice,.cookie-notice-container,.cc-window,.cky-consent-container').evaluate_all("els=>els.forEach(e=>e.style.display='none')")
                p.wait_for_timeout(600)
                p.screenshot(path=stage/'website_home.png',animations='disabled')
                assets['site_hero']=prefix+'/website_home.png'
            except Exception: print('Homepage unavailable, omit website insert')
        b.close()
        bundle=dict(meta=dict(slug=a.slug),company=dict(name=a.company,city=a.city,trade=a.trade,cvr_if_found=a.cvr,website_url=a.website),brand=dict(accent_hex=a.accent),gbp={'captures':{}},assets=assets)
        if source:
            bundle['gbp'] = source.get('gbp', {'captures': {}})
            bundle['company'] = {**source['company'], **bundle['company']}
        props=dict(prospect=bundle,prospectBaseDir=prefix,appScreenshots=screens,showSubtitles=True,
                   photoFallback=bool(fallback_used))
        props.update(layout)
        for name,data in [('prospect_bundle',bundle),('render_props',props)]:
            (stage/(name+'.json')).write_text(json.dumps(data,indent=2,ensure_ascii=False), encoding='utf-8')
        previous = dest/'render_props.json'
        if previous.exists():
            saved = json.loads(previous.read_text())
            if saved['prospect']['company']['name'] != a.company:
                raise ValueError('Different company already uses this slug. Check the prospect name.')
            if set(saved['appScreenshots']) - set(screens):
                raise ValueError('Incomplete recapture. Saved UI preserved. Use --preview or restore demo access.')
        if a.bundle:
            if not assets.get('site_contact'):
                (dest/'site_contact.png').unlink(missing_ok=True)
            (dest/'site_hero.png').unlink(missing_ok=True)
            if not assets['site_hero']:
                (dest/'website_home.png').unlink(missing_ok=True)
            for locale in ('da', 'en'):
                filename = f'gbp_card_{locale}.png'
                if not (stage/filename).exists():
                    (dest/filename).unlink(missing_ok=True)
        shutil.copytree(stage,dest,dirs_exist_ok=True)
        if a.sync_app_ui:shutil.copytree(ui,public/'app-ui',dirs_exist_ok=True)
if __name__=='__main__':main()
