"""Offline tests for the Windows board's demo seed and client-link choice."""
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import lead_pipeline as pipeline  # noqa: E402
import youtube_stage  # noqa: E402


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def read(self):
        return json.dumps(self.payload).encode('utf-8')

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeOpener:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def open(self, request, timeout=None):
        payload = json.loads(request.data.decode('utf-8')) if request.data else None
        self.calls.append((request.full_url, payload))
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return FakeResponse(item)


def http_404():
    return urllib.error.HTTPError('http://app.test/api/agency/demo-seed', 404, 'Not Found', {}, None)


def lead(**fields):
    value = {'slug': 'firma-aps', 'tenant': '', 'lead_id': '', 'offer_path': '',
             'review_path': '', 'showcase_url': ''}
    value.update(fields)
    return value


class NormalizeSeedTest(unittest.TestCase):
    def test_camel_case(self):
        seed = pipeline.normalize_seed({'tenantId': 't1', 'leadId': 'l1', 'offerPath': '/offer/a',
                                        'reviewPath': '/review/b', 'demoUrl': '/showcase/firma-aps'})
        self.assertEqual(seed, {'tenant': 't1', 'lead_id': 'l1', 'offer_path': '/offer/a',
                                'review_path': '/review/b', 'showcase_url': '/showcase/firma-aps'})

    def test_nested_and_snake_case(self):
        seed = pipeline.normalize_seed({'seed': {'tenant_id': 't2', 'offer_url': '/offer/c'}})
        self.assertEqual(seed, {'tenant': 't2', 'offer_path': '/offer/c'})

    def test_non_object_is_empty(self):
        self.assertEqual(pipeline.normalize_seed(['nope']), {})


class MergeSeedTest(unittest.TestCase):
    def test_fills_empty_fields(self):
        updates = pipeline.merge_seed(lead(), {'tenant': 't1', 'lead_id': 'l1', 'offer_path': '/offer/a',
                                               'review_path': '/review/b', 'showcase_url': '/showcase/x'})
        self.assertEqual(set(updates), {'tenant', 'lead_id', 'offer_path', 'review_path', 'showcase_url'})

    def test_manual_values_win(self):
        current = lead(tenant='manual-tenant', offer_path='/offer/manual')
        updates = pipeline.merge_seed(current, {'tenant': 'seeded', 'offer_path': '/offer/seeded',
                                                'lead_id': 'seeded-lead'})
        self.assertEqual(updates, {'lead_id': 'seeded-lead'})

    def test_blank_manual_value_is_filled(self):
        updates = pipeline.merge_seed(lead(tenant='   '), {'tenant': 'seeded'})
        self.assertEqual(updates, {'tenant': 'seeded'})

    def test_unknown_keys_are_ignored(self):
        self.assertEqual(pipeline.merge_seed(lead(), {'youtube_url': 'https://youtu.be/x'}), {})


class SeedDemoTest(unittest.TestCase):
    def env(self):
        return {'LOOM_EMAIL': 'ops@example.dk', 'LOOM_PASSWORD': 'secret'}

    def test_success_posts_slug_and_tenant(self):
        opener = FakeOpener([{}, {'tenantId': 't1', 'leadId': 'l1', 'demoUrl': '/showcase/firma-aps'}])
        seed = pipeline.seed_demo('http://app.test/', self.env(), 'firma-aps', 't0', opener=opener)
        self.assertEqual(seed['tenant'], 't1')
        self.assertEqual(seed['lead_id'], 'l1')
        self.assertEqual([call[0] for call in opener.calls],
                         ['http://app.test/api/auth/login', 'http://app.test/api/agency/demo-seed'])
        self.assertEqual(opener.calls[1][1], {'slug': 'firma-aps', 'tenantId': 't0'})

    def test_missing_endpoint_falls_back(self):
        opener = FakeOpener([{}, http_404()])
        with self.assertRaises(pipeline.SeedUnavailable) as caught:
            pipeline.seed_demo('http://app.test', self.env(), 'firma-aps', opener=opener)
        self.assertIn('404', str(caught.exception))
        self.assertIn('manual demo flow', str(caught.exception))

    def test_unreachable_app_falls_back(self):
        opener = FakeOpener([urllib.error.URLError('refused')])
        with self.assertRaises(pipeline.SeedUnavailable):
            pipeline.seed_demo('http://app.test', self.env(), 'firma-aps', opener=opener)

    def test_credentials_required(self):
        with self.assertRaises(pipeline.SeedUnavailable):
            pipeline.seed_demo('http://app.test', {}, 'firma-aps', opener=FakeOpener([]))

    def test_empty_response_falls_back(self):
        opener = FakeOpener([{}, {'ok': True}])
        with self.assertRaises(pipeline.SeedUnavailable):
            pipeline.seed_demo('http://app.test', self.env(), 'firma-aps', opener=opener)


