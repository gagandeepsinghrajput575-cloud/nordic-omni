import { publicFetch } from './website';

/**
 * Full-site crawler used by the AI brain compiler.
 *
 * It walks sitemap.xml (and sitemap indexes) plus same-origin internal links,
 * instead of only the homepage and a handful of guessed subpages. Fetching is
 * injected so tests can crawl fixture HTML and a local fixture site without
 * touching the public internet.
 */

export interface CrawlPage {
  url: string;
  status: number;
  html: string;
  contentType: string;
  lastModified: string | null;
}

export interface PageFetcherResponse {
  status: number;
  html: string;
  contentType?: string;
  lastModified?: string | null;
}

export type PageFetcher = (url: string) => Promise<PageFetcherResponse>;

export interface SiteCrawlOptions {
  startUrl: string;
  fetchPage: PageFetcher;
  maxPages?: number;
  maxSitemaps?: number;
  maxDepth?: number;
  now?: Date;
}

export interface SkippedUrl {
  url: string;
  reason: string;
}

export interface SiteCrawlResult {
  origin: string;
  pages: CrawlPage[];
  sitemapUrls: string[];
  skipped: SkippedUrl[];
  truncated: boolean;
}

const DEFAULT_MAX_PAGES = 40;
const DEFAULT_MAX_SITEMAPS = 6;
const DEFAULT_MAX_DEPTH = 4;

const ASSET_EXTENSION =
  /\.(?:pdf|jpe?g|png|gif|webp|svg|ico|css|js|mjs|json|xml|txt|zip|gz|tar|mp4|webm|mov|avi|mp3|wav|ogg|woff2?|ttf|eot|docx?|xlsx?|pptx?|csv)$/i;

const NON_CONTENT_PATH =
  /(?:^|\/)(?:log-?in|log-?out|sign-?in|sign-?up|cart|kurv|checkout|kasse|konto|account|admin|wp-admin|wp-login|search|sog|feed|rss|tag|author|calendar|ical|unsubscribe|afmeld|nyhedsbrev)(?:\/|$|\?)/i;

const CONTENT_PATH_HINT =
  /(?:om|about|ydelse|service|pris|price|kontakt|contact|faq|sporg|spørg|projekt|reference|case|galleri|gallery|behandling|produkt|product|hold|team|historie|anmeld|review)/i;

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec) || 63))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16) || 63));
}

export interface RobotsRules {
  disallow: string[];
  sitemaps: string[];
}

/** Tolerant robots.txt reader: conservative disallow rules plus sitemap hints. */
export function parseRobotsTxt(text: string): RobotsRules {
  const disallow: string[] = [];
  const sitemaps: string[] = [];
  let applies = true;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'user-agent') {
      applies = value === '*' || /nordic|omni|knowledge/i.test(value);
      continue;
    }
    if (key === 'sitemap' && value) {
      sitemaps.push(value);
      continue;
    }
    if (!applies) continue;
    if (key === 'disallow' && value) disallow.push(value);
  }
  return { disallow, sitemaps };
}

export function isAllowedByRobots(url: URL, disallow: string[]): boolean {
  const path = `${url.pathname}${url.search}`;
  return !disallow.some((rule) => rule !== '' && path.startsWith(rule));
}

export function parseSitemap(xml: string): {
  urls: string[];
  sitemaps: string[];
  lastModified: Record<string, string>;
} {
  const urls: string[] = [];
  const sitemaps: string[] = [];
  const lastModified: Record<string, string> = {};
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  if (isIndex) {
    for (const match of xml.matchAll(/<loc[^>]*>([\s\S]*?)<\/loc>/gi)) {
      const value = decodeXmlEntities(match[1]).trim();
      if (value) sitemaps.push(value);
    }
    return { urls, sitemaps, lastModified };
  }
  for (const block of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const loc = /<loc[^>]*>([\s\S]*?)<\/loc>/i.exec(block[1]);
    if (!loc) continue;
    const value = decodeXmlEntities(loc[1]).trim();
    if (!value) continue;
    urls.push(value);
    const mod = /<lastmod[^>]*>([\s\S]*?)<\/lastmod>/i.exec(block[1]);
    if (mod) lastModified[value] = decodeXmlEntities(mod[1]).trim();
  }
  return { urls, sitemaps, lastModified };
}

function internalLinks(html: string, base: URL): URL[] {
  const found = new Map<string, URL>();
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    const href = match[1].trim();
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(href)) continue;
    try {
      const url = new URL(href, base);
      if (url.origin !== base.origin) continue;
      url.hash = '';
      if (ASSET_EXTENSION.test(url.pathname) || NON_CONTENT_PATH.test(`${url.pathname}${url.search}`)) continue;
      url.search = '';
      found.set(url.toString(), url);
    } catch {
      // Ignore malformed links.
    }
  }
  return [...found.values()];
}

function priority(url: URL, depth: number): number {
  let score = 100 - depth * 10;
  if (url.pathname === '/' || url.pathname === '') score += 40;
  if (CONTENT_PATH_HINT.test(url.pathname)) score += 20;
  score -= url.pathname.split('/').filter(Boolean).length * 2;
  return score;
}

