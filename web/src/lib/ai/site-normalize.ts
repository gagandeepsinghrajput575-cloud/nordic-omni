import type { CrawlPage } from './site-crawl';

/**
 * HTML -> readable main content for the AI brain.
 *
 * Removes navigation, headers, footers, cookie/consent banners, sidebars and
 * other structural boilerplate, then drops cross-page duplicated marketing
 * lines while keeping repeated identity lines (phone, email, address, CVR).
 */

export type TextBlockKind = 'heading' | 'text' | 'bullet';

export interface TextBlock {
  kind: TextBlockKind;
  text: string;
  level?: number;
}

export interface NormalizedSection {
  heading: string;
  text: string;
}

export interface NormalizedPage {
  url: string;
  title: string;
  text: string;
  sections: NormalizedSection[];
  lastModified: string | null;
  droppedLines: number;
}

export interface NormalizedSite {
  pages: NormalizedPage[];
  boilerplateLines: string[];
  droppedLines: number;
}

const BOILERPLATE_ATTRIBUTE =
  /(?:^|[\s_-])(?:cookie|consent|gdpr|samtykke|newsletter|nyhedsbrev|breadcrumb|broedkrumme|brødkrumme|navbar|navigation|footer|sidebar|social|share|related|relateret|popup|modal|banner|toast|announcement|skip-link|menu)(?:[\s_-]|$)/i;

const CONSENT_LINE =
  /(vi bruger cookies|denne (hjemmeside|side) bruger|accepter (alle|kookies)|afvis|cookiepolitik|privatlivspolitik|personoplysninger|vi respekterer dit privatliv)/i;

const IDENTITY_LINE =
  /(?:\+45|\b\d{2}[\s-]?\d{2}[\s-]?\d{2}[\s-]?\d{2}\b)|[\w.+-]+@[\w-]+\.[a-z]{2,}|(?:vej|gade|allé|alle|plads|boulevard|postnr|cvr)/i;

const ALWAYS_BOILERPLATE_LINE =
  /^(?:©|copyright\b|alle rettigheder\b|all rights reserved\b|lavet af\b|designet af\b|powered by\b|log ind\b|login\b|kurv\b|cart\b|søg\b|search\b|menu\b|forside\b|home\b)/i;

function safeCodePoint(cp: number, fallback: string): string {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return fallback;
  }
  return String.fromCodePoint(cp);
}

