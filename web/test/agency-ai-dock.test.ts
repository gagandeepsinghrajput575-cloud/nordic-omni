import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveAgencyAiDock } from '../src/components/agency/agency-ai-dock';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('the agency AI launcher is visible across the agency console', () => {
  assert.deepEqual(resolveAgencyAiDock('/agency'), { visible: true, clientId: null });
  assert.deepEqual(resolveAgencyAiDock('/agency/clients'), { visible: true, clientId: null });
  assert.deepEqual(resolveAgencyAiDock('/agency/telephony'), { visible: true, clientId: null });
  assert.deepEqual(resolveAgencyAiDock('/agency/webhooks'), { visible: true, clientId: null });
});

test('the launcher is hidden where the agency shell does not render', () => {
  assert.deepEqual(resolveAgencyAiDock('/agency/login'), { visible: false, clientId: null });
  assert.deepEqual(resolveAgencyAiDock('/agency/login/reset'), { visible: false, clientId: null });
  assert.deepEqual(resolveAgencyAiDock('/portal'), { visible: false, clientId: null });
  assert.deepEqual(resolveAgencyAiDock('/agencyfoo'), { visible: false, clientId: null });
  assert.deepEqual(resolveAgencyAiDock(''), { visible: false, clientId: null });
  assert.deepEqual(resolveAgencyAiDock(null), { visible: false, clientId: null });
  assert.deepEqual(resolveAgencyAiDock(undefined), { visible: false, clientId: null });
});

test('a client workspace route scopes the launcher to that tenant id', () => {
  const tenantId = '8f14e45f-ceea-467f-a1d0-9d1b2c3a4b5c';
  assert.deepEqual(resolveAgencyAiDock(`/agency/clients/${tenantId}`), {
    visible: true,
    clientId: tenantId,
  });
  assert.deepEqual(resolveAgencyAiDock(`/agency/clients/${tenantId}/settings`), {
    visible: true,
    clientId: tenantId,
  });
  assert.deepEqual(resolveAgencyAiDock('/agency/clients/new'), {
    visible: true,
    clientId: null,
  });
});

test('client id segments are decoded defensively', () => {
  assert.equal(resolveAgencyAiDock('/agency/clients/a%20b')?.clientId, 'a b');
  assert.equal(resolveAgencyAiDock('/agency/clients/100%')?.clientId, '100%');
});

test('the launcher opens the existing command center instead of a second assistant', () => {
  const dock = read('src/components/agency/AgencyAiDock.tsx');
  assert.match(dock, /from '\.\/AgencyCommandCenter'/);
  assert.match(dock, /<AgencyCommandCenter mode="modal"/);
  assert.match(dock, /defaultSlug=\{clientId \?\? undefined\}/);
  // No duplicate command pipeline: the dock never talks to the command API itself.
  assert.doesNotMatch(dock, /\/api\/agency\/command/);
  assert.doesNotMatch(dock, /fetch\(/);
});

test('the agency layout mounts the dock inside the console shell', () => {
  const layout = read('src/app/(agency)/agency/layout.tsx');
  assert.match(layout, /import \{ AgencyAiDock \} from '@\/components\/agency\/AgencyAiDock'/);
  assert.match(layout, /<AgencyAiDock \/>/);
  assert.doesNotMatch(layout, /<AgencyCommandCenter/);
});
