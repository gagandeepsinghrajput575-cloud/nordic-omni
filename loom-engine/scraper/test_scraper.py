"""Regression tests for the local Mac workflow. No network or real customer data."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

from PIL import Image
from playwright.sync_api import sync_playwright

import scrape_prospect as scraper


class ScraperTests(TestCase):
    def test_slug_matches_outreach(self):
        self.assertEqual(scraper.slugify_danish('Ærø & Århus ApS'), 'aeroe-aarhus-aps')
        self.assertEqual(scraper.slugify_danish('x' * 59 + ' & Y'), 'x' * 59)

    def test_closed_label_does_not_supply_opening_time_as_closing_time(self):
        self.assertEqual(scraper.parse_closing_time('Lukket · Åbner kl. 08.00'), (None, 'closed'))
        self.assertEqual(scraper.parse_closing_time('Closed · Opens at 8 AM'), (None, 'closed'))
        self.assertEqual(scraper.parse_closing_time('Åben · Lukker kl. 16.30'), ('16:30', 'open'))
        self.assertEqual(scraper.parse_closing_time('Open · Closes 5 PM'), ('17:00', 'open'))
        self.assertNotIn('16:00', scraper.build_part1_script('Anna', 'A ApS', None, None))

    def test_cvr_is_not_used_as_phone(self):
        facts = scraper.extract_html_facts('<body><h2>Tagarbejde</h2>CVR: 12345678</body>')
        self.assertIsNone(facts['phone'])
        self.assertEqual(facts['cvr'], '12345678')
        self.assertEqual(facts['services'], ['Tagarbejde'])

    def test_download_photo_sends_browser_headers(self):
        captured = {}

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self, size=-1):
                return b''

        class FakeOpener:
            def open(self, request, timeout=0):
                captured['headers'] = dict(request.headers)
                captured['url'] = request.full_url
                return FakeResponse()

        with TemporaryDirectory() as tmp, patch.object(scraper, 'build_opener', lambda *a, **k: FakeOpener()):
            scraper.download_photo('https://example.org/img/photo.jpg', Path(tmp) / 'image')

        self.assertEqual(captured['url'], 'https://example.org/img/photo.jpg')
        self.assertIn('Mozilla/5.0', captured['headers']['User-agent'])
        self.assertEqual(captured['headers']['Referer'], 'https://example.org/')

    def test_contact_link_prefers_page_over_skip_anchor(self):
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            page.route('**/*', lambda route: route.fulfill(
                status=200,
                content_type='text/html',
                body='<html><body><a href="#main">Spring til indhold</a>'
                     '<a href="/kontakt/">Kontakt</a></body></html>',
            ))
            page.goto('https://example.org/')
            brand = page.evaluate(scraper.EXTRACT_SITE_BRAND_JS)
            self.assertEqual(brand['contactUrl'], 'https://example.org/kontakt/')
            browser.close()

    def test_only_listing_photos(self):
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(args=['--single-process', '--disable-gpu'])
            page = browser.new_page()
            page.route('**/*', lambda route: route.abort())
            page.set_content("""
              <div role="main">
                <img src="https://lh3.googleusercontent.com/p/job=w200-h200">
                <img src="https://lh3.googleusercontent.com/p/job=w100">
                <div style="background-image:url(https://lh5.googleusercontent.com/gps-cs-s/job2=s200)"></div>
                <div data-review-id="1"><img src="https://lh3.googleusercontent.com/p/author"></div>
                <img src="https://lh3.googleusercontent.com/a/avatar">
              </div><img src="https://lh3.googleusercontent.com/p/other">
            """)
            self.assertEqual(scraper.maps_photo_urls(page), [
                'https://lh3.googleusercontent.com/p/job=w1280',
                'https://lh5.googleusercontent.com/gps-cs-s/job2=w1280',
            ])
            browser.close()

    def test_duplicate_and_blurry_images_leave_room_for_profile_photos(self):
        def download(url, path):
            if url.endswith('blank'):
                Image.new('RGB', (640, 480)).save(path, 'PNG')
            else:
                tile = Image.new('L', (8, 8))
                tile.putdata([255 if (i + int(url[-1])) % 3 else 0 for i in range(64)])
                tile.resize((480, 480), Image.Resampling.NEAREST).save(path, 'PNG')

        with TemporaryDirectory() as tmp, patch.object(scraper, 'download_photo', download):
            assets, seen = [], set()
            for source, names in [('website', ['blank','1','1']), ('gbp', ['2','3','4'])]:
                scraper.collect_photos(names, 'https://example.org/', Path(tmp), assets, seen, source)
            self.assertEqual([a.source for a in assets], ['website', 'gbp', 'gbp'])
            self.assertEqual([a.file for a in assets], [f'photos/photo_{i:02}.webp' for i in (1,2,3)])


if __name__ == '__main__':
    main()
