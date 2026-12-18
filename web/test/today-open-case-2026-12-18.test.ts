import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

const overview = () => read('src/components/portal/PortalOverview.tsx');
const leadDetail = () => read('src/app/(client)/portal/leads/[id]/page.tsx');

test('Open case on a contact never writes', () => {
  const source = overview();
  assert.ok(source.includes("t('Åbn sag', 'Open case')"));
  const contactBranch = source.slice(
    source.indexOf('if (escalation.contact_id)'),
    source.indexOf('// No contact'),
  );
  assert.match(contactBranch, /<Link/);
  assert.doesNotMatch(contactBranch, /<form/);
  assert.doesNotMatch(contactBranch, /resolveEscalationAction/);
});

test('a contact-less case expands, then resolves only after confirmation', () => {
  const source = overview();
  const details = source.slice(source.indexOf('<details'));
  assert.match(details, /t\('Åbn sag', 'Open case'\)/);
  assert.match(details, /<form action=\{resolveEscalationAction\}/);
  assert.match(details, /name="confirm"/);
  assert.match(details, /required/);
  assert.ok(details.indexOf('name="confirm"') < details.indexOf('Marker klaret'));
});

test('a case links to its lead detail with the escalation pinned to the conversation', () => {
  const source = overview();
  assert.match(
    source,
    /\/portal\/leads\/\$\{escalation\.contact_id\}\?escalation=\$\{escalation\.id\}#customer-conversation/,
  );
  assert.match(source, /\$\{leadsHref\}\?stage=dire_escalated/);
});

test('the emergency summary always shows an open dire case', () => {
  const source = overview();
  assert.match(source, /Math\.max\(overview\.dire/);
  assert.match(source, /direCount > 0/);
  assert.match(source, /singleEmergency\?\.contact_id/);
  assert.match(source, /href=\{emergencyHref\}/);
  // Multiple emergencies keep the filtered list; a lone contact-less one resolves inline.
  assert.match(source, /<details/);
  assert.match(source, /name="escalationId" value=\{singleEmergency\.id\}/);
  assert.match(source, /name="confirm"/);
});

test('Today renders every fetched row and does not present the cap as the total', () => {
  const source = overview();
  assert.doesNotMatch(source, /escalations\.slice\(/);
  assert.match(source, /escalations\.map\(/);
  assert.match(source, /overview\.open_escalations/);
  assert.match(source, /escalations=open/);
});

test('Today keeps the phone layout, two stats and 44px targets', () => {
  const source = overview();
  assert.equal((source.match(/<Stat\b/g) ?? []).length, 2);
  assert.match(source, /xl:grid-cols-\[minmax\(0,1fr\)_minmax\(0,340px\)\]/);
  assert.match(source, /min-h-11/);
});

test('resolving lives in the pinned case on the lead detail page', () => {
  const source = leadDetail();
  assert.match(source, /getOpenEscalationForContact/);
  assert.match(source, /<form action=\{resolveEscalationAction\}/);
  assert.match(source, /name="contactId" value=\{contact\.id\}/);
  assert.match(source, /id="customer-conversation"/);
  assert.ok(source.includes("t('Marker klaret', 'Mark resolved')"));
});

test('a stale case link explains itself with a way back to Today', () => {
  const source = leadDetail();
  assert.match(source, /getEscalationForTenant/);
  assert.match(source, /<StaleCaseNote/);
  assert.ok(source.includes("t('Sagen er allerede klaret', 'This case is already resolved')"));
  assert.ok(source.includes("t('Tilbage til I dag', 'Back to Today')"));
  assert.match(source, /href="\/portal"/);
});
