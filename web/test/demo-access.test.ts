import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEMO_TENANT_COOKIE,
  demoTenantCookieOptions,
  signDemoTenantToken,
  verifyDemoTenantToken,
} from '../src/lib/auth/demo-access';
import { decidePortalTenant } from '../src/lib/auth/portal-context';
import { isReadOnlySession } from '../src/lib/auth/guard';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const root = process.cwd();
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

test('demo capability is signed, workspace-scoped and rejects tampering', () => {
  const token = signDemoTenantToken(TENANT);
  assert.equal(verifyDemoTenantToken(token), TENANT);
  assert.equal(DEMO_TENANT_COOKIE, 'omni_demo_tenant');

  // Any mutation of the payload or the MAC invalidates the capability.
  const [payload, mac] = token.split('.');
  const flipped = payload.slice(0, -1) + (payload.endsWith('A') ? 'B' : 'A');
  assert.equal(verifyDemoTenantToken(`${flipped}.${mac}`), null);
  const flippedMac = mac.slice(0, -1) + (mac.endsWith('0') ? '1' : '0');
  assert.equal(verifyDemoTenantToken(`${payload}.${flippedMac}`), null);

  // It names one workspace only: a different id never round-trips.
  assert.notEqual(verifyDemoTenantToken(signDemoTenantToken(OTHER)), TENANT);

  assert.equal(verifyDemoTenantToken(''), null);
  assert.equal(verifyDemoTenantToken('garbage'), null);
  assert.equal(verifyDemoTenantToken(undefined), null);
  assert.throws(() => signDemoTenantToken('not-a-uuid'));
});

test('demo capability expires', () => {
  const ttl = 60;
  const token = signDemoTenantToken(TENANT, ttl);
  const now = Math.floor(Date.now() / 1000);
  assert.equal(verifyDemoTenantToken(token, now), TENANT);
  assert.equal(verifyDemoTenantToken(token, now + ttl + 1), null);
});

test('demo cookie is HttpOnly, same-site and short lived', () => {
  const options = demoTenantCookieOptions(true);
  assert.equal(options.httpOnly, true);
  assert.equal(options.sameSite, 'lax');
  assert.equal(options.secure, true);
  assert.equal(options.path, '/');
  assert.ok(options.maxAge > 0 && options.maxAge <= 24 * 60 * 60);
  assert.equal(demoTenantCookieOptions(false).secure, false);
});

test('demo sessions are read-only, exactly like the local viewer fallback', () => {
  assert.equal(isReadOnlySession({ isDemoViewer: true }), true);
  assert.equal(isReadOnlySession({ isLocalViewerFallback: true }), true);
  assert.equal(isReadOnlySession({}), false);
  assert.equal(isReadOnlySession(null), false);
});

test('portal tenant resolution pins clients and prefers the demo view for agency staff', () => {
  const demoCookie = signDemoTenantToken(TENANT);

  // Client accounts are always pinned to their own tenant and ignore cookies.
  assert.deepEqual(
    decidePortalTenant({ isAgency: false, tenantIds: [OTHER] }, { previewTenantId: TENANT, demoTenantCookie: demoCookie }),
    { tenantId: OTHER, isAgencyPreview: false },
  );
  assert.deepEqual(
    decidePortalTenant({ isAgency: false, tenantIds: [] }, {}),
    { redirectTo: '/no-access' },
  );

  // A read-only demo viewer is pinned to the capability's workspace.
  assert.deepEqual(
    decidePortalTenant(
      { isAgency: false, tenantIds: [TENANT], isDemoViewer: true },
      { previewTenantId: OTHER },
    ),
    { tenantId: TENANT, isAgencyPreview: false, isDemoView: true },
  );

  // Agency: the demo view wins over a stale preview, so no banner appears.
  assert.deepEqual(
    decidePortalTenant({ isAgency: true, tenantIds: [] }, { previewTenantId: OTHER, demoTenantCookie: demoCookie }),
    { tenantId: TENANT, isAgencyPreview: false, isDemoView: true },
  );
  assert.deepEqual(
    decidePortalTenant({ isAgency: true, tenantIds: [] }, { previewTenantId: OTHER }),
    { tenantId: OTHER, isAgencyPreview: true },
  );
  assert.deepEqual(
    decidePortalTenant({ isAgency: true, tenantIds: [] }, { demoTenantCookie: 'forged' }),
    { redirectTo: '/agency' },
  );
});

test('the demo link opens the portal, preserves explicit showcase views and never opens real clients', () => {
  const showcase = read('src/app/showcase/[slug]/page.tsx');
  // Bare demo link -> read-only portal.
  assert.match(showcase, /redirect\(`\/api\/demo\/\$\{slug\}\?next=\/portal`\)/);
  // Explicit views (dashboard/leads/settings/assistant/classic) and saved
  // personalized links still render the showcase.
  assert.match(showcase, /if \(!requestedView && !p && !section && !panel\)/);

  const demoRoute = read('src/app/api/demo/[slug]/route.ts');
  // Only active demo workspaces may receive the capability.
  assert.match(demoRoute, /workspace_type \?\? ''\) !== 'demo'/);
  assert.match(demoRoute, /signDemoTenantToken\(String\(tenant\.id\)\)/);

  // An explicit agency preview supersedes a demo view.
  const previewRoute = read('src/app/api/agency/preview-portal/route.ts');
  assert.match(previewRoute, /res\.cookies\.delete\(DEMO_TENANT_COOKIE\)/);

  // A demo viewer cannot sign out of a session they do not own.
  const layout = read('src/app/(client)/portal/layout.tsx');
  assert.match(layout, /canSignOut=\{!session\.isDemoViewer\}/);

  // The edge gate must let the demo capability through to the server-side
  // validation; it must never be the only check.
  const middleware = read('src/middleware.ts');
  assert.match(middleware, /omni_demo_tenant/);
  assert.match(middleware, /PROTECTED_PREFIXES/);
});
