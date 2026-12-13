/**
 * Fix lane V6 (Zenith Mode-B remediation, client-experience mission).
 *
 * Re-audits the remaining Lane C items against the current tree:
 *  C#6  DAWA resolver must never silently pick a different address
 *  C#9  explicit human review before publish (no self-certification)
 *  C#10 copilot reads the real contractor_quotes table
 *  C#11 an inbound customer reply cancels pending follow-up steps
 *  C#12 cost ledger renders stored payroll rates, not static presets
 *  C#14 review marketing consent is not concatenated into feedback
 *  C#15 review-token opt-out is bound to the token contact
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { detectPersonalizedPricingUsed } from '../src/lib/quotes/offer-integrity';

const readSource = (relPath: string) => readFileSync(new URL(relPath, import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// C#9: explicit review step, publish cannot self-certify
// ---------------------------------------------------------------------------

test('C#9: publish requires a previously recorded review instead of certifying one itself', () => {
  const route = readSource('../src/app/api/quotes/offers/route.ts');

  // A dedicated review action records the reviewer.
  assert.match(route, /action: z\.literal\('review'\)/);
  assert.match(route, /body\.action === 'review'/);
  assert.match(route, /reviewedByUserId: session\.userId/);

  // Publish refuses an unreviewed draft.
  assert.match(route, /!existing\.reviewed_at \|\| !existing\.reviewed_by_user_id/);
  assert.match(route, /code: 'MISSING_HUMAN_REVIEW'/);

  // Publish forwards the stored review evidence, never a fresh timestamp.
  assert.match(route, /reviewedByUserId: existing\.reviewed_by_user_id/);
  assert.match(route, /reviewedAt: existing\.reviewed_at/);
  assert.doesNotMatch(route, /reviewedAt: new Date\(\)\.toISOString\(\)/);

  // Creation remains unreviewed.
  assert.match(route, /reviewedByUserId: null/);
});

test('C#9: personalized-pricing usage is derived from line-item signals and enforced at creation', () => {
  assert.equal(
    detectPersonalizedPricingUsed([
      { title: 'Fliser', code: 'learned_pricing_calibration', lineTotalIncVatDkk: 1000 },
    ]),
    true,
  );
  assert.equal(
    detectPersonalizedPricingUsed([{ title: 'Fliser', code: 'material_tiles' }]),
    false,
  );
  assert.equal(detectPersonalizedPricingUsed(undefined), false);

  const route = readSource('../src/app/api/quotes/offers/route.ts');
  assert.match(route, /const personalizedPricingUsed = detectPersonalizedPricingUsed\(body\.lineItems\)/);
  assert.match(route, /personalizedPricingUsed && body\.personalizedPricingDisclosed !== true/);
  assert.match(route, /code: 'MISSING_PERSONALIZED_PRICING_DISCLOSURE'/);
});

// ---------------------------------------------------------------------------
// C#14: review marketing consent is a separate signal, bounded feedback
// ---------------------------------------------------------------------------

test('C#14: the marketing opt-in is never concatenated into review feedback', () => {
  const page = readSource('../src/app/review/[token]/page.tsx');
  const route = readSource('../src/app/api/review/[token]/route.ts');

  assert.doesNotMatch(page, /Valgfrit samtykke/);
  assert.match(page, /marketingOptIn: projectUpdatesOptIn/);
  assert.match(page, /maxLength=\{2000\}/);

  assert.match(route, /marketingOptIn: z\.boolean\(\)/);
  assert.match(route, /MAX_REVIEW_FEEDBACK_LENGTH = 2000/);
  assert.match(route, /Feedback must be \$\{MAX_REVIEW_FEEDBACK_LENGTH\} characters or fewer/);
  assert.doesNotMatch(route, /marketingOptIn.*feedbackText/);
});

// ---------------------------------------------------------------------------
// C#15: review-token opt-out binds the contact, not a caller-supplied endpoint
// ---------------------------------------------------------------------------

test('C#15: review-token opt-out resolves the endpoint from the token contact', () => {
  const optOut = readSource('../src/app/api/consent/opt-out/route.ts');
  assert.match(optOut, /verifyReviewToken\(body\.token\)/);
  assert.match(optOut, /body\.contactId !== reviewTokenPayload\.contactId/);
  assert.match(optOut, /endpoint is bound to the contact in the review link/);
  assert.match(optOut, /contactId: reviewTokenPayload\.contactId/);
});

// ---------------------------------------------------------------------------
// C#6 / C#10 / C#11 / C#12: re-audited Lane C items
// ---------------------------------------------------------------------------

test('C#6: DAWA ambiguity is reported, never collapsed to an arbitrary hit', () => {
  const dawa = readSource('../src/lib/quotes/dawa-address.ts');
  assert.match(dawa, /status: 'ambiguous'/);
  assert.match(dawa, /street_only_without_house_number/);
  assert.match(dawa, /never silently picks hit #1/);
});

test('C#10: copilot reads contractor_quotes, not a non-existent formal_offers table', () => {
  const copilot = readSource('../src/lib/copilot/tenant-actions.ts');
  assert.doesNotMatch(copilot, /formal_offers/);
  assert.match(copilot, /from public\.contractor_quotes/);
});

test('C#11: an inbound customer reply cancels pending follow-up steps', () => {
  const turn = readSource('../src/lib/ai/receptionist-text-turn.ts');
  assert.match(turn, /cancelPendingFollowupsAdmin\([^)]*'customer_replied'/);
});

test('C#12: cost ledger renders stored payroll rates instead of static presets', () => {
  const panel = readSource('../src/components/portal/CostLedgerPanel.tsx');
  assert.doesNotMatch(panel, /OK25/);
  assert.match(panel, /effective_billable_cost_per_hour_dkk/);
  assert.match(panel, /loaded_cost_per_paid_hour_dkk/);
  assert.match(panel, /setRoles\(/);
});
