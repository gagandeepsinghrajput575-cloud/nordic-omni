import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const migration = read('../../db/migrations/0051_owner_reception_toggle.sql');

test('0051 narrows the tenant guards for the owner reception switch only', () => {
  assert.match(migration, /guard_agency_tenant_controls/);
  assert.match(migration, /guard_tenant_agency_columns/);
  // The exception is keyed to ownership of the row being updated.
  assert.match(migration, /is_tenant_owner\(OLD\.id\)/);
  // reception_mode stays a closed set; the handoff phone needs a handoff mode.
  assert.match(migration, /NEW\.reception_mode IN \('voice_ai', 'human_forward', 'hybrid'\)/);
  assert.match(migration, /NEW\.reception_mode IN \('human_forward', 'hybrid'\)/);
  // Every other agency-only column keeps its unconditional raise.
  for (const column of [
    'status',
    'telephony_mode',
    'flynumber_did',
    'name',
    'slug',
    'enabled_features',
    'master_opt_out',
    'allowed_sender_emails',
    'transfer_enabled',
    'transfer_conditions',
    'record_calls',
  ]) {
    assert.match(migration, new RegExp(`NEW\\.${column} IS DISTINCT FROM OLD\\.${column}`));
  }
});

test('the owner switch shares the locked action with the demo path', () => {
  const action = read('../src/app/(client)/portal/reception-actions.ts');
  // Owner authorization is the ordinary authenticated-owner gate...
  assert.match(action, /authorizeAuthenticatedMutation\(session, tenantId\)/);
  // ...while demo parity keeps the existing allowlist and demo-only DB check.
  assert.match(action, /canToggleDemoReceptionist\(session,/);
  assert.match(action, /requireDemoWorkspace: demoAllowed && !ownerAllowed/);
  assert.match(action, /requireOwnerTenant: ownerAllowed && !session\.isAgency/);
  // Same enum validation and no owner-pool shortcut.
  assert.match(action, /enabledRaw !== 'true' && enabledRaw !== 'false'/);
  assert.match(action, /normalizeE164\(handoffRaw\)/);
  assert.doesNotMatch(action, /adminSql/);
});

test('the DB write locks the row and re-checks ownership and the handoff phone', () => {
  const db = read('../src/lib/db/telephony.ts');
  assert.match(db, /for update/);
  assert.match(db, /requireOwnerTenant/);
  assert.match(db, /is_tenant_owner\(\$\{tenantId\}::uuid\) as ok/);
  assert.match(db, /validateReceptionChange\(/);
  assert.match(db, /transfer_target_phone = \$\{nextHandoffPhone\}/);
});

test('the Today card renders the owner switch with 44px targets and honest states', () => {
  const overview = read('../src/components/portal/PortalOverview.tsx');
  assert.match(overview, /showReceptionSwitch/);
  assert.match(overview, /variant="card"/);
  assert.match(overview, /action=\{setPreviewReceptionistAction\}/);
  assert.match(overview, /showReceptionSwitch = !previewHref && tenant\.reception_mode !== undefined/);

  const toggle = read('../src/components/portal/ReceptionistToggle.tsx');
  assert.match(toggle, /min-h-11/);
  assert.match(toggle, /useActionState/);
  assert.match(toggle, /role="switch"/);
  assert.match(toggle, /aria-checked=\{enabled\}/);
  assert.match(toggle, /Slå receptionisten fra/);
  assert.match(toggle, /Slå receptionisten til/);
  assert.match(toggle, /disabled=\{pending\}/);
});

// --- Live check against a LOCAL database only ---------------------------------
// Applies 0051 inside a transaction, exercises the guards as omni_app, and
// rolls everything back. It never runs against a non-loopback database.

const adminUrl = process.env.DATABASE_ADMIN_URL?.trim();
const localDbUrl = (() => {
  if (!adminUrl) return null;
  try {
    const host = new URL(adminUrl).hostname.replace(/^\[|\]$/g, '');
    return ['127.0.0.1', 'localhost', '::1'].includes(host) ? adminUrl : null;
  } catch {
    return null;
  }
})();

class Rollback extends Error {}

test(
  'owner may toggle reception only; other columns and foreign tenants stay blocked',
  { skip: localDbUrl ? false : 'Set a LOCAL DATABASE_ADMIN_URL to run the reception guard test' },
  async () => {
    const sql = postgres(localDbUrl as string, { max: 1, onnotice: () => {} });
    const body = migration.replace(/^\s*BEGIN;\s*/i, '').replace(/\s*COMMIT;\s*$/i, '');
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        const owner = await tx`
          select tenant_id, user_id from public.tenant_members where role = 'owner' limit 1
        `;
        if (!owner[0]) throw new Rollback();
        const own = owner[0].tenant_id as string;
        const uid = owner[0].user_id as string;
        const foreign = await tx`
          select t.id from public.tenants t
          where t.id <> ${own}
            and not exists (
              select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id = ${uid}
            )
          limit 1
        `;
        const agency = await tx`select user_id from public.agency_members limit 1`;

        const expectBlocked = async (label: string, fn: () => Promise<unknown>, pattern: RegExp) => {
          await tx.unsafe('savepoint expected_failure');
          try {
            await fn();
            assert.fail(`${label} should have been blocked`);
          } catch (error) {
            if (error instanceof assert.AssertionError) throw error;
            const err = error as Error & { code?: string };
            assert.ok(
              pattern.test(err.message) || err.code === '42501',
              `${label} raised an unexpected error: ${err.message}`,
            );
          } finally {
            await tx.unsafe('rollback to savepoint expected_failure');
          }
        };

        // A real owner, through the same omni_app role the portal uses.
        await tx.unsafe('set local session authorization omni_app');
        await tx`select set_config('app.user_id', ${uid}, true)`;

        const toggled = await tx`
          update public.tenants set reception_mode = 'human_forward', updated_at = now()
          where id = ${own} returning reception_mode
        `;
        assert.equal(toggled[0]?.reception_mode, 'human_forward');

        const handoff = await tx`
          update public.tenants
             set reception_mode = 'human_forward', transfer_target_phone = '+4530123456', updated_at = now()
           where id = ${own} returning transfer_target_phone
        `;
        assert.equal(handoff[0]?.transfer_target_phone, '+4530123456');

        await expectBlocked(
          'status',
          () => tx`update public.tenants set status = 'paused', updated_at = now() where id = ${own}`,
          /Only the agency/,
        );
        await expectBlocked(
          'name',
          () => tx`update public.tenants set name = 'hacked', updated_at = now() where id = ${own}`,
          /Only agency/,
        );
        await expectBlocked(
          'transfer phone while voice_ai',
          () =>
            tx`update public.tenants set reception_mode = 'voice_ai', transfer_target_phone = '+4530999999', updated_at = now() where id = ${own}`,
          /Only agency/,
        );
        await expectBlocked(
          'telephony_mode',
          () => tx`update public.tenants set telephony_mode = 'paid_sip_trunk', updated_at = now() where id = ${own}`,
          /Only the agency/,
        );

        if (foreign[0]) {
          const foreignWrite = await tx`
            update public.tenants set reception_mode = 'human_forward', updated_at = now()
            where id = ${foreign[0].id} returning id
          `;
          assert.equal(foreignWrite.length, 0, 'RLS must hide another tenant from the owner');
        }

        // Agency parity: the same guards still let agency staff through.
        if (agency[0]) {
          await tx`select set_config('app.user_id', ${agency[0].user_id}, true)`;
          const agencyWrite = await tx`
            update public.tenants set status = 'paused', updated_at = now()
            where id = ${own} returning status
          `;
          assert.equal(agencyWrite[0]?.status, 'paused');
        }

        await tx.unsafe('reset session authorization');
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    } finally {
      await sql.end();
    }
  },
);