export async function crawlSite(options: SiteCrawlOptions): Promise<SiteCrawlResult> {
  const start = new URL(options.startUrl);
  if (!['http:', 'https:'].includes(start.protocol)) {
    throw new Error('Only http and https websites can be imported.');
  }
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const maxSitemaps = options.maxSitemaps ?? DEFAULT_MAX_SITEMAPS;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const origin = start.origin;
  const skipped: SkippedUrl[] = [];

  const robotsUrl = new URL('/robots.txt', origin).toString();
  let disallow: string[] = [];
  const sitemapSeeds: string[] = [];
  try {
    const robots = await options.fetchPage(robotsUrl);
    if (robots.status >= 200 && robots.status < 300) {
      const rules = parseRobotsTxt(robots.html);
      disallow = rules.disallow;
      sitemapSeeds.push(...rules.sitemaps);
    }
  } catch {
    // robots.txt is optional.
  }
  sitemapSeeds.push(new URL('/sitemap.xml', origin).toString());

  const sitemapUrls: string[] = [];
  const sitemapLastModified = new Map<string, string>();
  const sitemapQueue = [...new Set(sitemapSeeds)];
  const seenSitemaps = new Set<string>();
  let sitemapsFetched = 0;
  while (sitemapQueue.length > 0 && sitemapsFetched < maxSitemaps) {
    const sitemapUrl = sitemapQueue.shift()!;
    if (seenSitemaps.has(sitemapUrl)) continue;
    seenSitemaps.add(sitemapUrl);
    sitemapsFetched += 1;
    try {
      const response = await options.fetchPage(sitemapUrl);
      if (response.status < 200 || response.status >= 300) continue;
      const parsed = parseSitemap(response.html);
      for (const child of parsed.sitemaps) {
        if (new URL(child, sitemapUrl).origin === origin) sitemapQueue.push(child);
      }
      for (const loc of parsed.urls) {
        try {
          const url = new URL(loc, sitemapUrl);
          if (url.origin !== origin) continue;
          url.hash = '';
          if (ASSET_EXTENSION.test(url.pathname)) continue;
          sitemapUrls.push(url.toString());
          if (parsed.lastModified[loc]) sitemapLastModified.set(url.toString(), parsed.lastModified[loc]);
        } catch {
          // Ignore malformed sitemap entries.
        }
      }
    } catch {
      // A missing or broken sitemap is not fatal.
    }
  }

  interface QueueEntry {
    url: URL;
    depth: number;
  }
  const queue: QueueEntry[] = [{ url: start, depth: 0 }];
  for (const loc of new Set(sitemapUrls)) {
    queue.push({ url: new URL(loc), depth: 1 });
  }

  const visited = new Set<string>();
  const pages: CrawlPage[] = [];
  let truncated = false;

  while (queue.length > 0) {
    queue.sort((a, b) => priority(b.url, b.depth) - priority(a.url, a.depth));
    const entry = queue.shift()!;
    const key = entry.url.toString();
    if (visited.has(key)) continue;
    visited.add(key);
    if (pages.length >= maxPages) {
      truncated = true;
      break;
    }
    if (!isAllowedByRobots(entry.url, disallow)) {
      skipped.push({ url: key, reason: 'robots_disallow' });
      continue;
    }
    try {
      const response = await options.fetchPage(key);
      if (response.status < 200 || response.status >= 300) {
        skipped.push({ url: key, reason: `http_${response.status}` });
        continue;
      }
      const contentType = response.contentType ?? 'text/html';
      if (!/text\/html|application\/xhtml|text\/plain/i.test(contentType)) {
        skipped.push({ url: key, reason: 'not_html' });
        continue;
      }
      const page: CrawlPage = {
        url: key,
        status: response.status,
        html: response.html,
        contentType,
        lastModified: response.lastModified ?? sitemapLastModified.get(key) ?? null,
      };
      pages.push(page);
      if (entry.depth < maxDepth) {
        const base = new URL(key);
        for (const link of internalLinks(response.html, base)) {
          if (!visited.has(link.toString())) queue.push({ url: link, depth: entry.depth + 1 });
        }
      }
    } catch (error) {
      skipped.push({ url: key, reason: error instanceof Error ? error.message : 'fetch_failed' });
    }
  }

  if (queue.length > 0) truncated = true;

  return { origin, pages, sitemapUrls: [...new Set(sitemapUrls)], skipped, truncated };
}

async function readLimited(
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('The page is larger than the import limit.');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
}

/**
 * Production fetcher: same public-address guard as the rest of the importer,
 * manual redirects, size cap and HTML content-type check.
 */
export function createPublicPageFetcher(options?: {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}): PageFetcher {
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const maxBytes = options?.maxBytes ?? 450_000;
  const maxRedirects = options?.maxRedirects ?? 3;
  return async (input: string) => {
    let current = new URL(input);
    for (let redirect = 0; redirect <= maxRedirects; redirect += 1) {
      const response = await publicFetch(current.toString(), {
        redirect: 'manual',
        headers: {
          'User-Agent': 'NORDIC-OMNI-KnowledgeBot/1.0 (+business knowledge import)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/xml',
        },
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location) throw new Error('The website returned an invalid redirect.');
        current = new URL(location, current);
        continue;
      }
      const contentType = response.headers.get('content-type') ?? 'text/html';
      const html = await readLimited(response, maxBytes);
      return {
        status: response.status,
        html,
        contentType,
        lastModified: response.headers.get('last-modified'),
      };
    }
    throw new Error('The website redirected too many times.');
  };
}
