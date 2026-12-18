/**
 * Chat estimate idempotency and one-contact-per-session regressions.
 *
 * Production audit: three identical re-asks created three contacts, projects
 * and project_estimates rows (240.348-293.759 kr.) and moved pipeline value by
 * 701.221 kr. in one day. Re-asks must resolve to the first estimate, and a
 * session must keep one contact.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ESTIMATE_ASK_REUSE_WINDOW_MINUTES,
  estimateAskFingerprint,
  estimateAskMarker,
  normalizeEstimateAsk,
} from '../src/lib/db/chat';

const read = (relPath: string) => readFileSync(new URL(relPath, import.meta.url), 'utf8');

test('normalized asks ignore case, punctuation and word order', () => {
  assert.equal(
    normalizeEstimateAsk('Hvad koster et badeværelse på 8 m²?'),
    normalizeEstimateAsk('hvad KOSTER et badeværelse på 8 m2'),
  );
  assert.equal(
    estimateAskFingerprint('Hvad koster 8 m² badeværelse?', { squareMeters: 8 }),
    estimateAskFingerprint('hvad koster badeværelse 8 m2', { squareMeters: 8 }),
  );
});

test('a changed scope produces a different fingerprint', () => {
  const eight = estimateAskFingerprint('Hvad koster det?', { squareMeters: 8 });
  const twelve = estimateAskFingerprint('Hvad koster det?', { squareMeters: 12 });
  assert.notEqual(eight, twelve);
  assert.notEqual(
    estimateAskFingerprint('Hvad koster et badeværelse?'),
    estimateAskFingerprint('Hvad koster et køkken?'),
  );
});

test('fingerprints are stable and marker-wrapped', () => {
  const fingerprint = estimateAskFingerprint('Hvad koster det?', { squareMeters: 8 });
  assert.match(fingerprint, /^[0-9a-f]{16}$/);
  assert.equal(estimateAskMarker(fingerprint), `[ask:${fingerprint}]`);
  assert.equal(ESTIMATE_ASK_REUSE_WINDOW_MINUTES, 10);
});

test('the chat turn checks for a reusable estimate before inserting', () => {
  const source = read('../src/lib/ai/receptionist-text-turn.ts');
  const lookup = source.indexOf('findReusableChatEstimate(');
  const insert = source.indexOf('recordChatEstimate(');
  assert.ok(lookup >= 0, 're-ask lookup must exist');
  assert.ok(insert >= 0, 'estimate insert must exist');
  assert.ok(lookup < insert, 'lookup must run before the insert');
  assert.match(source, /if \(reusableEstimate\) \{/);
  assert.match(source, /estimateId = reusableEstimate\.id/);
});

test('the chat turn tags asks and persists calculation_id', () => {
  const source = read('../src/lib/ai/receptionist-text-turn.ts');
  assert.match(source, /tagChatEstimateAsk\(/);
  assert.match(source, /ensureChatEstimateCalculation\(/);

  const dbSource = read('../src/lib/db/chat.ts');
  assert.match(dbSource, /update public\.project_estimates\s+set calculation_id/);
  assert.match(dbSource, /insert into public\.quote_calculations/);
});

test('an anonymous widget session resolves to one contact', () => {
  const source = read('../src/lib/db/trusted-records.ts');
  // Stable visitor tag lookup plus a per-identity advisory lock closes the
  // select-then-insert race that created one contact per message.
  assert.match(source, /\[visitor:\$\{cleanKey\}\]/);
  assert.match(source, /position\(\$\{visitorTag\} in coalesce\(shared_memory_summary/);
  assert.match(source, /pg_advisory_xact_lock\(hashtext\(\$\{`visitor:/);
});

test('a showcase chat session resolves to one contact', () => {
  const source = read('../src/lib/db/trusted-records.ts');
  const sessionTag = source.indexOf('[session:${input.sessionId');
  const bySession = source.indexOf("like ${`%${sessionTag}%`}");
  assert.ok(sessionTag >= 0, 'session tag must be derived from the session id');
  assert.ok(bySession >= 0, 'contact lookup must use the session tag');
  assert.match(source, /if \(existingId\) \{/);
});

test('the widget sends a session-stable visitor id', () => {
  const source = read('../src/app/embed/[slug]/EmbedChatClient.tsx');
  assert.match(source, /window\.localStorage\.getItem\(storageKey\)/);
  assert.match(source, /window\.localStorage\.setItem\(storageKey, created\)/);
});

test('estimate pricing never comes from knowledge prose', () => {
  const turn = read('../src/lib/ai/receptionist-text-turn.ts');
  assert.doesNotMatch(turn, /context\.knowledge/);
  const quote = read('../src/lib/quotes/quote-assistant.ts');
  assert.doesNotMatch(quote, /\bknowledge\b/);
});
