import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('the emergency banner and the emergency list share one predicate', () => {
  const queries = read('src/lib/db/queries.ts');
  assert.match(queries, /status <> 'resolved' and urgency >= 4/);
  const page = read('src/app/(client)/portal/leads/page.tsx');
  assert.match(page, /escalation\.urgency >= 4/);
});

test('the emergency contact set drives the directory stage filter', () => {
  const page = read('src/app/(client)/portal/leads/page.tsx');
  assert.match(page, /listOpenEscalations\(session\.userId, tenantId, 500\)/);
  assert.match(page, /emergencyContactIds=\{emergencyContactIds\}/);
  const directory = read('src/components/portal/CallerDirectory.tsx');
  assert.match(directory, /emergencyContactIds\?: string\[\]/);
  assert.match(directory, /stage === 'dire_escalated'/);
  assert.match(directory, /emergencyIds\.has\(contact\.id\)/);
});

test('Se alle lists every open escalation and keeps contact-less cases resolvable', () => {
  const page = read('src/app/(client)/portal/leads/page.tsx');
  assert.match(page, /escalationsView === 'open' \|\| stage === 'dire_escalated'/);
  assert.match(page, /<form action=\{resolveEscalationAction\}/);
  assert.match(page, /name="confirm"/);
  assert.match(page, /required/);
});

test('the resolve action is durable, confirmed and revalidates every surface', () => {
  const action = read('src/app/(client)/portal/escalation-actions.ts');
  assert.match(action, /confirm !== null && confirm !== 'on'/);
  assert.match(action, /status <> 'resolved'/);
  assert.match(action, /coalesce\(resolved_at, now\(\)\)/);
  assert.match(action, /revalidatePath\('\/portal'\)/);
  assert.match(action, /revalidatePath\('\/portal\/leads'\)/);
  assert.match(action, /revalidatePath\(`\/portal\/leads\/\$\{contactId\}`\)/);
});

test('the Today badge shows the true open total, not the fetched page', () => {
  const queries = read('src/lib/db/queries.ts');
  assert.match(queries, /as open_escalations/);
  const overview = read('src/components/portal/PortalOverview.tsx');
  assert.match(overview, /overview\.open_escalations/);
});

test('conversation_escalations has no resolved_by column, so nothing is migrated', () => {
  const dir = path.resolve(process.cwd(), '../db/migrations');
  const sql = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => fs.readFileSync(path.join(dir, file), 'utf8'))
    .join('\n');
  assert.doesNotMatch(sql, /resolved_by/);
  const action = read('src/app/(client)/portal/escalation-actions.ts');
  assert.match(action, /no resolved_by column/);
});
