import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('public AI chat never falls back to an arbitrary first tenant', () => {
  const route = read('src/app/api/ai/chat/route.ts');
  assert.doesNotMatch(route, /getPortalWorkspace/);
  assert.match(route, /if \(!slug\) \{\s*return jsonError\("workspaceSlug is required", 400\);/);
  assert.match(route, /const workspace = await getWorkspaceBySlug\(slug\);/);
});

test('calendar booking SMS metrics are scoped to the booking tenant', () => {
  const route = read('src/app/api/calendar/book/route.ts');
  assert.match(
    route,
    /computeSmsMetrics\(SMS_STORE\.filter\(\(record\) => record\.workspaceId === tenantId\)\)/,
  );
  assert.doesNotMatch(route, /computeSmsMetrics\(SMS_STORE\)/);
});

test('agency SMS requires an explicit workspace and never guesses the first tenant', () => {
  const route = read('src/app/api/telephony/sms/route.ts');
  assert.doesNotMatch(route, /getAgencyWorkspace/);
  assert.match(route, /workspaceId is required when sending from the agency console/);
  assert.match(route, /const requestedWorkspaceId = workspaceIdParam \?\? \(session\.isAgency \? null : session\.tenantIds\[0\]\)/);
  // Reads stay tenant-scoped for client sessions.
  assert.match(route, /SMS_STORE\.filter\(\(r\) => session\.tenantIds\.includes\(r\.workspaceId\)\)/);
});

test('agency preview stays agency-only, bounded, and explicitly exitable', () => {
  const route = read('src/app/api/agency/preview-portal/route.ts');
  assert.match(route, /apiRequireAgency\(\)/);
  assert.match(route, /httpOnly: true/);
  assert.match(route, /maxAge: 60 \* 60 \* 4/);
  assert.match(route, /res\.cookies\.delete\(AGENCY_PREVIEW_COOKIE\)/);
  // Client accounts never read a preview cookie.
  const context = read('src/lib/auth/portal-context.ts');
  assert.match(context, /if \(!session\.isAgency\) \{/);
  assert.match(context, /return \{ tenantId, isAgencyPreview: false \};/);
});
