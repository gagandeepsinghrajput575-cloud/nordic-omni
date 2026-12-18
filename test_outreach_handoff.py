import importlib.util,json,sys,tempfile,threading,urllib.request,urllib.parse
from pathlib import Path
root=Path.cwd()
sys.path.insert(0,str(root))
import outreach_review as ui
spec=importlib.util.spec_from_file_location('worker', root/'loom-engine/windows-kit/worker.py')
worker=importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
with tempfile.TemporaryDirectory() as d:
    base=Path(d).resolve()
    ui.SHARED=base/'shared'
    ui.SHARED.mkdir()
    ui.VIDEO=base/'kit/loom-engine/video'
    ui.OUT=ui.VIDEO/'out'
    ui.JOBS=ui.OUT/'outreach'
    slug='sample'
    folder=ui.JOBS/slug
    folder.mkdir(parents=True)
    prospect=ui.VIDEO/'public/prospect'/slug
    prospect.mkdir(parents=True)
    job={'company':'Sample','phone':'+4512345678','link':'https://example.com/sample'}
    (folder/'job.json').write_text(json.dumps(job))
    names = {key:f'prospect/sample/{key}.png' for key in worker.SCREENS}
    photos = [{'file':f'prospect/sample/photo{i}.png'} for i in range(3)]
    site = 'prospect/sample/website_home.png'
    for name in [*names.values(), *(p['file'] for p in photos), site]:
        (prospect/Path(name).name).write_bytes(b'image')
    props = {'prospectBaseDir':'prospect/sample','appScreenshots':names,
             'prospect':{'meta':{'slug':slug},'assets':{'photos':photos,'site_hero':site}}}
    (prospect/'render_props.json').write_text(json.dumps(props))
    server=ui.ThreadingHTTPServer(('127.0.0.1',0),ui.Review)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    origin=f'http://127.0.0.1:{server.server_port}'
    def post(route, **form):
        return urllib.request.urlopen(urllib.request.Request(origin+route,urllib.parse.urlencode({'token':ui.TOKEN,'lead':slug,**form}).encode(),{'Origin':origin}))
    assert b'Queue for SMS' in urllib.request.urlopen(origin).read()
    assert post('/queue',channel='sms').status==200
    try:
        post('/queue',channel='email')
        raise AssertionError('Duplicate accepted')
    except urllib.error.HTTPError as e:
        assert e.code==409
    def render(command, **kwargs):
        ui.OUT.mkdir(exist_ok=True)
        Path(command[command.index('--output')+1]).write_bytes(b'test_video')
    info=worker.run_one(ui.SHARED,base/'kit',render=render)
    assert info['state']=='ready'
    assert worker.run_one(ui.SHARED,base/'kit',render=render) is None
    req=urllib.request.Request(origin+'/media/sample/video',headers={'Range':'bytes=0-3'})
    response=urllib.request.urlopen(req)
    assert response.status==206 and response.read()==b'test'
    state={'link':job['link'],'steps':{s:'passed' for s in ui.STAGES},'movie':info['sha256'],'sms':{'recipient':job['phone'],'body':'See '+job['link']}}
    (folder/'status.json').write_text(json.dumps(state))
    _,fingerprint=ui.snapshot(slug,job,state)
    assert post('/approve',fingerprint=fingerprint,confirmed='on').status==200
    assert ui.load(folder/'approval.json')['fingerprint']==fingerprint
    state['sms']['body']='Changed '+job['link']
    (folder/'status.json').write_text(json.dumps(state))
    try:
        post('/approve',fingerprint=fingerprint,confirmed='on')
        raise AssertionError('Stale approval accepted')
    except urllib.error.HTTPError as e:
        assert e.code==409
    # A queued packet with a corrupt image must fail before render is invoked.
    request_id = 'a'*32
    packet = ui.SHARED/'requests'/request_id
    import shutil
    shutil.copytree(prospect, packet/'prospect')
    (packet/'ready.json').write_text(json.dumps({'slug':slug,'id':request_id,'files':worker.inventory(prospect,slug)}))
    (packet/'prospect/website_home.png').write_bytes(b'damaged')
    def unexpected_render(*args, **kwargs):
        raise AssertionError('Corrupt packet reached renderer')
    assert worker.run_one(ui.SHARED,base/'kit',render=unexpected_render)['state']=='failed'
    assert (ui.SHARED/'results'/request_id/'render.log').exists()

    from run_outreach import import_windows_render
    imported = base/'approved.mp4'
    assert import_windows_render(folder, prospect/'render_props.json', slug, imported) == info['sha256']
    assert imported.read_bytes() == b'test_video'
    (prospect/'website_home.png').write_bytes(b'changed after capture')
    try:
        import_windows_render(folder, prospect/'render_props.json', slug, imported)
        raise AssertionError('Wrong prospect asset version was accepted')
    except ValueError as error:
        assert 'captures changed' in str(error)
    (prospect/'website_home.png').write_bytes(b'image')

    # An old same-slug MP4 must not be mistaken for a successful new render.
    request_id = 'b'*32
    packet = ui.SHARED/'requests'/request_id
    shutil.copytree(prospect, packet/'prospect')
    (packet/'ready.json').write_text(json.dumps({'slug':slug,'id':request_id,'files':worker.inventory(prospect,slug)}))
    (ui.OUT/'sample.mp4').write_bytes(b'old-video')
    assert worker.run_one(ui.SHARED,base/'kit',render=lambda *a,**kw: None)['state']=='failed'
    assert not (ui.SHARED/'results'/request_id/'video.mp4').exists()
    assert (prospect/'render_props.json').is_file()
    server.shutdown()
    server.server_close()
print('Queue, duplicate prevention, worker return, MP4 ranges, approval, stale rejection, corrupted assets, and missing fresh output passed.')
