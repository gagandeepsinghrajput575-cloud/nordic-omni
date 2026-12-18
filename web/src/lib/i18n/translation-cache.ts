import { detectActiveChatLanguage } from '../ai/chat-language';
import type { AppLocale } from './locale';

const MAX_CACHE_ENTRIES = 200;

// Strictly bounded, volatile in-memory LRU cache (never persisted to browser storage)
// so translated customer lead summaries and messages are never left behind across sessions.
const memoryCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string>>();

export function makeTranslationCacheKey(locale: AppLocale, text: string): string {
  return `${locale}:${text.trim()}`;
}

export function getCachedTranslation(locale: AppLocale, text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const key = makeTranslationCacheKey(locale, trimmed);
  const hit = memoryCache.get(key);
  if (hit === undefined) return null;
  // Refresh LRU order.
  memoryCache.delete(key);
  memoryCache.set(key, hit);
  return hit;
}

export function setCachedTranslation(locale: AppLocale, text: string, translated: string): void {
  const trimmed = text.trim();
  const cleanTranslated = translated.trim();
  if (!trimmed || !cleanTranslated) return;
  const key = makeTranslationCacheKey(locale, trimmed);
  memoryCache.delete(key);
  memoryCache.set(key, cleanTranslated);
  while (memoryCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
}

/**
 * Whether `text` is plausibly not already in `locale`, using the same
 * two-sided language heuristic as the chat turn handler. Ambiguous text is
 * treated as translatable so Danish never silently survives in the EN UI.
 */
export function shouldTranslateText(text: string, locale: AppLocale): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const danishGuess = detectActiveChatLanguage(trimmed, 'da');
  const englishGuess = detectActiveChatLanguage(trimmed, 'en');
  return !(danishGuess === locale && englishGuess === locale);
}

export type TranslationFetcher = (locale: AppLocale, text: string) => Promise<string>;

async function defaultTranslationFetcher(locale: AppLocale, text: string): Promise<string> {
  const controller = new AbortController();
  const timer =
    typeof globalThis.setTimeout === 'function'
      ? globalThis.setTimeout(() => controller.abort('timeout'), 10_000)
      : null;
  try {
    const response = await fetch('/api/portal/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale, text }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Translation unavailable');
    const result = (await response.json()) as { text?: unknown };
    if (typeof result.text !== 'string' || !result.text.trim()) {
      throw new Error('Invalid translation payload');
    }
    return result.text.trim();
  } finally {
    if (timer !== null && typeof globalThis.clearTimeout === 'function') {
      globalThis.clearTimeout(timer);
    }
  }
}

/**
 * Reuses completed session translations for `(locale, text)`, deduplicates
 * concurrent in-flight requests, and respects per-caller `AbortSignal` so
 * rapid EN <-> DA switches never apply stale responses.
 */
export async function requestTranslation(input: {
  locale: AppLocale;
  text: string;
  signal?: AbortSignal;
  fetcher?: TranslationFetcher;
}): Promise<string> {
  const trimmed = input.text.trim();
  if (!trimmed) return '';

  const cached = getCachedTranslation(input.locale, trimmed);
  if (cached !== null) {
    return cached;
  }

  if (input.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const key = makeTranslationCacheKey(input.locale, trimmed);
  let sharedPromise = inflightRequests.get(key);
  if (!sharedPromise) {
    const runFetch = input.fetcher ?? defaultTranslationFetcher;
    sharedPromise = Promise.resolve()
      .then(() => runFetch(input.locale, trimmed))
      .then((translated) => {
        const clean = translated.trim();
        if (!clean) throw new Error('Empty translation');
        if (inflightRequests.get(key) === sharedPromise) {
          setCachedTranslation(input.locale, trimmed, clean);
        }
        return clean;
      })
      .finally(() => {
        if (inflightRequests.get(key) === sharedPromise) {
          inflightRequests.delete(key);
        }
      });
    inflightRequests.set(key, sharedPromise);
  }

  const signal = input.signal;
  if (!signal) {
    return sharedPromise;
  }

  return new Promise<string>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    sharedPromise!.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          onAbort();
          return;
        }
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          onAbort();
          return;
        }
        reject(err);
      },
    );
  });
}

export function clearTranslationCache(): void {
  memoryCache.clear();
  inflightRequests.clear();
}

export const clearTranslationCacheForTest = clearTranslationCache;
