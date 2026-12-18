"""Offline tests. Use temporary prospect data, no external service or live delivery."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main, mock
import os
from types import SimpleNamespace
from PIL import Image, ImageDraw
import run_outreach as r
import outreach_checks as c


def picture(file, i, size=(480,320)):
    im = Image.new('RGB',size,'black')
    ImageDraw.Draw(im).rectangle((40+i*45,40,280+i*10,230),fill='white')
    im.save(file)


class Tests(TestCase):
    def test_sms(self):
        self.assertEqual(c.phone('20 11 22 33'),'+4520112233')
        self.assertRaises(ValueError,c.phone,'+123')
        self.assertRaises(ValueError,c.message,'Bad 🚀','https://example.org')
        draft=c.message('Ærø Tømrer','https://scalixelite.com/showcase/aeroe')
        self.assertNotIn('10-sek',draft['body'])
        self.assertEqual(draft['segments'],1)

    def test_mismatch(self):
        self.assertRaises(ValueError,r.identity,dict(slug='a',company='One'),
                          dict(meta=dict(slug='a'),company=dict(name='Other')))

    def test_duplicate_and_escape(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            picture(root/'a.png',0)
            for paths in ({'photo1':'a.png','photo2':'a.png'},{'x':'../a.png'}):
                self.assertRaises(ValueError,c.inspect_images,root,paths,root/'sheet.jpg')

    def test_upload_scope(self):
        with mock.patch.object(c,'HTTPSConnection') as client:
            self.assertRaises(ValueError,c.upload_signed,Path(__file__),'co','https://example.org/other.mp4?token=x')
            client.assert_not_called()
            client.return_value.getresponse.return_value.status=201
            c.upload_signed(Path(__file__),'co','https://example.org/co.mp4?token=x')
            self.assertEqual(client.return_value.request.call_args.args[-1]['If-None-Match'],'*')

    def test_wrong_media(self):
        with mock.patch.object(c,'sync_playwright') as pw:
            page=pw.return_value.__enter__.return_value.chromium.launch.return_value.new_page.return_value
            page.url='https://scalixelite.com/showcase/co'
            page.wait_for_url.side_effect=lambda pattern: setattr(page,'url',page.url+'?view=assistant&panel=chat')
            page.locator.return_value.inner_text.return_value='See what we built for Co'
            video=page.locator.return_value.first
            video.locator.return_value.first.evaluate.return_value='https://cdn.example.org/co.mp4'
            video.evaluate.return_value=305.9
            with mock.patch.object(c,'urlopen') as remote, mock.patch.object(c,'digest',return_value='wrong'):
                remote.return_value.__enter__.return_value.headers.get_content_type.return_value='video/mp4'
                with self.assertRaisesRegex(ValueError,'differs'):
                    c.verify_public(dict(company='Co',workspace='co',link=page.url),'correct')

    def test_resumes_and_invalidates(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            with mock.patch.multiple(r,JOBS=root/'jobs',VIDEO=root,PUBLIC=root/'public',agency=mock.DEFAULT,
                                     run=mock.DEFAULT,verify_public=mock.DEFAULT,check_video=mock.DEFAULT) as m, \
                    mock.patch.dict(os.environ,dict(LOOM_LEAD='id',LOOM_OFFER_PATH='/offer/x',LOOM_REVIEW_PATH='/review/y')), \
                    mock.patch.object(Path,'home',return_value=root),mock.patch('builtins.print'):
                for rel in ['out/master/intro/body.mp4','public/audio/calm_documentary_bed.wav',
                            'public/english.json','public/timeline_words.json',
                            'Downloads/Movie 15-12-26 5.53 3.mov','Downloads/Movie 15-12-26 1.56 2.mov']:
                    f=root/rel
                    f.parent.mkdir(parents=True,exist_ok=True)
                    f.touch()
                folder=r.JOBS/'co-demo'
                sources=folder/'sources/co-demo'
                sources.mkdir(parents=True)
                job=dict(company='Co Demo',slug='co-demo',website='https://example.org',gbp='',city='Odense',
                         trade='Tag',phone='+4520112233',workspace='co-demo',link='https://scalixelite.com/showcase/co-demo')
                data=dict(meta={'slug':'co-demo'},company=dict(name='Co Demo',city='Odense',trade='Tag'),
                          assets=dict(site_hero='website_home.png',photos=[{'file':f'{i}.png'} for i in range(3)]))
                r.save(sources/'prospect_bundle.json',data)
                dest=r.PUBLIC/'prospect/co-demo'
                dest.mkdir(parents=True)
                for i,name in enumerate(['0.png','1.png','2.png','website_home.png']):
                    for base in (sources,dest):
                        picture(base/name,i)
                for item in data['assets']['photos']:
                    item['file']='prospect/co-demo/'+item['file']
                data['assets']['site_hero']='prospect/co-demo/website_home.png'
                r.save(dest/'render_props.json',dict(prospect=data,appScreenshots={}))
                (root/'out/co-demo.mp4').write_bytes(b'test')
                m['agency'].return_value=('uid',True)
                m['check_video'].return_value={'frames':9177}
                args=SimpleNamespace(upload=False,refresh=False,review='',create_demo=False,compile_draft=False,
                                     recapture=False,rerender=False,verify_live=False)
                def advance(stage):
                    self.assertEqual(r.process(args,job,folder),2)
                    state=r.load(folder/'status.json')
                    self.assertEqual(state['current'],stage,state['next'])
                    self.assertNotIn('sms',state)
                    args.review=state['next'].split()[-1]
                for stage in ['assets','screens','film','publication']:
                    advance(stage)
                args.verify_live=True
                advance('conversation')
                self.assertEqual(r.process(args,job,folder),0)
                self.assertEqual(m['run'].call_count,3)
                picture(sources/'0.png',4)
                advance('assets')


if __name__=='__main__':
    main()
