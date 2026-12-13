import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAuthoritativeProjectMemoryNote,
  mergeProjectScope,
  normalizeProjectScope,
  resolveEffectiveSquareMeters,
} from '../src/lib/identity/customer-linking';
import { evaluateWithdrawalEligibility } from '../src/lib/quotes/quote-compliance';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const readRepoFile = (relPath: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');

const trusted = () => readRepoFile('web/src/lib/db/trusted-records.ts');

describe('B#3 cross-channel scope vocabulary (voice snake_case <-> chat camelCase)', () => {
  it('maps voice keys onto the canonical chat vocabulary and keeps channel-only keys', () => {
    const scope = normalizeProjectScope({
      job_type: 'bathroom',
      square_meters: 12,
      house_footprint_meters: 80,
      postcode: '2100',
      source_channel: 'voice',
      urgency: 'soon',
    });
    assert.equal(scope.projectType, 'bathroom');
    assert.equal(scope.squareMeters, 12);
    assert.equal(scope.houseFootprintMeters, 80);
    assert.equal(scope.postcode, '2100');
    assert.equal((scope as Record<string, unknown>).source_channel, 'voice');
    assert.equal((scope as Record<string, unknown>).urgency, 'soon');
  });

  it('prefers the canonical chat value when both spellings coexist, but lets snake_case fill an empty field', () => {
    const both = normalizeProjectScope({ square_meters: 8, squareMeters: 12 });
    assert.equal(both.squareMeters, 12);

    const staleCanonical = normalizeProjectScope({ square_meters: 12, squareMeters: null });
    assert.equal(staleCanonical.squareMeters, 12);
  });

  it('coerces numeric strings and merges a voice patch into chat state without losing roof context', () => {
    const voicePatch = normalizeProjectScope({ square_meters: '14', job_type: 'roof' });
    assert.equal(voicePatch.squareMeters, 14);

    const merged = mergeProjectScope(
      { squareMeters: 12, areaSource: 'roof', postcode: '2100' },
      voicePatch,
      [],
      [],
      '2026-12-13T10:00:00Z',
    );
    assert.equal(merged.scope.squareMeters, 14);
    assert.equal(merged.scope.projectType, 'roof');
    assert.equal(merged.scope.postcode, '2100');
  });

  it('makes voice facts visible to the project memory note and square-meter resolver', () => {
    const note = buildAuthoritativeProjectMemoryNote({
      project_type: '',
      current_scope_json: { job_type: 'plumbing', square_meters: 9 },
      refusals_json: [],
    });
    assert.match(note, /projekt=plumbing/);
    assert.match(note, /aktuelt_areal=9 m²/);

    assert.equal(
      resolveEffectiveSquareMeters({
        activeProjectScope: { square_meters: 9 },
      }),
      9,
    );
  });
});

describe('B#4/B#5 project selection and serialized upsert', () => {
  it('requires an explicit project id to be the contact own active project and prefers the matching project type on fallback', () => {
    const source = trusted();
    const fn = source.slice(
      source.indexOf('export async function upsertCustomerProjectRecord'),
      source.indexOf('export interface ShowcasePricingReviewInput'),
    );
    assert.match(fn, /pg_advisory_xact_lock\(hashtext\(/);
    assert.match(fn, /customer_project:/);
    assert.match(fn, /where id = \$\{explicitProjectId\}::uuid[\s\S]{0,220}and contact_id = \$\{input\.contactId\}::uuid[\s\S]{0,120}and status = 'active'/);
    assert.match(fn, /lower\(project_type\) = lower\(\$\{projectType\}\)/);
    assert.match(fn, /current_scope_json = \$\{jsonb\(rawScope as postgres\.JSONValue\)\}::jsonb/);
    assert.match(fn, /refusals_json = \$\{jsonb\(rawRefusals as postgres\.JSONValue\)\}::jsonb/);
    assert.match(fn, /for \(let i = 0; i < 5; i \+= 1\)/);
  });
});

describe('B#6 visitor resolution serialization and unique-violation recovery', () => {
  it('locks per tenant plus phone/visitor key and recovers instead of returning 500', () => {
    const source = trusted();
    const fn = source.slice(
      source.indexOf('export async function resolvePublicVisitorContactRecord'),
      source.indexOf('export interface CustomerProjectRecord'),
    );
    assert.match(fn, /pg_advisory_xact_lock\(hashtext\(/);
    assert.match(fn, /visitor:\$\{input\.tenantId\}:\$\{normalizedPhone \?\? cleanKey\}/);
    assert.match(fn, /isUniqueViolation/);
    assert.match(fn, /code === '23505'/);
    assert.match(fn, /savepoint\(async \(sp\) => sp`/);
    assert.match(fn, /Visitor contact could not be resolved/);
  });
});

describe('B#13 verified merge completeness', () => {
  it('re-parents the remaining contact-owned tables and carries CRM value in the same tenant-guarded transaction', () => {
    const source = trusted();
    const start = source.indexOf("if (decision.action === 'merge_confirmed')");
    const end = source.indexOf("if (decision.action === 'keep_separate_ambiguous')", start);
    const block = source.slice(start, end);

    for (const table of ['call_logs', 'followup_sequences', 'google_reviews', 'service_jobs']) {
      assert.match(block, new RegExp(`update public\\.${table}`), table);
    }
    assert.match(block, /pipeline_stage = case/);
    assert.match(block, /lead_score = greatest\(lead_score/);
    assert.match(block, /estimated_value_dkk = greatest\(coalesce\(estimated_value_dkk, 0\)/);
    assert.match(block, /tenant_id = \$\{input\.tenantId\}::uuid and contact_id = \$\{sourceId\}::uuid/);
  });
});

describe('B#14 recordChatEstimate pre-0042 fallback', () => {
  it('isolates the project-linked insert in a savepoint and retries the legacy shape', () => {
    const source = trusted();
    const fn = source.slice(
      source.indexOf('export async function recordChatEstimate'),
      source.indexOf('export async function requestChatInspection'),
    );
    assert.match(fn, /isMissingRelationOrColumn/);
    assert.match(fn, /savepoint\(async \(sp\) => insertEstimate\(sp, true\)\)/);
    assert.match(fn, /return insertEstimate\(tx, false\)/);
    assert.match(fn, /savepoint\(async \(sp\) => \{[\s\S]{0,120}update public\.customer_projects/);
  });
});

describe('C#2 withdrawal uses the full statutory evaluator', () => {
  it('evaluates the § 19(4) extension instead of hard-capping at 14 days', () => {
    const acceptedAtIso = '2026-01-01T10:00:00Z';
    const lateWithdrawal = '2026-03-01T10:00:00Z';
    const undisclosed = evaluateWithdrawalEligibility({
      acceptedAtIso,
      withdrawnAtIso: lateWithdrawal,
      earlyStartRequested: false,
      earlyStartAcknowledged: false,
      totalIncVatDkk: 10000,
    });
    assert.equal(undisclosed.extendedDueToMissingDurableNotice, true);
    assert.equal(undisclosed.timelyWithdrawal, true);

    const disclosed = evaluateWithdrawalEligibility({
      acceptedAtIso,
      durableConfirmationDeliveredAtIso: acceptedAtIso,
      withdrawnAtIso: lateWithdrawal,
      earlyStartRequested: false,
      earlyStartAcknowledged: false,
      totalIncVatDkk: 10000,
    });
    assert.equal(disclosed.timelyWithdrawal, false);

    const source = trusted();
    const fn = source.slice(
      source.indexOf('export async function recordCustomerWithdrawalRecord'),
      source.indexOf('export async function completeContractorQuoteWorkRecord'),
    );
    assert.match(fn, /evaluateWithdrawalEligibility\(/);
    assert.match(fn, /durableConfirmationDeliveredAtIso/);
    assert.match(fn, /eligibility\.effectiveDeadlineIso/);
    assert.match(fn, /forbrugeraftaleloven § 19, stk\. 4/);
    assert.doesNotMatch(fn, /accepted_at \+ interval '14 days'/);
  });
});

describe('C#12 cost ledger uses stored payroll values', () => {
  it('selects the stored payroll percentages and does not hardcode the OK25 preference', () => {
    const source = trusted();
    const fn = source.slice(
      source.indexOf('export async function loadTenantCostLedgerRecord'),
      source.indexOf('export interface ActiveQuotePricingLessonRecord'),
    );
    for (const column of [
      'feriepenge_pct::float8',
      'sh_fritvalg_pct::float8',
      'employer_pension_pct::float8',
      'social_atp_aubi_dkk_per_hour::float8',
      'utilization_rate::float8',
    ]) {
      assert.match(fn, new RegExp(column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.doesNotMatch(fn, /true as prefer_ok25_decomposition/);
    assert.match(fn, /base_hourly_wage_dkk is not null[\s\S]{0,200}as prefer_ok25_decomposition/);
  });
});

describe('C#20 overrun percentage unit contract', () => {
  it('persists percentage points and documents the fraction used by the compliance helper', () => {
    const source = trusted();
    const fn = source.slice(
      source.indexOf('export async function createOrGetOverrunAlertRecord'),
      source.indexOf('export async function listExpiredUnheldMediaFilesRecord'),
    );
    assert.match(fn, /UNIT CONTRACT/);
    assert.match(fn, /percentage points \(15 means \+15 %\)/);
    assert.match(fn, /evaluateEstimateOverrunAlert returns the same ratio as a fraction/);
    assert.match(fn, /const overrunFraction = \(revisedOre - baselineOre\) \/ baselineOre/);
    assert.match(fn, /Math\.round\(overrunFraction \* 100 \* 10000\) \/ 10000/);
  });
});
