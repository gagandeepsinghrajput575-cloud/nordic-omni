import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function createTenantWithAgentSource(): string {
  const src = readFileSync(
    fileURLToPath(new URL('../src/lib/db/mutations.ts', import.meta.url)),
    'utf8'
  );
  const start = src.indexOf('export async function createTenantWithAgent');
  assert.ok(start >= 0, 'createTenantWithAgent must exist in mutations.ts');
  const end = src.indexOf('export ', start + 1);
  return src.slice(start, end < 0 ? undefined : end);
}

test('workspace creation provisions the owner exactly once', () => {
  const fn = createTenantWithAgentSource();
  assert.match(fn, /provision_tenant_member\(/, 'owner is provisioned via provision_tenant_member');
  assert.doesNotMatch(
    fn,
    /subaccount_create_user/,
    'must not insert the same owner a second time (unique idx_users_email_lower rolls back the workspace)'
  );
});

test('the sub-account manager keeps its own user-creation path', () => {
  const src = readFileSync(
    fileURLToPath(new URL('../src/lib/db/subaccounts.ts', import.meta.url)),
    'utf8'
  );
  assert.match(src, /subaccount_create_user/, 'sub-account logins still use subaccount_create_user');
});
