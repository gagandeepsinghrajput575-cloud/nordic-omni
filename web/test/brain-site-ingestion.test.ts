import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crawlSite, parseRobotsTxt, parseSitemap, type CrawlPage, type PageFetcher } from '../src/lib/ai/site-crawl';
import { normalizeSitePages } from '../src/lib/ai/site-normalize';
import { extractKnowledgeFacts } from '../src/lib/ai/knowledge-ledger';
import { auditBrainPayload } from '../src/lib/ai/knowledge-audit';
import type { BrainPayload } from '../src/lib/ai/brain';

const FIXTURE: Record<string, string> = {
  '/': `<!doctype html><html><head><title>Nordisk VVS</title><style>body{color:red}</style></head><body>
    <header><nav><a href="/">Forside</a><a href="/ydelser">Ydelser</a><a href="/kontakt">Kontakt</a></nav></header>
    <div class="cookie-banner">Vi bruger cookies for at forbedre oplevelsen. <button>Accepter alle</button></div>
    <main>
      <h1>Nordisk VVS</h1>
      <p>Vi er en autoriseret VVS-virksomhed i København med CVR 12345678.</p>
      <p>Vi tilbyder varmepumpeinstallation, badeværelsesrenovering og akut VVS-service.</p>
      <p>Vi gør det nemt for dig - ring i dag!</p>
      <h2>Åbningstider</h2>
      <p>Mandag til fredag 08:00-16:00, lukket i weekenden.</p>
      <h2>Priser</h2>
      <p>Udkørsel koster 495 kr. Timeprisen er 795 kr.</p>
    </main>
    <footer>© 2019 Nordisk VVS. Alle rettigheder forbeholdes.</footer>
  </body></html>`,
  '/ydelser': `<!doctype html><html><head><title>Ydelser - Nordisk VVS</title></head><body>
    <nav><a href="/">Forside</a></nav>
    <main>
      <h1>Ydelser</h1>
      <p>Vi udfører varmepumpeinstallation i hele Storkøbenhavn og på Sjælland.</p>
      <p>Vi dækker hele Storkøbenhavn og hjælper også i Nordsjælland.</p>
      <p>Vi gør det nemt for dig - ring i dag!</p>
      <h2>Garanti</h2>
      <p>Vi giver 2 års garanti på udført arbejde.</p>
    </main>
    <footer>© 2019 Nordisk VVS. Alle rettigheder forbeholdes.</footer>
  </body></html>`,
  '/priser': `<!doctype html><html><head><title>Priser - Nordisk VVS</title></head><body>
    <main>
      <h1>Priser</h1>
      <p>Vi gør det nemt for dig - ring i dag!</p>
      <p>Udkørsel koster 495 kr. Timeprisen er 795 kr.</p>
      <p>Timeprisen er 845 kr for akutte opgaver.</p>
    </main>
  </body></html>`,
  '/kontakt': `<!doctype html><html><head><title>Kontakt - Nordisk VVS</title></head><body>
    <main>
      <h1>Kontakt</h1>
      <p>Vi gør det nemt for dig - ring i dag!</p>
      <p>Ring på 12 34 56 78 eller skriv til hej@nordiskvvs.dk.</p>
      <p>Du finder os på Vesterbrogade 10, 1620 København V.</p>
      <h2>Hvad skal jeg oplyse, når jeg ringer?</h2>
      <p>Fortæl om adressen, opgavens størrelse og om det er akut.</p>
    </main>
  </body></html>`,
  '/faq': `<!doctype html><html><head><title>FAQ - Nordisk VVS</title></head><body>
    <main>
      <h1>Ofte stillede spørgsmål</h1>
      <p>Vi gør det nemt for dig - ring i dag!</p>
      <h2>Kan I komme i weekenden?</h2>
      <p>Weekendbesøg aftales særskilt, og akutte sager har høj prioritet.</p>
    </main>
  </body></html>`,
  '/robots.txt': 'User-agent: *\nDisallow: /hemmelig\nSitemap: /sitemap.xml\n',
  '/sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>/</loc></url>
      <url><loc>/ydelser</loc></url>
      <url><loc>/priser</loc></url>
      <url><loc>/kontakt</loc></url>
      <url><loc>/faq</loc></url>
      <url><loc>/hemmelig</loc></url>
      <url><loc>/2019/udsalget</loc><lastmod>2019-05-01</lastmod></url>
    </urlset>`,
  '/hemmelig': `<!doctype html><html><head><title>Hemmelig</title></head><body><main><p>Denne side må ikke indekseres og bør derfor ikke læses af robotten her.</p></main></body></html>`,
  '/2019/udsalget': `<!doctype html><html><head><title>Udsalg 2019</title></head><body><main><h1>Udsalg</h1><p>Gammelt udsalg fra 2019 med tilbud på varmepumper og installation. Tilbuddene er ikke længere gyldige, og siden bør derfor ikke bruges som videnskilde.</p></main></body></html>`,
};

function crawlPages(
  pages: Array<{ url: string; lastModified?: string | null }>,
  now = new Date('2026-12-18T00:00:00Z'),
): CrawlPage[] {
  return pages.map((page, index) => ({
    url: page.url,
    status: 200,
    html: FIXTURE[new URL(page.url).pathname] ?? `<main><p>Side ${index} med indhold om VVS og installation i København.</p></main>`,
    contentType: 'text/html',
    lastModified: page.lastModified ?? '2026-06-01',
  }));
}

const RECENT = '2026-06-01';
const BASE = 'https://nordiskvvs.dk';

function fixtureFetcher(lastModified: Record<string, string> = {}): PageFetcher {
  return async (url) => {
    const path = new URL(url).pathname;
    const html = FIXTURE[path];
    if (html === undefined) return { status: 404, html: '', contentType: 'text/html' };
    return {
      status: 200,
      html,
      contentType: path.endsWith('.xml') ? 'application/xml' : path.endsWith('.txt') ? 'text/plain' : 'text/html',
      lastModified: lastModified[path] ?? null,
    };
  };
}

test('robots and sitemap parsing tolerate real-world markup', () => {
  const robots = parseRobotsTxt('User-agent: *\nDisallow: /admin\nSitemap: https://example.com/sitemap.xml\n');
  assert.deepEqual(robots.disallow, ['/admin']);
  assert.deepEqual(robots.sitemaps, ['https://example.com/sitemap.xml']);
  const index = parseSitemap('<sitemapindex><sitemap><loc>https://x.dk/a.xml</loc></sitemap></sitemapindex>');
  assert.deepEqual(index.sitemaps, ['https://x.dk/a.xml']);
  const set = parseSitemap('<urlset><url><loc>https://x.dk/a</loc></url><url><loc>https://x.dk/b</loc></url></urlset>');
  assert.deepEqual(set.urls, ['https://x.dk/a', 'https://x.dk/b']);
});

test('crawl walks sitemap and internal links, honours robots, stays on origin and caps pages', async () => {
  const result = await crawlSite({ startUrl: `${BASE}/`, fetchPage: fixtureFetcher(), maxPages: 40 });
  const paths = result.pages.map((page) => new URL(page.url).pathname).sort();
  assert.deepEqual(paths, ['/', '/2019/udsalget', '/faq', '/kontakt', '/priser', '/ydelser']);
  assert.ok(result.skipped.some((entry) => entry.url.endsWith('/hemmelig') && entry.reason === 'robots_disallow'));
  assert.ok(!result.pages.some((page) => page.url.includes('example.com')));
  assert.equal(result.pages.find((page) => page.url.endsWith('/2019/udsalget'))?.lastModified, '2019-05-01');

  const capped = await crawlSite({ startUrl: `${BASE}/`, fetchPage: fixtureFetcher(), maxPages: 2 });
  assert.equal(capped.pages.length, 2);
  assert.equal(capped.truncated, true);
});

test('crawl works against a local fixture site over HTTP', async (t) => {
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const body = FIXTURE[path];
    if (body === undefined) {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('not found');
      return;
    }
    const type = path.endsWith('.xml') ? 'application/xml' : path.endsWith('.txt') ? 'text/plain' : 'text/html';
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const fetchPage: PageFetcher = async (url) => {
    const response = await fetch(url);
    return {
      status: response.status,
      html: await response.text(),
      contentType: response.headers.get('content-type') ?? 'text/html',
    };
  };
  const result = await crawlSite({ startUrl: `${base}/`, fetchPage });
  assert.ok(result.pages.length >= 5);
  assert.ok(result.pages.some((page) => new URL(page.url).pathname === '/faq'));
});

test('normalization strips nav, consent, footer and repeated marketing but keeps identity lines', async () => {
  const crawl = await crawlSite({ startUrl: `${BASE}/`, fetchPage: fixtureFetcher() });
  const normalized = normalizeSitePages(crawl.pages);
  const home = normalized.pages.find((page) => new URL(page.url).pathname === '/')!;
  assert.ok(home);
  assert.match(home.text, /autoriseret VVS-virksomhed/);
  assert.match(home.text, /Udkørsel koster 495 kr/);
  assert.doesNotMatch(home.text, /cookie/i);
  assert.doesNotMatch(home.text, /Accepter alle/);
  assert.doesNotMatch(home.text, /Forside/);
  assert.doesNotMatch(home.text, /© 2019/);
  assert.doesNotMatch(home.text, /gør det nemt for dig/);
  assert.ok(normalized.boilerplateLines.some((line) => line.includes('nemt')));
  const contact = normalized.pages.find((page) => new URL(page.url).pathname === '/kontakt')!;
  assert.match(contact.text, /12 34 56 78/);
});

const INGEST_PAGES = [
  { url: `${BASE}/`, lastModified: RECENT },
  { url: `${BASE}/ydelser`, lastModified: RECENT },
  { url: `${BASE}/priser`, lastModified: RECENT },
  { url: `${BASE}/kontakt`, lastModified: RECENT },
  { url: `${BASE}/faq`, lastModified: RECENT },
  { url: `${BASE}/2019/udsalget`, lastModified: '2019-05-01' },
];

test('ledger extracts atomic classified facts with verbatim quotes and source URLs', () => {
  const normalized = normalizeSitePages(crawlPages(INGEST_PAGES));
  const ledger = extractKnowledgeFacts(normalized.pages);
  const categories = new Set(ledger.kept.map((fact) => fact.category));
  for (const expected of ['identity', 'pricing', 'opening_hours', 'service_area', 'guarantees', 'faqs', 'qualification']) {
    assert.ok(categories.has(expected as never), `missing ${expected}: ${[...categories].join(', ')}`);
  }
  for (const fact of ledger.facts) {
    const page = normalized.pages.find((entry) => entry.url === fact.sourceUrl);
    assert.ok(page, `unknown source ${fact.sourceUrl}`);
    assert.ok(page.text.includes(fact.quote), `quote not verbatim: ${fact.quote}`);
  }
  assert.ok(ledger.kept.some((fact) => /495/.test(fact.text) && fact.category === 'pricing'));
  assert.ok(ledger.kept.some((fact) => /2 års garanti/.test(fact.text) && fact.category === 'guarantees'));
});

test('ledger drops stale pages, merges duplicates and keeps conflicting values with both sources', () => {
  const normalized = normalizeSitePages(crawlPages(INGEST_PAGES));
  const ledger = extractKnowledgeFacts(normalized.pages, { now: new Date('2026-12-18T00:00:00Z') });
  assert.ok(ledger.droppedPages.some((page) => page.url.endsWith('/2019/udsalget')));

  const udkoersel = ledger.kept.filter((fact) => /Udkørsel koster 495/.test(fact.text));
  assert.equal(udkoersel.length, 1);
  assert.ok(udkoersel[0].mergedSources.some((url) => url.endsWith('/priser')));

  assert.ok(ledger.conflicts.length >= 1);
  const conflict = ledger.conflicts.find((entry) => entry.values.some((value) => /845/.test(value.text)))!;
  assert.ok(conflict);
  assert.ok(
    conflict.values.some(
      (value) => /795/.test(value.text) && value.sourceUrls.some((url) => url.endsWith('/priser')),
    ),
  );
  assert.ok(conflict.values.every((value) => value.sourceUrl.startsWith('https://')));
});

test('ledger keeps 2-3 year old pages with a confidence marker instead of dropping them', () => {
  const normalized = normalizeSitePages(
    crawlPages([{ url: `${BASE}/`, lastModified: '2024-06-01' }]),
  );
  const ledger = extractKnowledgeFacts(normalized.pages, { now: new Date('2026-12-18T00:00:00Z') });
  assert.ok(ledger.kept.length > 0);
  assert.ok(ledger.kept.every((fact) => fact.confidence <= 0.6));
  assert.ok(ledger.kept.some((fact) => fact.retentionReason === 'ambiguous_kept'));
});

function basePayload(overrides: Partial<BrainPayload> = {}): BrainPayload {
  return {
    business_summary: 'Nordisk VVS er en VVS-virksomhed i København.',
    services: [],
    faqs: [],
    policies: [],
    qualification_questions: [],
    estimate_rules: [],
    guardrails: [],
    escalation_triggers: [],
    tone_notes: [],
    uncertainties: [],
    pricing_catalog_draft: [],
    proof_points: [],
    brand_safety_prep: [],
    ...overrides,
  };
}

test('audit removes invented numbers, prices and unsupported certifications', () => {
  const corpus = 'Nordisk VVS i København. Udkørsel koster 495 kr. Timeprisen er 795 kr. Vi giver 2 års garanti. Vi er autoriseret.';
  const payload = basePayload({
    business_summary: 'Nordisk VVS har 25 års erfaring og udkørsel koster 495 kr.',
    services: [
      { name: 'Akut service', description: 'Vi kommer inden for 30 minutter.', price_note: '' },
      { name: 'Varmepumpe', description: 'Vi installerer varmepumper.', price_note: '' },
    ],
    faqs: [{ question: 'Hvilken garanti?', answer: 'Vi giver 2 års garanti på arbejdet.' }],
    pricing_catalog_draft: [
      { service: 'Udkørsel', price_dkk: 495, unit: 'fast', estimate_min_dkk: null, estimate_max_dkk: null },
      { service: 'Akut udkørsel', price_dkk: 1495, unit: 'fast', estimate_min_dkk: null, estimate_max_dkk: null },
    ],
    proof_points: [{ project_type: 'Solceller', location: 'København', description: 'Vi er certificeret til solceller.' }],
  });
  const result = auditBrainPayload(payload, corpus, 'da');
  assert.equal(result.payload.services.length, 1);
  assert.equal(result.payload.services[0].name, 'Varmepumpe');
  assert.equal(result.payload.pricing_catalog_draft.length, 1);
  assert.equal(result.payload.pricing_catalog_draft[0].price_dkk, 495);
  assert.equal(result.payload.proof_points.length, 0);
  assert.ok(result.removed.some((entry) => entry.reason.includes('number:30')));
  assert.ok(result.removed.some((entry) => entry.reason.includes('certification')));
  assert.ok(result.payload.uncertainties.some((entry) => /25 års erfaring/.test(entry)));
  assert.equal(result.payload.guardrails.length, 2);
  assert.ok(result.warnings.length > 0);
});
