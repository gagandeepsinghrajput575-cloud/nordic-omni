import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CallStatusSchema,
  ChannelSchema,
  InspectionStatusSchema,
} from '../src/contracts/schemas';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const migrationDirectory = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
const migrations = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => ({ name, sql: readFileSync(join(migrationDirectory, name), 'utf8') }));
const allSql = migrations.map((migration) => migration.sql).join('\n');

test('owner-pool imports are limited to explicit infrastructure/trusted-write boundaries', () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url));
  const files: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && readFileSync(path, 'utf8').includes('adminSql')) {
        files.push(path.slice(root.length));
      }
    }
  };
  walk(root);
  // The Universal Inbound Gateway is a pre-identity boundary by construction: an
  // external caller presents a credential, not a session, so the key lookup and
  // the tenant-existence check must run on the owner connection. Both files are
  // listed deliberately and are covered by their own assertions below.
  //
  // The prospect message-test route and its tester-lead store are also
  // pre-identity: the only caller is a demo prospect holding a signed prospect
  // session token, every query is filtered by that verified session_id, and the
  // demo tables hold synthetic practice data rather than tenant customer records.
  //
  // Added 2026-12-13 and reviewed:
  // - app/api/privacy/retention/messages-purge.ts: the 90-day retention redaction
  //   is a system job with no session; it skips contacts under legal hold.
  // - lib/calendar/feed.ts: the webcal ICS feed reads only AFTER the signed,
  //   tenant-scoped feed token is verified, and is hard-scoped to that tenant
  //   (the calendar client has no cookie; same pattern as the booking invite).
  // Added 2026-12-17 (passwordless sign-in):
  // - lib/auth/passkey.ts: resolves a credential and its user BEFORE any session
  //   exists (the verification needs the stored public key), keyed by the
  //   WebAuthn credential id, then opens a normal session.
  // - lib/auth/google-oauth.ts: looks up the account by the already-verified
  //   Google email before any session exists. It never creates users.
  // Added 2026-12-18 (estimate idempotency):
  // - lib/db/chat.ts: server-only chat turn helpers. Public contacts have no
  //   INSERT/UPDATE policy on project_estimates or quote_calculations, so the
  //   dedupe lookup, ask tag and calculation snapshot run on the owner
  //   connection, always scoped by tenant_id + contact_id supplied by the turn.
  // Added 2026-12-18 (review invitations):
  // - lib/db/review-invitations.ts: server-owned queue for owner-approved review
  //   invites. Every statement is tenant-scoped with explicit UUID validation,
  //   the send is claimed atomically, and only a provider receipt marks it sent.
  // Added 2026-12-19 (public showcase portfolio):
  // - lib/showcase/showcase-portfolio.ts: read-only portfolio for a demo
  //   workspace reached through a trusted slug. Every query is scoped to the
  //   workspace id resolved from that slug; nothing is written.
  // Added 2026-12-19 (demo workspace reset):
  // - lib/db/demo-workspace-reset.ts: the single owner-pool boundary for demo
  //   seeding. It re-checks workspace_type='demo' under a row lock and agency
  //   membership before running one caller-provided transaction; callers keep
  //   their own logic and error mapping.
  assert.deepEqual(files.sort(), [
    'app/api/auth/login/route.ts',
    'app/api/health/route.ts',
    'app/api/livekit/abandon/route.ts',
    'app/api/livekit/token/route.ts',
    'app/api/privacy/retention/messages-purge.ts',
    'app/api/showcases/receptionist-message/route.ts',
    'app/api/v1/agency/webhook/route.ts',
    'lib/auth/google-oauth.ts',
    'lib/auth/passkey.ts',
    'lib/auth/session.ts',
    'lib/calendar/feed.ts',
    'lib/db/chat.ts',
    'lib/db/client.ts',
    'lib/db/demo-workspace-reset.ts',
    'lib/db/review-invitations.ts',
    'lib/db/trusted-records.ts',
    'lib/showcase/showcase-portfolio.ts',
    'lib/showcase/tester-leads.ts',
    'lib/webhooks/dispatcher.ts',
    'lib/webhooks/inbound-dispatch.ts',
  ]);

  // The new boundary is held to the same standard: the owner connection may not
  // be used for ordinary reads inside the dispatcher.
  const inboundDispatch = source('../src/lib/webhooks/inbound-dispatch.ts');
  assert.equal((inboundDispatch.match(/adminSql`/g) ?? []).length, 1);
  const identityStart = inboundDispatch.indexOf('export async function resolveActingUser');
  const adminIndex = inboundDispatch.indexOf('adminSql`');
  assert.ok(
    adminIndex > identityStart,
    'the single owner-connection statement must sit inside resolveActingUser',
  );

  // The route uses it only for credential and receipt lookups, never for data.
  const inboundRoute = source('../src/app/api/v1/agency/webhook/route.ts');
  const routeAdminCalls = inboundRoute.match(/adminSql`[^`]*`/g) ?? [];
  assert.ok(routeAdminCalls.length > 0, 'the route resolves credentials on the owner connection');
  for (const call of routeAdminCalls) {
    assert.match(
      call,
      /webhook_api_keys|webhook_inbound_receipts/,
      `the gateway may only touch credential tables on the owner connection, saw: ${call.slice(0, 60)}`,
    );
  }
  assert.doesNotMatch(source('../src/lib/db/queries.ts'), /adminSql/);
  assert.doesNotMatch(source('../src/lib/ai/escalation.ts'), /adminSql/);
  // Chat's ordinary reads/writes stay on the public-contact connection. The
  // estimate-idempotency helpers are the one reviewed exception: public
  // contacts have no INSERT/UPDATE policy on project_estimates or
  // quote_calculations, and every statement there is scoped by the
  // tenant_id + contact_id resolved by the turn.
  const chatSource = source('../src/lib/db/chat.ts');
  const idempotencySection = chatSource.indexOf('// Estimate idempotency');
  assert.ok(idempotencySection > 0, 'estimate idempotency section must exist');
  const beforeIdempotency = chatSource.slice(
    chatSource.indexOf('export interface ChatContactContext'),
    idempotencySection,
  );
  assert.doesNotMatch(beforeIdempotency, /adminSql/);
  // Seven transactions: estimate, inspection, quote creation, publish, acceptance,
  // the verified-visitor merge, and (reviewed 2026-12-13) the serialized
  // customer-project upsert. Pinned so a new owner-pool transaction must be
  // reviewed rather than appearing silently.
  const trustedWrites = source('../src/lib/db/trusted-records.ts');
  const acceptance = trustedWrites.split('export async function acceptContractorQuoteRecord')[1].split('export async function')[0];
  assert.match(acceptance, /update public\.contractor_quotes[\s\S]*tenant_id = \$\{input.tenantId\}[\s\S]*contact_id = \$\{input.contactId\}/);
  assert.equal((trustedWrites.match(/adminSql\.begin/g) ?? []).length, 7);

  const chat = source('../src/lib/db/chat.ts');
  for (const functionName of [
    'loadChatContext', 'loadChatMessages', 'appendChatMessage',
    'mergeContactMemory', 'updateChatContactState',
  ]) {
    const body = chat.split(`export async function ${functionName}`)[1].split('export async function')[0];
    assert.match(body, /withPublicContact/, functionName);
    assert.doesNotMatch(body, /adminSql/, functionName);
  }
});

test('every tenant-scoped table enables RLS and tenant reassignment is blocked', () => {
  const tenantTables = [
    'tenant_members', 'tenants', 'tenant_agent_config', 'agent_config_history',
    'contacts', 'messages', 'call_logs', 'ui_command_events', 'knowledge_items',
    'project_estimates', 'inspection_requests', 'knowledge_sources',
    'knowledge_bundles', 'conversation_escalations',
  ];
  for (const table of tenantTables) {
    assert.match(allSql, new RegExp(`ALTER TABLE\\s+${table}\\s+ENABLE ROW LEVEL SECURITY`), table);
    if (table !== 'tenants') {
      assert.match(allSql, new RegExp(`'${table}'`), `${table} immutable-tenant trigger`);
    }
  }
  assert.match(allSql, /CREATE OR REPLACE FUNCTION prevent_tenant_reassignment/);
  assert.match(allSql, /IF OLD\.tenant_id IS DISTINCT FROM NEW\.tenant_id THEN/);
});

test('public capabilities are contact-derived and estimate/inspection inserts stay trusted-only', () => {
  const latest = migrations.find((migration) => migration.name.startsWith('0013_'))?.sql ?? '';
  for (const policy of [
    'contacts_public_read', 'contacts_public_update', 'tenants_public_read',
    'agent_config_public_read', 'knowledge_public_read', 'messages_public_read',
    'messages_public_write', 'escalations_public_read', 'escalations_public_write',
    'escalations_public_notification_update',
  ]) {
    assert.match(latest, new RegExp(`CREATE POLICY ${policy}`), policy);
  }
  assert.match(latest, /SELECT tenant_id FROM public\.contacts WHERE id = app_public_contact_id\(\)/);
  assert.match(latest, /square_meters <= 100000/);
  for (const table of ['project_estimates', 'inspection_requests']) {
    assert.doesNotMatch(
      allSql,
      new RegExp(`CREATE POLICY \\w+ ON ${table} FOR INSERT`, 'i'),
      `${table} must not acquire a client INSERT policy`,
    );
  }
});

test('SQL enums and Zod enums agree, including web_chat added outside a transaction', () => {
  assert.deepEqual(CallStatusSchema.options, [
    'ringing', 'in_progress', 'dire_hold_for_owner', 'owner_consulting_ai',
    'merged_live_with_owner', 'ai_relaying_owner_instruction', 'completed', 'missed',
  ]);
  assert.deepEqual(ChannelSchema.options, [
    'lead_form', 'whatsapp', 'instagram', 'voice_inbound',
    'voice_instant_webrtc', 'owner_whisper', 'web_chat',
  ]);
  assert.deepEqual(InspectionStatusSchema.options, [
    'requested', 'confirmed', 'completed', 'cancelled',
  ]);
  const chatMigration = migrations.find((migration) => migration.name.startsWith('0010_'))?.sql ?? '';
  assert.match(chatMigration, /ALTER TYPE channel_type ADD VALUE IF NOT EXISTS 'web_chat'/);
  assert.doesNotMatch(chatMigration, /^BEGIN;/m);
  assert.match(allSql, /idx_messages_tenant_contact_created/);
  assert.match(allSql, /idx_project_estimates_tenant_contact_created/);
  assert.match(allSql, /idx_inspection_requests_tenant_contact_created/);
});

test('recording_path guard and chat/portal Batch-2 contracts hold', () => {
  const recordingGuard = migrations.find((migration) => migration.name.startsWith('0014_'))?.sql ?? '';
  assert.match(recordingGuard, /CREATE OR REPLACE FUNCTION guard_call_recording_path/);
  assert.match(recordingGuard, /BEFORE UPDATE ON call_logs/);
  assert.match(recordingGuard, /current_user = 'omni_app'/);
  assert.match(recordingGuard, /NEW\.recording_path IS DISTINCT FROM OLD\.recording_path/);

  const chat = source('../src/lib/db/chat.ts');
  const stageBody = chat.split('export async function updateChatContactState')[1];
  assert.match(stageBody, /'booked'/);
  assert.match(stageBody, /'closed_won'/);
  assert.match(stageBody, /'closed_lost'/);

  const leadsActions = source('../src/app/(client)/portal/leads/actions.ts');
  assert.match(leadsActions, /'voice_instant_webrtc' : 'web_chat'/);
  assert.match(leadsActions, /getAll\('aiAutoReplyEnabled'\)/);

  const settingsActions = source('../src/app/(client)/portal/settings/actions.ts');
  assert.match(settingsActions, /estimate_model_/);
  assert.match(settingsActions, /estimate_min_dkk_/);
  assert.match(settingsActions, /estimate_max_dkk_/);

  const isolation = migrations.find((migration) => migration.name.startsWith('0015_'))?.sql ?? '';
  assert.match(isolation, /REVOKE ALL ON users FROM omni_app/);
  assert.doesNotMatch(isolation, /GRANT SELECT \([^)]*password_hash/i);
  assert.match(isolation, /REVOKE ALL ON sessions FROM omni_app/);
  assert.match(isolation, /guard_tenant_agency_columns/);
  assert.match(isolation, /BEFORE UPDATE ON tenants/);
});