class ClientLinkTest(unittest.TestCase):
    def test_agency_preview_is_detected(self):
        for link in ('https://app.example.dk/agency/clients/1',
                     'https://app.example.dk/agency/preview-portal?tenant=t1',
                     'https://app.example.dk/preview/portal'):
            self.assertTrue(pipeline.is_agency_preview(link), link)
        self.assertFalse(pipeline.is_agency_preview('https://app.example.dk/showcase/firma-aps'))

    def test_preview_link_falls_back_to_showcase(self):
        link = pipeline.client_demo_link(lead(showcase_url='https://app.example.dk/agency/preview-portal'),
                                         'https://scalixelite.com')
        self.assertEqual(link, 'https://scalixelite.com/showcase/firma-aps')

    def test_client_link_is_kept(self):
        link = pipeline.client_demo_link(lead(showcase_url='https://demos.example.dk/showcase/firma-aps'),
                                         'https://scalixelite.com')
        self.assertEqual(link, 'https://demos.example.dk/showcase/firma-aps')

    def test_relative_demo_url_is_joined(self):
        link = pipeline.client_demo_link(lead(showcase_url='/showcase/firma-aps'), 'https://scalixelite.com')
        self.assertEqual(link, 'https://scalixelite.com/showcase/firma-aps')

    def test_no_link_without_base(self):
        self.assertEqual(pipeline.client_demo_link(lead(), ''), '')


class YouTubeLinkTest(unittest.TestCase):
    def test_description_uses_given_client_link(self):
        title, description = youtube_stage.metadata('Firma ApS', 'https://scalixelite.com/showcase/firma-aps')
        self.assertIn('https://scalixelite.com/showcase/firma-aps', description)
        self.assertIn('Firma ApS', title)

    def test_agency_preview_is_rejected(self):
        with self.assertRaises(ValueError):
            youtube_stage.check_link('https://app.example.dk/agency/preview-portal')
        with self.assertRaises(ValueError):
            youtube_stage.check_link('https://app.example.dk/preview/portal')

    def test_client_link_is_accepted(self):
        youtube_stage.check_link('https://scalixelite.com/showcase/firma-aps')


class PresenterTakeTest(unittest.TestCase):
    def test_the_board_uses_the_chosen_presenter_version(self):
        with tempfile.TemporaryDirectory() as tmp:
            tanishka = Path(tmp) / 'tanishka.mp4'
            gagan = Path(tmp) / 'gagan.mp4'
            tanishka.write_bytes(b'x')
            gagan.write_bytes(b'x')
            config = {'presenter': 'tanishka',
                      'presenterTakes': {'tanishka': tanishka, 'gagan': gagan},
                      'intro': Path(tmp) / 'legacy.mov'}
            self.assertEqual(pipeline.presenter_take(config), tanishka)
            self.assertEqual(pipeline.presenter_take(config, 'Gagan'), gagan)
            with self.assertRaises(ValueError):
                pipeline.presenter_take(config, 'nobody')
            gagan.unlink()
            with self.assertRaises(pipeline.StageError):
                pipeline.presenter_take(config, 'gagan')


class ChooseRenderPathTest(unittest.TestCase):
    def test_decision_table(self):
        cases = [
            ('fast', True, True, 'fast'),
            ('fast', True, False, 'fast'),
            ('fast', False, True, 'remotion'),
            ('fast', False, False, 'error'),
            ('remotion', True, True, 'remotion'),
            ('remotion', False, False, 'remotion'),
            ('unknown', True, False, 'fast'),
        ]
        for mode, fast_ok, fallback, expected in cases:
            with self.subTest(mode=mode, fast_ok=fast_ok, fallback=fallback):
                path, reason = pipeline.choose_render_path(mode, fast_ok, fallback)
                self.assertEqual(path, expected)
                self.assertTrue(reason)

    def test_fallback_reason_is_readable(self):
        path, reason = pipeline.choose_render_path('fast', False, True)
        self.assertEqual(path, 'remotion')
        self.assertIn('fastFallback', reason)
        path, reason = pipeline.choose_render_path('fast', False, False)
        self.assertEqual(path, 'error')
        self.assertIn('fastFallback', reason)


