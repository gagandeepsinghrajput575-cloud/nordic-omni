import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearTranslationCacheForTest,
  getCachedTranslation,
  requestTranslation,
  setCachedTranslation,
} from '../src/lib/i18n/translation-cache';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

test('translation-cache reuses completed translations for same text/language within session and separates EN vs DA', async () => {
  clearTranslationCacheForTest();
  let calls = 0;

  const fetcher = async (locale: 'en' | 'da', text: string) => {
    calls += 1;
    return `[${locale}] ${text}`;
  };

  const first = await requestTranslation({ locale: 'en', text: 'Badeværelse på 12 m²', fetcher });
  assert.equal(first, '[en] Badeværelse på 12 m²');
  assert.equal(calls, 1);

  // Exact same text + locale hits cache with 0 additional fetches.
  const second = await requestTranslation({ locale: 'en', text: '  Badeværelse på 12 m²  ', fetcher });
  assert.equal(second, '[en] Badeværelse på 12 m²');
  assert.equal(calls, 1);
  assert.equal(getCachedTranslation('en', 'Badeværelse på 12 m²'), '[en] Badeværelse på 12 m²');

  // Different target locale fetches independently and caches separately.
  const danish = await requestTranslation({ locale: 'da', text: 'Badeværelse på 12 m²', fetcher });
  assert.equal(danish, '[da] Badeværelse på 12 m²');
  assert.equal(calls, 2);
});

test('translation-cache deduplicates concurrent in-flight requests and rejects aborted callers cleanly', async () => {
  clearTranslationCacheForTest();
  let calls = 0;
  let resolveFetch!: (value: string) => void;

  const fetcher = () => {
    calls += 1;
    return new Promise<string>((resolve) => {
      resolveFetch = resolve;
    });
  };

  const controllerA = new AbortController();
  const controllerB = new AbortController();

  const reqA = requestTranslation({ locale: 'en', text: 'Tagrenovering 90 m²', signal: controllerA.signal, fetcher });
  const reqB = requestTranslation({ locale: 'en', text: 'Tagrenovering 90 m²', signal: controllerB.signal, fetcher });

  await Promise.resolve();
  assert.equal(calls, 1, 'Concurrent identical translation requests must share one in-flight fetch');

  // Simulate rapid EN -> DA toggle cancelling caller A while caller B still waits.
  controllerA.abort();
  await assert.rejects(() => reqA, /Aborted/);

  resolveFetch('Roof renovation 90 m²');
  assert.equal(await reqB, 'Roof renovation 90 m²');
  assert.equal(getCachedTranslation('en', 'Tagrenovering 90 m²'), 'Roof renovation 90 m²');
});

test('translation-cache stays empty when an old request resolves after a workspace reset', async () => {
  clearTranslationCacheForTest();
  let finish!: (translation: string) => void;
  const text = 'Privat kundenote';
  const pending = requestTranslation({
    locale: 'en',
    text,
    fetcher: () => new Promise<string>((resolve) => { finish = resolve; }),
  });
  await Promise.resolve();
  clearTranslationCacheForTest();
  finish('Private customer note');
  await pending;
  assert.equal(getCachedTranslation('en', text), null);
});

test('translation-cache does not cache failures so retries succeed', async () => {
  clearTranslationCacheForTest();
  let attempts = 0;
  const fetcher = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('503');
    return 'Recovered translation';
  };

  await assert.rejects(() => requestTranslation({ locale: 'en', text: 'Køkken 18 m²', fetcher }), /503/);
  assert.equal(getCachedTranslation('en', 'Køkken 18 m²'), null);

  const retry = await requestTranslation({ locale: 'en', text: 'Køkken 18 m²', fetcher });
  assert.equal(retry, 'Recovered translation');
  assert.equal(attempts, 2);
});

test('translation-cache enforces bounded LRU capacity', () => {
  clearTranslationCacheForTest();
  for (let i = 0; i < 220; i += 1) {
    setCachedTranslation('en', `Item ${i}`, `Translated ${i}`);
  }
  assert.equal(getCachedTranslation('en', 'Item 0'), null, 'Oldest entries must be evicted past cap');
  assert.equal(getCachedTranslation('en', 'Item 219'), 'Translated 219');
});

