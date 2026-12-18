import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { adminSql } from '../src/lib/db/client';
import { signReviewToken, verifyReviewToken } from '../src/lib/review/tokens';
import {
  getCompletedServiceJobForReviewRecord,
  insertReviewOptOutRevocationRecord,
  recordNeutralReviewSubmission,
} from '../src/lib/db/trusted-records';

process.env.SESSION_SECRET ||= '024e8d23c9bd203300bcb3ae2e4e075507305f2b1b63f2cc7d776650ee76a7fe';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('VAL-REVIEW-001..004 & Design System: route/page contracts, zero rating thresholds, zero auto-redirects, zero raw hex', () => {
  const tokenRoute = read('src/app/api/review/token/route.ts');
  const reviewRoute = read('src/app/api/review/[token]/route.ts');
  const reviewPage = read('src/app/review/[token]/page.tsx');
  const optOutRoute = read('src/app/api/consent/opt-out/route.ts');

  // VAL-REVIEW-001: Completion gate & preserved workspace contact check
  assert.match(tokenRoute, /getContactTenantIdRecord\(contactId\)/);
  assert.match(tokenRoute, /contact does not belong to this workspace/i);
  assert.match(tokenRoute, /getCompletedServiceJobForReviewRecord/);
  assert.match(tokenRoute, /signReviewToken\(tenantId,\s*contactId,\s*[^,]+,\s*\{\s*jobId:/);
  assert.doesNotMatch(tokenRoute, /pipeline_stage/);

  assert.match(reviewRoute, /if \(!jobId\)/);
  assert.match(reviewRoute, /getCompletedServiceJobForReviewRecord\(tenantId,\s*contactId,\s*jobId\)/);
  assert.match(reviewRoute, /reviewCheck\.optedOut/);
  assert.match(reviewRoute, /!reviewCheck\.job/);
  assert.doesNotMatch(reviewRoute, /pipeline_stage/);

  // VAL-REVIEW-002: Zero star-rating branching or auto-redirects
  for (const [name, src] of [
    ['api/review/[token]/route.ts', reviewRoute],
    ['review/[token]/page.tsx', reviewPage],
  ]) {
    assert.doesNotMatch(src, /2\.8/, `${name} must not contain 2.8 rating threshold`);
    assert.doesNotMatch(src, /isLowRating/, `${name} must not contain isLowRating`);
    assert.doesNotMatch(src, /isSatisfied/, `${name} must not contain isSatisfied`);
    assert.doesNotMatch(src, /internal_feedback/, `${name} must not branch to internal_feedback`);
    assert.doesNotMatch(src, /redirected_to_google/, `${name} must not branch to redirected_to_google`);
    assert.doesNotMatch(src, /window\.location\.href\s*=/, `${name} must never auto-redirect`);
  }

  // VAL-REVIEW-002: When no Google URL is configured, googleReviewUrl is null (never fabricated)
  assert.match(reviewRoute, /tenant\.google_review_url\?\.trim\(\)\s*\|\|\s*null/);

  // VAL-REVIEW-003: Required disclosures
  assert.match(reviewRoute, /contractorName/);
  assert.match(reviewRoute, /sender/);
  assert.match(reviewRoute, /purpose/);
  assert.match(reviewRoute, /publicationLocation/);
  assert.match(reviewRoute, /publicCustomerDetails/);
  assert.match(reviewRoute, /verificationDistinction/);
  assert.match(reviewRoute, /incentivePolicy/);
  assert.match(reviewRoute, /completed_service_job/);

  assert.match(reviewPage, /Håndværker/);
  assert.match(reviewPage, /Formål/);
  assert.match(reviewPage, /Hvor vises feedback/);
  assert.match(reviewPage, /Verificering/);
  assert.match(reviewPage, /Ingen incitamenter/);
  assert.match(reviewPage, /Frameld invitationer/);

  // VAL-REVIEW-004: Opt-out route supports review_invite, quote_followup, all & review tokens
  assert.match(optOutRoute, /'quote_followup',\s*'review_invite',\s*'all'/);
  assert.match(optOutRoute, /verifyReviewToken/);
  assert.match(optOutRoute, /insertReviewOptOutRevocationRecord/);
  assert.match(optOutRoute, /revokeQuoteFollowupConsent/);

  // Zero raw hex colors in review/[token]/page.tsx
  assert.doesNotMatch(reviewPage, /#[0-9a-fA-F]{3,6}\b/);
});

test('VAL-REVIEW-001..004 live DB behavior: completion gate, neutral 1..5 submissions, and tenant-isolated opt-out', async () => {
  const suffix = randomUUID().slice(0, 8);
  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const contactAId = randomUUID();
  const contactBId = randomUUID();
  const unfinishedJobId = randomUUID();
  const completedJobId = randomUUID();
  const completedJobBId = randomUUID();

  try {
    await adminSql`
      insert into public.tenants (id, name, slug, owner_name, owner_phone, owner_email, google_review_url)
      values
        (${tenantAId}, ${`Test Håndværker A ${suffix}`}, ${`test-a-${suffix}`}, 'Mads Hansen', '+4511223344', ${`a-${suffix}@example.dk`}, 'https://g.page/r/test-a/review'),
        (${tenantBId}, ${`Test Håndværker B ${suffix}`}, ${`test-b-${suffix}`}, 'Søren Jensen', '+4599887766', ${`b-${suffix}@example.dk`}, null)
    `;

    // Contacts have pipeline_stage = 'qualified' to verify stage alone NEVER counts as job completion.
    await adminSql`
      insert into public.contacts (id, tenant_id, full_name, phone_number, email, pipeline_stage)
      values
        (${contactAId}, ${tenantAId}, 'Kunde A', '+4531223344', ${`kunde-a-${suffix}@example.dk`}, 'qualified'),
        (${contactBId}, ${tenantBId}, 'Kunde B', '+4531223344', ${`kunde-b-${suffix}@example.dk`}, 'qualified')
    `;

    await adminSql`
      insert into public.service_jobs (id, tenant_id, contact_id, title, status, completed_at)
      values
        (${unfinishedJobId}, ${tenantAId}, ${contactAId}, 'Uafsluttet tagarbejde', 'in_progress', null),
        (${completedJobId}, ${tenantAId}, ${contactAId}, 'Afsluttet tagarbejde', 'completed', now()),
        (${completedJobBId}, ${tenantBId}, ${contactBId}, 'Badeværelse B', 'completed', now())
    `;

    // 1. VAL-REVIEW-001: Unfinished job is rejected even when pipeline_stage = 'won'.
    const unfinishedCheck = await getCompletedServiceJobForReviewRecord(tenantAId, contactAId, unfinishedJobId);
    assert.equal(unfinishedCheck.contactExists, true);
    assert.equal(unfinishedCheck.job, null);

    // Cross-tenant contact/job check fails closed.
    const crossTenantCheck = await getCompletedServiceJobForReviewRecord(tenantBId, contactAId, completedJobId);
    assert.equal(crossTenantCheck.contactExists, false);
    assert.equal(crossTenantCheck.job, null);

    // Completed job passes and token binds jobId.
    const completedCheck = await getCompletedServiceJobForReviewRecord(tenantAId, contactAId, completedJobId);
    assert.equal(completedCheck.contactExists, true);
    assert.equal(completedCheck.optedOut, false);
    assert.equal(completedCheck.job?.id, completedJobId);

    const token = signReviewToken(tenantAId, contactAId, 3600, { jobId: completedJobId });
    const verified = verifyReviewToken(token);
    assert.equal(verified?.jobId, completedJobId);

    // 2. VAL-REVIEW-002: All ratings 1..5 persist identically as submitted_neutral.
    for (const rating of [1, 2, 3, 4, 5]) {
      // Each completed job is eligible for one review, regardless of rating.
      const jobId = rating === 1 ? completedJobId : randomUUID();
      if (rating !== 1) await adminSql`
        insert into public.service_jobs (id, tenant_id, contact_id, title, status, completed_at)
        values (${jobId}, ${tenantAId}, ${contactAId}, ${'Completed job ' + rating}, 'completed', now())
      `;
      const saved = await recordNeutralReviewSubmission({
        tenantId: tenantAId,
        contactId: contactAId,
        jobId,
        rating,
        feedbackText: `Neutral rating ${rating}`,
        platform: 'web',
        isVerifiedExperience: true,
        verificationMethod: 'completed_service_job',
        googleLinkOffered: true,
      });
      assert.equal(saved.status, 'submitted_neutral');
      assert.equal(saved.job_id, jobId);
      assert.equal(saved.rating, rating);
      assert.equal(saved.is_verified_experience, true);
      assert.equal(saved.verification_method, 'completed_service_job');
      assert.equal(saved.google_link_offered, true);
    }

    await assert.rejects(recordNeutralReviewSubmission({
      tenantId: tenantAId, contactId: contactAId, jobId: completedJobId, rating: 5,
    }), {code: '23505', constraint_name: 'idx_google_reviews_unique_job'});

    // 3. VAL-REVIEW-004: Opt-out is idempotent, suppresses Tenant A, and does NOT leak to Tenant B.
    const idemKey = `review-optout-${suffix}`;
    const optOut1 = await insertReviewOptOutRevocationRecord({
      tenantId: tenantAId,
      contactId: contactAId,
      channel: 'web',
      purpose: 'review_invite',
      revocationSource: 'review_opt_out_link',
      reason: 'customer_review_opt_out',
      idempotencyKey: idemKey,
    });
    assert.equal(optOut1.idempotentReplay, false);
    assert.equal(optOut1.revocation.purpose, 'review_invite');

    const optOut2 = await insertReviewOptOutRevocationRecord({
      tenantId: tenantAId,
      contactId: contactAId,
      channel: 'web',
      purpose: 'review_invite',
      revocationSource: 'review_opt_out_link',
      reason: 'customer_review_opt_out',
      idempotencyKey: idemKey,
    });
    assert.equal(optOut2.idempotentReplay, true);
    assert.equal(optOut2.revocation.id, optOut1.revocation.id);

    const checkAfterOptOut = await getCompletedServiceJobForReviewRecord(tenantAId, contactAId, completedJobId);
    assert.equal(checkAfterOptOut.optedOut, true);
    assert.equal(checkAfterOptOut.revocation?.purpose, 'review_invite');

    // Tenant B shares phone number +4531223344 but MUST NOT inherit suppression.
    const checkTenantB = await getCompletedServiceJobForReviewRecord(tenantBId, contactBId, completedJobBId);
    assert.equal(checkTenantB.optedOut, false);
    assert.equal(checkTenantB.job?.id, completedJobBId);

    // Purpose='all' opt-out on Tenant B also suppresses review invites for Tenant B.
    const optOutAllB = await insertReviewOptOutRevocationRecord({
      tenantId: tenantBId,
      contactId: contactBId,
      channel: 'sms',
      purpose: 'all',
      idempotencyKey: `review-optout-all-${suffix}`,
    });
    assert.equal(optOutAllB.revocation.purpose, 'all');

    const checkTenantBAfterAll = await getCompletedServiceJobForReviewRecord(tenantBId, contactBId, completedJobBId);
    assert.equal(checkTenantBAfterAll.optedOut, true);
  } finally {
    await adminSql`delete from public.google_reviews where tenant_id in (${tenantAId}::uuid, ${tenantBId}::uuid)`;
    await adminSql`delete from public.service_jobs where tenant_id in (${tenantAId}::uuid, ${tenantBId}::uuid)`;
  }
});
