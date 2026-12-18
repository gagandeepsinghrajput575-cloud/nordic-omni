import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import {
  clearTranslationCacheForTest,
  getCachedTranslation,
  shouldTranslateText,
} from '../src/lib/i18n/translation-cache';
import {
  normaliseTranscriptTurns,
  translateForDisplay,
  translateTranscriptForDisplay,
} from '../src/lib/i18n/read-time';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

const DANISH_MESSAGE = 'Vi har modtaget din besked og vender tilbage i morgen.';
const ENGLISH_MESSAGE = 'We received your message and will call you back tomorrow.';

test('shouldTranslateText keeps Danish out of the EN UI and leaves DA text alone in DA', () => {
  assert.equal(shouldTranslateText(DANISH_MESSAGE, 'en'), true);
  assert.equal(shouldTranslateText(DANISH_MESSAGE, 'da'), false);
  assert.equal(shouldTranslateText(ENGLISH_MESSAGE, 'en'), false);
  assert.equal(shouldTranslateText(ENGLISH_MESSAGE, 'da'), true);
  assert.equal(shouldTranslateText('   ', 'en'), false);
});

test('read-time translation renders EN for Danish text, keeps DA, and calls the provider once', async () => {
  clearTranslationCacheForTest();
  let providerCalls = 0;
  const fetcher = async (locale: 'da' | 'en', text: string) => {
    providerCalls += 1;
    assert.equal(locale, 'en');
    assert.equal(text, DANISH_MESSAGE);
    return 'We have received your message and will get back to you tomorrow.';
  };

  const first = await translateForDisplay({ text: DANISH_MESSAGE, locale: 'en', fetcher });
  assert.equal(first, 'We have received your message and will get back to you tomorrow.');

  // Second read of the same text must hit the shared LRU cache, not the provider.
  const second = await translateForDisplay({ text: DANISH_MESSAGE, locale: 'en', fetcher });
  assert.equal(second, first);
  assert.equal(providerCalls, 1);
  assert.equal(
    getCachedTranslation('en', DANISH_MESSAGE),
    'We have received your message and will get back to you tomorrow.',
  );

  // Danish UI locale shows the stored Danish message untouched.
  const danish = await translateForDisplay({ text: DANISH_MESSAGE, locale: 'da', fetcher });
  assert.equal(danish, DANISH_MESSAGE);
  assert.equal(providerCalls, 1);
});

test('provider failure keeps the original text visible and does not poison the cache', async () => {
  clearTranslationCacheForTest();
  const failing = async () => {
    throw new Error('503 translation unavailable');
  };

  const fallback = await translateForDisplay({ text: DANISH_MESSAGE, locale: 'en', fetcher: failing });
  assert.equal(fallback, DANISH_MESSAGE);
  assert.equal(getCachedTranslation('en', DANISH_MESSAGE), null);

  let retried = 0;
  const recovered = await translateForDisplay({
    text: DANISH_MESSAGE,
    locale: 'en',
    fetcher: async () => {
      retried += 1;
      return 'We received your message.';
    },
  });
  assert.equal(recovered, 'We received your message.');
  assert.equal(retried, 1);
});

test('transcript turns are translated turn by turn and keep their roles', async () => {
  clearTranslationCacheForTest();
  const raw = [
    { role: 'agent', content: 'Hej, hvordan kan jeg hjælpe dig?' },
    { speaker: 'customer', text: 'Mit badeværelse er utæt.' },
    { role: 'agent', content: '   ' },
  ];
  const seen: string[] = [];
  const fetcher = async (_locale: 'da' | 'en', text: string) => {
    seen.push(text);
    return `[en] ${text}`;
  };

  const turns = await translateTranscriptForDisplay(raw, 'en', fetcher, 2);
  assert.equal(turns.length, 2);
  assert.deepEqual(turns.map((turn) => turn.role), ['agent', 'customer']);
  assert.deepEqual(turns.map((turn) => turn.content), [
    '[en] Hej, hvordan kan jeg hjælpe dig?',
    '[en] Mit badeværelse er utæt.',
  ]);
  assert.equal(seen.length, 2);

  // A second read is fully cached: no further provider calls.
  await translateTranscriptForDisplay(raw, 'en', fetcher, 2);
  assert.equal(seen.length, 2);
});

test('normaliseTranscriptTurns accepts role/content and speaker/text shapes', () => {
  assert.deepEqual(
    normaliseTranscriptTurns([
      { role: 'agent', content: 'A' },
      { speaker: 'customer', text: 'B' },
      { role: 'agent', content: '' },
      'not-a-turn',
    ]),
    [
      { role: 'agent', content: 'A' },
      { role: 'customer', content: 'B' },
      { role: 'unknown', content: '' },
    ].filter((turn) => turn.content.trim().length > 0),
  );
  assert.deepEqual(normaliseTranscriptTurns(null), []);
});

