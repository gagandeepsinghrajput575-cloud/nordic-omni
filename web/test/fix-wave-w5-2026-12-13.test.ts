import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatDateTime, formatDkk, formatTime, PORTAL_TIME_ZONE } from '../src/lib/i18n/format';
import {
  enqueueQueuedMessage,
  parseQueuedMessages,
  serializeQueuedMessages,
  type QueuedMessage,
} from '../src/components/portal/offline-queue';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

/* ---------------------------------------------------------------- D#4/D#14 --- */

test('D#4: server-rendered times are pinned to Europe/Copenhagen, not the process timezone', () => {
  assert.equal(PORTAL_TIME_ZONE, 'Europe/Copenhagen');
  // Summer (CEST, +2) and winter (CET, +1) both resolve to Danish wall time.
  assert.equal(formatTime('2026-07-01T12:00:00Z', 'en', { hour: '2-digit', minute: '2-digit' }), '14:00');
  assert.equal(formatTime('2026-01-15T12:00:00Z', 'en', { hour: '2-digit', minute: '2-digit' }), '13:00');
  assert.equal(formatDateTime('not-a-date', 'en'), '');
});

test('D#14: money formatting follows the active locale instead of always da-DK', () => {
  assert.equal(formatDkk(12345, 'da'), '12.345');
  assert.equal(formatDkk(12345, 'en'), '12,345');
});