export function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
    aelig: 'æ', oslash: 'ø', aring: 'å', AElig: 'Æ', Oslash: 'Ø', Aring: 'Å', hellip: '…',
    kr: 'kr.', og: '&',
  };
  return value
    .replace(/&#x([0-9a-f]+);/gi, (entity, hex: string) => safeCodePoint(parseInt(hex, 16), entity))
    .replace(/&#(\d+);/g, (entity, dec: string) => safeCodePoint(Number(dec), entity))
    .replace(/&([a-z]+);/gi, (entity, name: string) => named[name] ?? named[name.toLowerCase()] ?? entity);
}

function stripBoilerplateContainers(html: string): string {
  let output = html;
  const tags = ['div', 'section', 'aside', 'header', 'footer', 'nav', 'form', 'ul', 'ol', 'p', 'span', 'dialog', 'figure'];
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const tag of tags) {
      const pattern = new RegExp(
        `<${tag}\\b[^>]*(?:class|id|role|aria-label)\\s*=\\s*["'][^"']*(?:${BOILERPLATE_ATTRIBUTE.source})[^"']*["'][^>]*>[\\s\\S]*?<\\/${tag}>`,
        'gi',
      );
      output = output.replace(pattern, () => {
        changed = true;
        return ' ';
      });
    }
    if (!changed) break;
  }
  // Semantic chrome that is almost always navigation, whatever its classes say.
  output = output
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, ' ');
  output = output.replace(/<([a-z][a-z0-9]*)\b[^>]*\baria-hidden\s*=\s*["']true["'][^>]*>[\s\S]*?<\/\1>/gi, ' ');
  return output;
}

export function htmlToBlocks(html: string): { title: string; blocks: TextBlock[] } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = decodeHtmlEntities(titleMatch?.[1] ?? '').replace(/\s+/g, ' ').trim();

  let body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|iframe|template|object|embed|video|audio|picture|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(script|style|head)\b[^>]*\/?>/gi, ' ');

  body = stripBoilerplateContainers(body);

  body = body
    .replace(/<h([1-6])\b[^>]*>/gi, (_m, level: string) => `\n\n@@H${level}@@ `)
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n@@LI@@ ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<(?:br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|main|tr|table|blockquote|dd|dt|figcaption)>/gi, '\n')
    .replace(/<(?:td|th)\b[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');

  const blocks: TextBlock[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    let line = decodeHtmlEntities(rawLine).replace(/[ \t\u00a0]+/g, ' ').trim();
    if (!line) continue;
    let kind: TextBlockKind = 'text';
    let level: number | undefined;
    if (line.startsWith('@@H')) {
      const match = /^@@H([1-6])@@\s*([\s\S]*)$/.exec(line);
      if (!match) continue;
      level = Number(match[1]);
      line = match[2].trim();
      kind = 'heading';
    } else if (line.startsWith('@@LI@@')) {
      line = line.slice('@@LI@@'.length).trim();
      kind = 'bullet';
    }
    line = line.replace(/^[|•·\-–]\s*/, '').replace(/\s*\|\s*$/, '').trim();
    if (line.length < 2) continue;
    blocks.push({ kind, text: line.slice(0, 4000), ...(level ? { level } : {}) });
  }
  return { title, blocks };
}

function lineKey(line: string): string {
  return line
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function normalizeSitePages(pages: CrawlPage[]): NormalizedSite {
  const parsed = pages.map((page) => ({ page, ...htmlToBlocks(page.html) }));
  const boilerplate = new Set<string>();
  const threshold = Math.max(2, Math.ceil(parsed.length * 0.6));

  if (parsed.length >= 2) {
    const occurrences = new Map<string, number>();
    for (const entry of parsed) {
      for (const key of new Set(entry.blocks.map((block) => lineKey(block.text)).filter(Boolean))) {
        occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
      }
    }
    for (const [key, count] of occurrences) {
      if (count < threshold) continue;
      if (IDENTITY_LINE.test(key)) continue;
      boilerplate.add(key);
    }
  }

  let droppedLines = 0;
  const normalized: NormalizedPage[] = parsed.map((entry) => {
    const seen = new Set<string>();
    const sections: NormalizedSection[] = [];
    let current: NormalizedSection = { heading: '', text: '' };
    const bodyLines: string[] = [];
    let pageDropped = 0;
    for (const block of entry.blocks) {
      const key = lineKey(block.text);
      if (!key) continue;
      if (ALWAYS_BOILERPLATE_LINE.test(block.text) || CONSENT_LINE.test(block.text)) {
        droppedLines += 1;
        pageDropped += 1;
        continue;
      }
      if (boilerplate.has(key) && !IDENTITY_LINE.test(block.text)) {
        droppedLines += 1;
        pageDropped += 1;
        continue;
      }
      if (seen.has(key)) {
        droppedLines += 1;
        pageDropped += 1;
        continue;
      }
      seen.add(key);
      if (block.kind === 'heading') {
        if (current.heading || current.text) sections.push(current);
        current = { heading: block.text, text: '' };
      } else {
        bodyLines.push(block.text);
        current.text = [current.text, block.text].filter(Boolean).join('\n');
      }
    }
    if (current.heading || current.text) sections.push(current);
    return {
      url: entry.page.url,
      title: entry.title || 'Business website',
      text: bodyLines.join('\n'),
      sections: sections.filter((section) => section.heading || section.text),
      lastModified: entry.page.lastModified,
      droppedLines: pageDropped,
    };
  }).filter((page) => page.sections.map((section) => `${section.heading}\n${section.text}`).join('\n').trim().length >= 80);

  return {
    pages: normalized,
    boilerplateLines: [...boilerplate].sort(),
    droppedLines,
  };
}
