import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { authorizeAuthenticatedMutation } from '../src/lib/auth/guard';
import type { SessionUser } from '../src/lib/auth/session';

function read(relPath: string): string {
  return readFileSync(new URL(relPath, import.meta.url), 'utf8');
}

test('telephony mutation routes reject read-only LOCAL_VIEWER_NO_AUTH fallback sessions', () => {
  const transferRoute = read('../src/app/api/telephony/transfer/route.ts');
  assert.match(transferRoute, /apiMutationSession/);
  assert.match(transferRoute, /authorizeAuthenticatedMutation/);

  const numbersRoute = read('../src/app/api/telephony/numbers/route.ts');
  assert.match(numbersRoute, /apiRequireAgencyMutation/);

  const provisionRoute = read('../src/app/api/telephony/provision/route.ts');
  assert.match(provisionRoute, /apiRequireAgencyMutation/);

  const dispatchRoute = read('../src/app/api/telephony/dispatch/route.ts');
  assert.match(dispatchRoute, /apiMutationSession/);

  const soundRoute = read('../src/app/api/telephony/sound/route.ts');
  assert.match(soundRoute, /apiRequireAgencyMutation/);

  const smsRoute = read('../src/app/api/telephony/sms/route.ts');
  assert.match(smsRoute, /apiMutationSession/);
  assert.match(smsRoute, /simulated:\s*true/);
});

test('authorizeAuthenticatedMutation blocks local viewer fallback and cross-tenant transfer attempts', () => {
  const viewerSession: SessionUser = {
    userId: '11111111-1111-4111-8111-111111111111',
    email: 'viewer@local.dev',
    fullName: 'Local Viewer',
    isAgency: true,
    tenantIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    mustChangePassword: false,
    isLocalViewerFallback: true,
  };
  const viewerRes = authorizeAuthenticatedMutation(viewerSession, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(viewerRes.ok, false);
  if (!viewerRes.ok) assert.equal(viewerRes.status, 401);

  const clientOwner: SessionUser = {
    userId: '22222222-2222-4222-8222-222222222222',
    email: 'owner@contractor-a.dk',
    fullName: 'Contractor A Owner',
    isAgency: false,
    tenantIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    mustChangePassword: false,
    isLocalViewerFallback: false,
  };
  const crossTenantRes = authorizeAuthenticatedMutation(clientOwner, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  assert.equal(crossTenantRes.ok, false);
  if (!crossTenantRes.ok) assert.equal(crossTenantRes.status, 403);

  const sameTenantRes = authorizeAuthenticatedMutation(clientOwner, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(sameTenantRes.ok, true);
});

test('voice worker call-memory split preserves unconsented structured summary without storing raw audio or transcript', () => {
  const mainPy = read('../../agent-worker/main.py');
  assert.match(mainPy, /build_structured_call_summary/);
  assert.match(mainPy, /persist_call_enquiry_summary/);
  assert.match(mainPy, /discard_unconsented_session_audio/);

  const dbPy = read('../../agent-worker/services/db.py');
  assert.match(dbPy, /async def persist_call_enquiry_summary/);
  assert.match(dbPy, /COALESCE\(NULLIF\(trim\(summary\), ''\), \$3\)/);
});