class RenderModeConfigTest(unittest.TestCase):
    def test_defaults(self):
        self.assertEqual(pipeline.DEFAULTS['renderMode'], 'fast')
        self.assertIs(pipeline.DEFAULTS['fastFallback'], True)

    def test_normalize_render_mode(self):
        self.assertEqual(pipeline.normalize_render_mode(' FAST '), 'fast')
        self.assertEqual(pipeline.normalize_render_mode('Remotion'), 'remotion')
        self.assertEqual(pipeline.normalize_render_mode('turbo'), 'fast')
        self.assertEqual(pipeline.normalize_render_mode(None), 'fast')

    def test_load_config_reads_and_validates(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'leads.config.json'
            path.write_text(json.dumps({'renderMode': 'REMOTION', 'fastFallback': False}), encoding='utf-8')
            with mock.patch.object(pipeline, 'CONFIG_FILE', path):
                config = pipeline.load_config()
            self.assertEqual(config['renderMode'], 'remotion')
            self.assertFalse(config['fastFallback'])
            path.write_text(json.dumps({'renderMode': 'turbo', 'fastFallback': 'false'}), encoding='utf-8')
            with mock.patch.object(pipeline, 'CONFIG_FILE', path):
                config = pipeline.load_config()
            self.assertEqual(config['renderMode'], 'fast')
            self.assertFalse(config['fastFallback'])
            path.write_text(json.dumps({'renderMode': 'fast'}), encoding='utf-8')
            with mock.patch.object(pipeline, 'CONFIG_FILE', path):
                config = pipeline.load_config()
            self.assertTrue(config['fastFallback'])


class FakeStore:
    def __init__(self, slug):
        self.leads = {slug: {}}

    def update(self, slug, change):
        change(self.leads[slug])
        return dict(self.leads[slug])


class FilmRunner(pipeline.Runner):
    def __init__(self, store, config):
        super().__init__(store, config, {})
        self.lines = []
        self.commands = []

    def _log(self, slug, line):
        self.lines.append(line)

    def _command(self, slug, command, cwd, timeout, extra_env=None):
        self.commands.append([str(part) for part in command])


class FilmRenderPathTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.video = root / 'video'
        self.scripts = root / 'scripts'
        self.scripts.mkdir(parents=True)
        (self.video / 'public/prospect/firma-aps').mkdir(parents=True)
        (self.video / 'public/prospect/firma-aps/render_props.json').write_text('{}', encoding='utf-8')
        (self.video / 'out').mkdir()
        self.intro = root / 'intro.mov'
        self.outro = root / 'outro.mov'
        self.intro.write_bytes(b'x')
        self.outro.write_bytes(b'x')
        self.config = {
            'videoDir': self.video, 'scriptsDir': self.scripts, 'outro': self.outro,
            'presenter': 'tanishka', 'presenterTakes': {'tanishka': self.intro},
            'renderMode': 'fast', 'fastFallback': True, 'renderConcurrency': 1,
            'renderGl': '', 'renderImageFormat': 'jpeg', 'renderTimeoutSeconds': 10,
        }
        self.lead = {'slug': 'firma-aps', 'company': 'Firma ApS'}

    def tearDown(self):
        self.tmp.cleanup()

    def runner(self):
        self.store = FakeStore('firma-aps')
        return FilmRunner(self.store, self.config)

    def test_missing_fast_composite_falls_back_even_without_fallback(self):
        self.config['fastFallback'] = False
        runner = self.runner()
        original = runner._command

        def command(slug, parts, cwd, timeout, extra_env=None):
            original(slug, parts, cwd, timeout, extra_env)
            (self.video / 'out/firma-aps.mp4').write_bytes(b'video')

        runner._command = command
        runner._stage_film(self.lead, False)
        self.assertEqual(self.store.leads['firma-aps']['renderPath'], 'remotion')
        self.assertTrue(any('Fast render unavailable' in line for line in runner.lines))
        self.assertIn('render_prospect.py', runner.commands[-1][1])

    def test_successful_fast_render_is_recorded(self):
        (self.scripts / 'fast_composite.py').write_text('', encoding='utf-8')
        runner = self.runner()
        original = runner._command

        def command(slug, parts, cwd, timeout, extra_env=None):
            original(slug, parts, cwd, timeout, extra_env)
            (self.video / 'out/firma-aps.mp4').write_bytes(b'video')

        runner._command = command
        runner._stage_film(self.lead, False)
        self.assertEqual(self.store.leads['firma-aps']['renderPath'], 'fast')
        self.assertEqual(len(runner.commands), 1)
        self.assertIn('fast_composite.py', runner.commands[0][1])

    def test_failed_fast_render_without_fallback_raises(self):
        self.config['fastFallback'] = False
        (self.scripts / 'fast_composite.py').write_text('', encoding='utf-8')
        runner = self.runner()

        def command(slug, parts, cwd, timeout, extra_env=None):
            runner.last_line = 'boom: plate missing'
            raise pipeline.StageError('Command exited with code 1.')

        runner._command = command
        with self.assertRaises(pipeline.StageError) as caught:
            runner._stage_film(self.lead, False)
        self.assertIn('boom: plate missing', str(caught.exception))
        self.assertNotIn('renderPath', self.store.leads['firma-aps'])


class PublishDryRunTest(unittest.TestCase):
    def test_missing_youtube_credentials_fall_back_to_a_dry_run(self):
        self.assertEqual(
            pipeline.youtube_credentials_missing({}),
            ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN'],
        )
        self.assertEqual(pipeline.youtube_credentials_missing({
            'YOUTUBE_CLIENT_ID': 'a', 'YOUTUBE_CLIENT_SECRET': 'b', 'YOUTUBE_REFRESH_TOKEN': 'c',
        }), [])


if __name__ == '__main__':
    unittest.main()