test('D#14: portal route titles are generated per tenant locale, not hard-coded English', () => {
  const pages = [
    'web/src/app/(client)/portal/leads/page.tsx',
    'web/src/app/(client)/portal/leads/[id]/page.tsx',
    'web/src/app/(client)/portal/leads/new/page.tsx',
    'web/src/app/(client)/portal/settings/page.tsx',
    'web/src/app/(client)/portal/chat/page.tsx',
  ];
  for (const rel of pages) {
    const source = readRepoFile(rel);
    assert.match(source, /generateMetadata/, `${rel} should generate a localized title`);
    assert.doesNotMatch(source, /export const metadata = \{ title: '[^']+' \};/, `${rel} still has a static English title`);
  }
  const overview = readRepoFile('web/src/app/(client)/portal/page.tsx');
  assert.match(overview, /locale === 'da' \? 'Overblik' : 'Overview'/);
});

/* --------------------------------------------------------------------- D#3 --- */

test('D#3: offline queue keeps the contact each message was written for', () => {
  const queue: QueuedMessage[] = [];
  const first = enqueueQueuedMessage(queue, { body: 'Hej med dig', contactId: 'contact-a' });
  const second = enqueueQueuedMessage(first, { body: 'Hej med dig', contactId: 'contact-b' });
  assert.deepEqual(second, [
    { body: 'Hej med dig', contactId: 'contact-a' },
    { body: 'Hej med dig', contactId: 'contact-b' },
  ]);
  assert.equal(enqueueQueuedMessage(second, { body: 'Hej med dig', contactId: 'contact-a' }), second);

  const roundTrip = parseQueuedMessages(serializeQueuedMessages(second));
  assert.deepEqual(roundTrip, second);
});

test('D#3: offline queue tolerates legacy strings and corrupt storage', () => {
  assert.deepEqual(parseQueuedMessages(JSON.stringify(['old message'])), [
    { body: 'old message', contactId: null },
  ]);
  assert.deepEqual(parseQueuedMessages('not json'), []);
  assert.deepEqual(parseQueuedMessages(JSON.stringify([{ body: '   ' }])), []);

  const chatPanel = readRepoFile('web/src/components/portal/ClientDirectChatPanel.tsx');
  assert.match(chatPanel, /parseQueuedMessages/);
  assert.match(chatPanel, /serializeQueuedMessages/);
  assert.match(chatPanel, /contactId: targetContactId/);
  assert.match(chatPanel, /sendMessageText\(next\.body, next\.contactId\)/);
});

/* ----------------------------------------------------------------- D#5/D#6 --- */

test('D#5: changing the temporary password bumps session_version and revokes other sessions', () => {
  const session = readRepoFile('web/src/lib/auth/session.ts');
  assert.match(session, /session_version = user_security\.session_version \+ 1/);
  assert.match(session, /delete from sessions where user_id = \$\{userId\} and id <> \$\{currentSessionId\}/);
  assert.match(session, /update sessions set session_version = \$\{version\} where id = \$\{currentSessionId\}/);
});

test('D#6: magic links are bound to security state, one-time, and never clear the forced-password flag', () => {
  const session = readRepoBase('web/src/lib/auth/session.ts');
  assert.match(session, /iat: now/);
  assert.match(session, /user_security\.updated_at <= \$\{issuedAt\}/);
  assert.match(session, /already been used or was revoked/);
  assert.doesNotMatch(session, /set must_change_password = false/);
});

function readRepoBase(relPath: string): string {
  return readRepoFile(relPath);
}

/* --------------------------------------------------------------------- D#7 --- */

test('D#7: the translate control never triggers the surrounding link', () => {
  const source = readRepoFile('web/src/components/portal/TranslatableText.tsx');
  assert.match(source, /event\.preventDefault\(\)/);
  assert.match(source, /event\.stopPropagation\(\)/);
  // The briefing is no longer clamped to two lines, so the control cannot clip.
  const overview = readRepoFile('web/src/components/portal/PortalOverview.tsx');
  assert.doesNotMatch(overview, /line-clamp-2/);
});

/* --------------------------------------------------------------------- D#9 --- */

test('D#9: the LOCAL_VIEWER_NO_AUTH fallback is read-only on every mutation path', () => {
  const guard = readRepoFile('web/src/lib/auth/guard.ts');
  assert.match(guard, /export function isReadOnlySession/);
  assert.match(guard, /isReadOnlySession\(session\)\) return null/);

  const actions = [
    'web/src/app/(client)/portal/settings/actions.ts',
    'web/src/app/(client)/portal/leads/actions.ts',
    'web/src/app/(client)/portal/escalation-actions.ts',
  ];
  for (const rel of actions) {
    assert.match(readRepoFile(rel), /isReadOnlySession\(session\)/, `${rel} must reject the fallback`);
  }

  // The receptionist toggle is the single allowlisted action. It must not
  // accept the fallback either: the allowlist rejects isLocalViewerFallback
  // before any workspace check, the owner path goes through
  // authorizeAuthenticatedMutation (which rejects read-only sessions), and only
  // demo workspaces reach the demo write.
  const reception = readRepoFile('web/src/app/(client)/portal/reception-actions.ts');
  assert.match(reception, /canToggleDemoReceptionist\(session/);
  assert.match(reception, /authorizeAuthenticatedMutation\(session, tenantId\)/);
  assert.match(reception, /requireDemoWorkspace: demoAllowed && !ownerAllowed/);
  assert.match(guard, /if \(!session \|\| session\.isLocalViewerFallback\) return false/);
});

/* -------------------------------------------------------------------- D#10 --- */

test('D#10: clearing owner phone/email writes NULL instead of silently keeping the old value', () => {
  const source = readRepoFile('web/src/app/(client)/portal/settings/actions.ts');
  assert.match(source, /case when \$\{ownerPhone === ''\} then null else owner_phone end/);
  assert.match(source, /case when \$\{ownerEmail === ''\} then null else owner_email end/);
});

/* -------------------------------------------------------------------- D#11 --- */

test('D#11: archive dialog closes after success and the stage select follows the server', () => {
  const source = readRepoFile('web/src/app/(client)/portal/leads/[id]/LeadDetailForm.tsx');
  assert.match(source, /value=\{stage\}/);
  assert.match(source, /setStage\(defaultStage\)/);
  assert.match(source, /action=\{archiveAction\}/);
  assert.match(source, /setArchiveOpen\(false\)/);
});

/* -------------------------------------------------------------------- D#12 --- */

test('D#12: CostLedgerPanel surfaces load failures instead of swallowing them', () => {
  const source = readRepoFile('web/src/components/portal/CostLedgerPanel.tsx');
  const loadData = source.slice(source.indexOf('const loadData'), source.indexOf('const saveCalibration'));
  assert.match(loadData, /catch \(err: unknown\)/);
  assert.match(loadData, /if \(!res\.ok \|\| !data\.ok\)/);
  assert.match(loadData, /setStatusMsg\(\{/);
});

/* -------------------------------------------------------------------- D#13 --- */

test('D#13: portal modals move focus in and trap it', () => {
  const modals = [
    'web/src/components/portal/AskReviewButton.tsx',
    'web/src/components/portal/CustomerJourneyTheater.tsx',
    'web/src/components/portal/CallerDirectory.tsx',
    'web/src/components/portal/PortalGuide.tsx',
    'web/src/components/portal/owner-story/OwnerStoryPlayer.tsx',
  ];
  for (const rel of modals) {
    assert.match(readRepoFile(rel), /useFocusTrap\(/, `${rel} should trap focus`);
  }
});
