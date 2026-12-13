import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('the receptionist test lives on the Simulator page, not Today', () => {
  const overview = read('src/components/portal/PortalOverview.tsx');
  assert.doesNotMatch(overview, /test-receptionist/);
  assert.doesNotMatch(overview, /<CallPanel/);
  const simulator = read('src/app/(client)/portal/simulator/page.tsx');
  assert.match(simulator, /id="test-receptionist"/);
  assert.match(simulator, /data-guide="test-ai"/);
  assert.match(simulator, /<CallPanel/);
});

test('the simulator page converges one customer into one history', () => {
  const simulator = read('src/app/(client)/portal/simulator/page.tsx');
  assert.match(simulator, /getSimulatorCustomerHistory/);
  assert.match(simulator, /Historik & hukommelse/);
  assert.match(simulator, /aria-label=\{t\('Vælg kunde', 'Choose customer'\)\}/);
  assert.match(simulator, /searchParams/);
});

test('the guide voice step points at the simulator after the move', () => {
  const guide = read('src/components/portal/PortalGuide.tsx');
  assert.match(guide, /route: previewRoute \? assistant : '\/portal\/simulator'/);
});

test('resolve opens the lead chat first and the tick lives on the lead page', () => {
  const overview = read('src/components/portal/PortalOverview.tsx');
  assert.match(overview, /\?escalation=\$\{escalation\.id\}/);
  const lead = read('src/app/(client)/portal/leads/[id]/page.tsx');
  assert.match(lead, /searchParams/);
  assert.match(lead, /getOpenEscalationForContact/);
  assert.match(lead, /name="contactId" value=\{contact\.id\}/);
  assert.match(lead, /Marker klaret/);
  const action = read('src/app/(client)/portal/escalation-actions.ts');
  assert.match(action, /revalidatePath\(`\/portal\/leads\/\$\{contactId\}`\)/);
});

test('a resolved follow-up leaves both surfaces', () => {
  const queries = read('src/lib/db/queries.ts');
  assert.match(queries, /e\.status <> 'resolved'/);
  const action = read('src/app/(client)/portal/escalation-actions.ts');
  assert.match(action, /status = 'resolved'/);
});
