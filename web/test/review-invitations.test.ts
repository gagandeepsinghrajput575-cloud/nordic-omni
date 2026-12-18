import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('review invitations are one per completed job, tenant-isolated and opt-out aware', () => {
  const migration = read('../db/migrations/0052_review_invitations.sql');
  assert.match(migration, /UNIQUE \(job_id\)/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /is_tenant_owner\(tenant_id\)/);
  assert.match(migration, /prevent_tenant_reassignment/);

  const records = read('src/lib/db/review-invitations.ts');
  assert.match(records, /status = 'completed'/);
  assert.match(records, /on conflict \(job_id\) do nothing/);
  assert.match(records, /marketing_consent_revocations/);
});

test('a send is claimed atomically and only a provider receipt marks it sent', () => {
  const records = read('src/lib/db/review-invitations.ts');
  const claim = records.slice(records.indexOf('export async function claimReviewInvitationForSendRecord'));
  assert.match(claim, /set status = 'sending'/);
  assert.match(claim, /and status in \('queued', 'snoozed'\)/);

  const complete = records.slice(records.indexOf('export async function completeReviewInvitationSendRecord'));
  assert.match(complete, /status = 'sent'/);
  assert.match(complete, /provider_message_id/);
  assert.match(complete, /and status = 'sending'/);
});

test('only the owner can decide, and nothing is marked sent without a provider id', () => {
  const action = read('src/app/(client)/portal/review-actions.ts');
  assert.match(action, /authorizeAuthenticatedMutation\(session, tenantId\)/);
  assert.match(action, /if \(isAgencyPreview \|\| isDemoView\)/);
  assert.match(action, /getCompletedServiceJobForReviewRecord/);
  assert.match(action, /claimReviewInvitationForSendRecord/);
  assert.match(action, /if \(smsToken && smsSender && phone\)/);
  assert.match(action, /completeReviewInvitationSendRecord\(\{ tenantId, invitationId, providerMessageId \}\)/);
  assert.match(action, /reason: 'no_sms_channel'/);
});

test('the Today card is owner-only and asks before sending', () => {
  const page = read('src/app/(client)/portal/page.tsx');
  assert.match(page, /if \(!isAgencyPreview && !isDemoView\) \{\s*await ensureReviewInvitationsRecord\(tenantId\)/);

  const nudge = read('src/components/portal/ReviewNudge.tsx');
  assert.match(nudge, /value="send"/);
  assert.match(nudge, /value="later"/);
  assert.match(nudge, /value="never"/);
});
