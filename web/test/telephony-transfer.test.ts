import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeE164 } from '../src/lib/db/telephony';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('migration 0026 adds telephony_numbers, call_transfers, transfer columns, and RLS', () => {
  const sql = read('../../db/migrations/0026_telephony_transfer_and_numbers.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.telephony_numbers/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.call_transfers/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS transfer_enabled/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS transfer_target_phone/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS transfer_conditions/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS sound_profile/);
  assert.match(sql, /ALTER TABLE public\.telephony_numbers ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /ALTER TABLE public\.call_transfers ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /prevent_tenant_reassignment/);
  assert.match(sql, /NEW\.transfer_target_phone IS DISTINCT FROM OLD\.transfer_target_phone/);
});

test('normalizeE164 normalizes Danish 8-digit, 00-prefixed, and international numbers', () => {
  assert.equal(normalizeE164('30 40 50 60'), '+4530405060');
  assert.equal(normalizeE164('+45 35 43 21 10'), '+4535432110');
  assert.equal(normalizeE164('0045 32 12 34 56'), '+4532123456');
  assert.equal(normalizeE164('123'), null);
});

test('new telephony DB & API modules stay strictly inside RLS without adminSql', () => {
  for (const rel of [
    '../src/lib/db/telephony.ts',
    '../src/lib/livekit/sip.ts',
    '../src/app/api/telephony/transfer/route.ts',
    '../src/app/api/telephony/provision/route.ts',
    '../src/app/api/telephony/numbers/route.ts',
    '../src/app/api/telephony/sessions/route.ts',
    '../src/app/api/telephony/sound/route.ts',
  ]) {
    const content = read(rel);
    assert.doesNotMatch(content, /adminSql/, `${rel} must never import or call adminSql`);
  }
});

test('AgencyLayout keeps simplified nav and ClientLayout enforces feature provisioning', () => {
  const agencyLayout = read('../src/app/(agency)/agency/layout.tsx');
  assert.match(agencyLayout, /\/agency\/clients/);

  const clientLayout = read('../src/app/(client)/portal/layout.tsx');
  assert.match(clientLayout, /filterClientNavigation/);

  for (const rel of [
    '../src/app/(client)/portal/leads/page.tsx',
    '../src/app/(client)/portal/leads/[id]/page.tsx',
    '../src/app/(client)/portal/leads/new/page.tsx',
    '../src/app/(client)/portal/chat/page.tsx',
    '../src/app/(client)/portal/settings/page.tsx',
  ]) {
    assert.match(read(rel), /isFeatureEnabled\(/, `${rel} must enforce feature entitlements`);
  }

  const featuresCard = read('../src/components/agency/ClientFeaturesCard.tsx');
  assert.match(featuresCard, /name="features"/);
  assert.match(featuresCard, /masterOptOut\s*\?/);
});