test('lead page and caller directory translate every lead surface and no longer cap the lists', () => {
  const page = read('src/app/(client)/portal/leads/[id]/page.tsx');
  // Limits are passed through the existing query parameters instead of the 50/10 defaults.
  assert.match(page, /listMessages\(userId, contactId, messageLimit\)/);
  assert.match(page, /listCallsForContact\(userId, contactId, callsLimit\)/);
  assert.doesNotMatch(page, /calls\.slice\(0, 3\)/);
  assert.match(page, /Show older messages/);
  assert.match(page, /Show older calls/);
  // Every free-text lead surface is translatable at read time.
  assert.match(page, /<TranslatableText text=\{message\.content\} auto \/>/);
  assert.match(page, /<TranslatableText text=\{pinnedEscalation\.briefing/);
  assert.match(page, /<TranslatableText text=\{quote\.scope_summary\} auto \/>/);
  assert.match(page, /<TranslatableText text=\{quote\.payment_terms\} auto \/>/);
  assert.match(page, /translateTranscriptForDisplay/);
  assert.match(page, /\n\s+auto\n\s+text=\{/);

  const directory = read('src/components/portal/CallerDirectory.tsx');
  assert.match(directory, /<TranslatableText text=\{leadSummary\(selectedContact\.shared_memory_summary\)/);
  assert.match(directory, /\)\} auto \/>/);
});

const databaseUrl = process.env.DATABASE_URL?.trim();
const localDatabase = (() => {
  if (!databaseUrl) return false;
  try {
    const host = new URL(databaseUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
})();
const skipDb = localDatabase ? false : 'Set a LOCAL DATABASE_URL (localhost) to run the read-time translation DB test';

test('a freshly inserted Danish message is translated at read time in EN and left as-is in DA', { skip: skipDb }, async () => {
  const { adminSql } = await import('../src/lib/db/client');
  const [tenant] = await adminSql`select id from public.tenants limit 1`;
  if (!tenant) return;

  const run = randomUUID().slice(0, 8);
  const contactId = randomUUID();
  const content = `Frisk dansk besked ${run}: kunden vil have et tilbud på badeværelset.`;

  try {
    await adminSql`
      insert into public.contacts (id, tenant_id, full_name, phone_number)
      values (${contactId}::uuid, ${tenant.id}::uuid, ${`Read-time ${run}`}, ${`+45${Date.now()}`.slice(0, 12)})
    `;
    await adminSql`
      insert into public.messages (tenant_id, contact_id, channel, direction, sender, content)
      values (${tenant.id}::uuid, ${contactId}::uuid, 'voice_inbound', 'inbound', 'customer', ${content})
    `;

    // Read the row back exactly like the portal query does (newest window, ascending).
    const [row] = await adminSql`
      select content from (
        select content, created_at from public.messages
        where contact_id = ${contactId}::uuid
        order by created_at desc limit 100
      ) recent order by created_at asc
    `;
    assert.equal(row.content, content);

    clearTranslationCacheForTest();
    let providerCalls = 0;
    const translation = `New Danish message ${run}: the customer wants a quote for the bathroom.`;
    const fetcher = async (_locale: 'da' | 'en', text: string) => {
      providerCalls += 1;
      assert.equal(text, content);
      return translation;
    };

    const english = await translateForDisplay({ text: row.content, locale: 'en', fetcher });
    assert.equal(english, translation);
    const cached = await translateForDisplay({ text: row.content, locale: 'en', fetcher });
    assert.equal(cached, translation);
    assert.equal(providerCalls, 1, 'second read must hit the cache');

    const danish = await translateForDisplay({ text: row.content, locale: 'da', fetcher });
    assert.equal(danish, content);
    assert.equal(providerCalls, 1, 'Danish text in the DA UI never calls the provider');
  } finally {
    await adminSql`delete from public.messages where contact_id = ${contactId}::uuid`;
    await adminSql`delete from public.contacts where id = ${contactId}::uuid`;
  }
});

test('demo viewers can translate: the route accepts demo sessions and rate-limits the model call', () => {
  const route = read('src/app/api/portal/translate/route.ts');
  assert.match(route, /const session = await getSession\(\)/);
  assert.match(route, /isReadOnlySession\(session\) && !session\.isDemoViewer/);
  assert.match(route, /FixedWindowRateLimiter\(60, 60_000\)/);
  assert.match(route, /status: 429/);
  assert.match(route, /inferenceJson\(/);
});