test('portal performance pass contracts: streaming lead page, on-demand Assistant, non-blocking locale switch, per-request cache, and tenant isolation', () => {
  const leadPage = readRepoFile('web/src/app/(client)/portal/leads/[id]/page.tsx');
  assert.match(leadPage, /<Suspense[\s\S]*<LeadConversationSection/);
  assert.match(leadPage, /<Suspense[\s\S]*<LeadSecondarySections/);
  assert.doesNotMatch(leadPage, /listChatMessages/);
  assert.doesNotMatch(leadPage, /getChatState/);
  assert.match(leadPage, /#customer-conversation/);
  assert.match(leadPage, /<CustomerAiWidgetButton/);
  assert.doesNotMatch(leadPage, /#[0-9a-fA-F]{3,6}\b/);

  const aiWidget = readRepoFile('web/src/components/portal/CustomerAiWidgetButton.tsx');
  assert.match(aiWidget, /dynamic\(/);
  assert.match(aiWidget, /\/api\/portal\/chat\?/);
  assert.match(aiWidget, /useEffectiveDanish/);
  assert.doesNotMatch(aiWidget, /import\s*\{\s*ClientDirectChatPanel\s*\}\s*from/);

  const chatRoute = readRepoFile('web/src/app/api/portal/chat/route.ts');
  const getHandler = chatRoute.slice(chatRoute.indexOf('export async function GET'), chatRoute.indexOf('export async function POST'));
  assert.match(getHandler, /getContactTenantIdRecord\(rawContactId\)/);
  assert.match(getHandler, /z\.string\(\)\.uuid\(\)\.safeParse\(rawContactId\)/);

  const localeCtx = readRepoFile('web/src/lib/i18n/LocaleContext.tsx');
  assert.match(localeCtx, /startTransition\(/);
  assert.match(localeCtx, /if \(normalized === locale\) return;/);

  const translatable = readRepoFile('web/src/components/portal/TranslatableText.tsx');
  assert.match(translatable, /requestTranslation/);
  assert.match(translatable, /getCachedTranslation/);
  assert.match(translatable, /requestSeqRef/);
  assert.match(translatable, /activeLocaleRef/);

  const sessionFile = readRepoFile('web/src/lib/auth/session.ts');
  assert.match(sessionFile, /export const getSession = cache\(readSession\)/);

  const queriesFile = readRepoFile('web/src/lib/db/queries.ts');
  assert.match(queriesFile, /export const getTenantFacts = cache\(/);
  assert.match(queriesFile, /export const getContact = cache\(/);

  const portalHome = readRepoFile('web/src/app/(client)/portal/page.tsx');
  assert.match(portalHome, /const recent = all\.slice\(0, 5\)/);

  // Privacy & lifecycle cleanup: volatile in-memory cache only, cleared on sign-out and workspace switch.
  const translationCache = readRepoFile('web/src/lib/i18n/translation-cache.ts');
  assert.doesNotMatch(translationCache, /sessionStorage/);
  assert.doesNotMatch(translationCache, /localStorage/);
  assert.match(translationCache, /export function clearTranslationCache\(/);

  const logoutBtn = readRepoFile('web/src/components/shell/LogoutButton.tsx');
  assert.match(logoutBtn, /clearTranslationCache\(\)/);

  const appShell = readRepoFile('web/src/components/shell/AppShell.tsx');
  assert.match(appShell, /clearTranslationCache\(\)/);

  // Assistant resets state on lead switch and exposes alert/status roles.
  assert.match(aiWidget, /key=\{`\$\{tenantId\}:\$\{contactId\}`\}/);
  assert.match(aiWidget, /role=\{loadError \? 'alert' : 'status'\}/);

  // SettingsPanels lazy-mounts non-initial tabs so hidden CostLedgerPanel does not fire on initial load.
  const settingsPanels = readRepoFile('web/src/components/portal/SettingsPanels.tsx');
  assert.match(settingsPanels, /const \[visited, setVisited\]/);
  assert.match(settingsPanels, /visited\.has\('economics'\)/);
});
