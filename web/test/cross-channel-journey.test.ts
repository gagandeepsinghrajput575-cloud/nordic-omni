import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateVisitorMatch,
  extractScopeAndRefusalsFromMessage,
  isAnonymousVisitorContact,
  mergeProjectScope,
  signCustomerLinkToken,
  verifyCustomerLinkToken,
} from '../src/lib/identity/customer-linking';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('Track 1: Verified customer linking, shared-number isolation, and per-project scope', () => {
  it('keeps two people sharing a phone number separate when ownership is not cryptographically verified', () => {
    const decision = evaluateVisitorMatch({
      existingByPhone: {
        id: 'contact-spouse-a',
        phoneNumber: '+4520112233',
        email: 'mette@example.dk',
        fullName: 'Mette Lindholm',
      },
      existingByVisitor: {
        id: 'contact-anon-b',
        phoneNumber: null,
        email: 'mette@example.dk',
        fullName: 'Mette Lindholm',
      },
      verifiedOwnership: false,
    });

    assert.equal(decision.action, 'keep_separate_ambiguous');
    assert.equal(decision.ambiguousPhoneMatch, true);
    assert.equal(decision.linkedExistingPhoneContact, false);
    assert.equal(decision.targetContactId, 'contact-anon-b');
    assert.equal(decision.candidatePhoneContactId, 'contact-spouse-a');
  });

  it('re-parents anonymous website chat onto existing phone contact ONLY when server-verified ownership is true', () => {
    const decision = evaluateVisitorMatch({
      existingByPhone: {
        id: 'contact-phone-1',
        phoneNumber: '+4520112233',
        email: 'mette@example.dk',
        fullName: 'Mette Lindholm',
      },
      existingByVisitor: {
        id: 'contact-anon-1',
        phoneNumber: null,
        email: null,
        fullName: null,
      },
      verifiedOwnership: true,
    });

    assert.equal(decision.action, 'merge_confirmed');
    assert.equal(decision.targetContactId, 'contact-phone-1');
    assert.equal(decision.mergeSourceContactId, 'contact-anon-1');
    assert.equal(decision.linkedExistingPhoneContact, true);
    assert.equal(decision.ambiguousPhoneMatch, false);
  });

  it('never merges two established customers when a browser linked to Customer A opens a valid verified link for Customer B', () => {
    assert.equal(
      isAnonymousVisitorContact({ id: 'anon', phoneNumber: null, email: null, fullName: null }),
      true,
    );
    assert.equal(
      isAnonymousVisitorContact({ id: 'a-phone', phoneNumber: '+4520000001', email: null, fullName: null }),
      false,
    );
    assert.equal(
      isAnonymousVisitorContact({ id: 'a-email', phoneNumber: null, email: 'a@example.dk', fullName: null }),
      false,
    );
    assert.equal(
      isAnonymousVisitorContact({ id: 'a-name', phoneNumber: null, email: null, fullName: 'Anders Jensen' }),
      false,
    );

    const decision = evaluateVisitorMatch({
      existingByPhone: {
        id: 'contact-customer-b',
        phoneNumber: '+4520998877',
        email: 'bodil@example.dk',
        fullName: 'Bodil Nielsen',
      },
      existingByVisitor: {
        id: 'contact-customer-a',
        phoneNumber: '+4520112233',
        email: 'anders@example.dk',
        fullName: 'Anders Jensen',
      },
      verifiedOwnership: true,
    });

    assert.equal(decision.action, 'use_existing');
    assert.equal(decision.targetContactId, 'contact-customer-b');
    assert.equal(decision.mergeSourceContactId, null);
    assert.equal(decision.linkedExistingPhoneContact, true);
    assert.equal(decision.ambiguousPhoneMatch, false);
  });

  it('isolates optional pre-0042 and visit-conflict writes inside PostgreSQL savepoints during verified merge', () => {
    const tr = readRepoFile('web/src/lib/db/trusted-records.ts');
    const mergeStart = tr.indexOf("if (decision.action === 'merge_confirmed')");
    const mergeEnd = tr.indexOf("if (decision.action === 'keep_separate_ambiguous')", mergeStart);
    assert.ok(mergeStart > 0 && mergeEnd > mergeStart);
    const mergeBlock = tr.slice(mergeStart, mergeEnd);

    assert.match(mergeBlock, /tx\s*\.\s*savepoint\([\s\S]*update public\.customer_projects/);
    assert.match(mergeBlock, /tx\s*\.\s*savepoint\([\s\S]*update public\.inspection_requests/);
    assert.match(mergeBlock, /set status = 'superseded'/);
    assert.doesNotMatch(mergeBlock, /update public\.customer_projects[\s\S]{0,160}`\.catch\(/);
    assert.doesNotMatch(mergeBlock, /update public\.inspection_requests[\s\S]{0,160}`\.catch\(/);
  });

  it('signs and verifies tenant-bound customer link tokens and rejects tampered or cross-tenant tokens', () => {
    const tenantA = '11111111-1111-4111-8111-111111111111';
    const tenantB = '22222222-2222-4222-8222-222222222222';
    const contactId = '33333333-3333-4333-8333-333333333333';

    const token = signCustomerLinkToken(tenantA, contactId, 300);
    const verified = verifyCustomerLinkToken(token, tenantA);
    assert.ok(verified);
    assert.equal(verified?.tenantId, tenantA);
    assert.equal(verified?.contactId, contactId);

    assert.equal(verifyCustomerLinkToken(token, tenantB), null);
    const changedDigit = token.endsWith('0') ? '1' : '0';
    assert.equal(verifyCustomerLinkToken(`${token.slice(0, -1)}${changedDigit}`, tenantA), null);
    assert.equal(verifyCustomerLinkToken('not-a-valid-token', tenantA), null);
  });

  it('replaces 8 m² with 12 m² in current project scope and preserves durable refusals', () => {
    const first = extractScopeAndRefusalsFromMessage(
      'Hej, jeg skal have renoveret et badeværelse på 8 m2 i 2100 København Ø. Jeg vil ikke dele mit budget.',
    );
    const state1 = mergeProjectScope(null, first.patch, [], first.refusalsAdded, '2026-12-12T10:00:00Z');
    assert.equal(state1.scope.squareMeters, 8);
    assert.equal(state1.scope.postcode, '2100');
    assert.deepEqual(state1.refusals, ['budget']);

    const second = extractScopeAndRefusalsFromMessage(
      'Beklager, jeg målte igen — det er ikke 8 m2 men 12 m2. Jeg har heller ingen billeder endnu.',
    );
    const state2 = mergeProjectScope(
      state1.scope,
      second.patch,
      state1.refusals,
      second.refusalsAdded,
      '2026-12-12T10:05:00Z',
    );
    assert.equal(state2.scope.squareMeters, 12);
    assert.equal(state2.scope.postcode, '2100');
    assert.deepEqual(state2.refusals, ['budget', 'photos']);
  });

  it('inbound voice worker isolates unverified callers on shared phone numbers with prior history', () => {
    const pyDb = readRepoFile('agent-worker/services/db.py');
    const pyMain = readRepoFile('agent-worker/main.py');
    assert.match(pyDb, /isolate_existing_history: bool = False/);
    assert.match(pyDb, /_unverified_phone_caller/);
    assert.match(pyMain, /isolate_existing_history=True/);
    assert.match(pyMain, /unverified_caller = bool\(contact\.get\("_unverified_phone_caller"\)\)/);
  });
});

describe('Track 2: Chat-to-call visit handoff and per-project uniqueness', () => {
  it('Migration 0042 defines customer_projects and per-project pending visit uniqueness', () => {
    const sql = readRepoFile('db/migrations/0042_customer_projects_and_identity.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.customer_projects/);
    assert.match(sql, /idx_inspection_requests_one_pending_per_project/);
    assert.match(sql, /idx_inspection_requests_one_pending_legacy/);
    assert.match(sql, /idx_contractor_quotes_tenant_idempotency/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  });

  it('voice worker request_inspection upserts per project instead of blind insert', () => {
    const py = readRepoFile('agent-worker/services/db.py');
    assert.match(py, /async def request_inspection\([\s\S]*project_id: Optional\[str\] = None/);
    assert.match(py, /ON CONFLICT \(tenant_id, contact_id, project_id\)\s+WHERE status = 'requested' AND project_id IS NOT NULL\s+DO UPDATE SET/);
    assert.match(py, /ON CONFLICT \(tenant_id, contact_id\)\s+WHERE status = 'requested' AND project_id IS NULL\s+DO UPDATE SET/);
  });
});

describe('Track 3: Honest and complete website widget', () => {
  it('removes fake SMS/Messenger buttons and self-asserted merge button, and exposes private upload + 3 estimate exits', () => {
    const widget = readRepoFile('web/src/app/embed/[slug]/EmbedChatClient.tsx');
    assert.doesNotMatch(widget, /preferredChannel.*'sms'/);
    assert.doesNotMatch(widget, /preferredChannel.*'messenger'/);
    assert.doesNotMatch(widget, /confirmLink/);
    assert.match(widget, /\/media\/upload\?token=/);
    assert.match(widget, /ambiguousPhoneMatch/);
    assert.match(widget, /bede om en besigtigelse|request a site visit/);
    assert.match(widget, /tilpasse omfanget|adjust the scope/);
    assert.match(widget, /tale med en person|speak to someone/);
  });

  it('widget API route rejects self-asserted confirmLink, verifies signed verifyToken, and mints uploadToken', () => {
    const route = readRepoFile('web/src/app/api/widget/[slug]/route.ts');
    assert.doesNotMatch(route, /confirmLink/);
    assert.match(route, /verifyCustomerLinkToken\(parsed\.data\.verifyToken, tenantId\)/);
    assert.match(route, /signMediaUploadToken\(context\.tenant\.id, contactId\)/);
    assert.match(route, /ambiguousPhoneMatch: resolved\.ambiguousPhoneMatch/);
    assert.match(route, /handleReceptionistTextTurn\(/);
    assert.match(readRepoFile('web/src/lib/ai/receptionist-text-turn.ts'), /projectId: activeProjectId/);
  });

  it('owner-verified reconnect handoff is wired end-to-end from authenticated API and portal UI to embed widget and DB resolver', () => {
    const verifyRoute = readRepoFile(
      'web/src/app/api/tenants/[tenantId]/contacts/[contactId]/verify-link/route.ts',
    );
    assert.match(verifyRoute, /apiMutationSession\(\)/);
    assert.match(verifyRoute, /authorizeAuthenticatedMutation\(session, tenantId\)/);
    assert.match(verifyRoute, /getContactTenantIdRecord\(contactId\)/);
    assert.match(verifyRoute, /signCustomerLinkToken\(tenantId, contactId, ttlSeconds\)/);
    assert.match(verifyRoute, /\/embed\/\$\{encodeURIComponent\(slug\)\}\?verify=/);

    const leadPage = readRepoFile('web/src/app/(client)/portal/leads/[id]/page.tsx');
    assert.match(leadPage, /!session\.isLocalViewerFallback/);
    assert.match(leadPage, /CopyVerifiedReconnectLinkButton/);

    const embedPage = readRepoFile('web/src/app/embed/[slug]/page.tsx');
    assert.match(embedPage, /verifyCustomerLinkToken\(rawVerify, tenantId\)/);
    assert.match(embedPage, /initialVerifyToken=\{verifiedPayload \? rawVerify : null\}/);
    assert.match(embedPage, /verifiedLinkInvalid=\{Boolean\(rawVerify && !verifiedPayload\)\}/);

    const widget = readRepoFile('web/src/app/embed/[slug]/EmbedChatClient.tsx');
    assert.match(widget, /verifyToken: activeVerifyToken \?\? undefined/);
    assert.match(widget, /url\.searchParams\.delete\('verify'\)/);
    assert.match(widget, /window\.history\.replaceState/);

    const tr = readRepoFile('web/src/lib/db/trusted-records.ts');
    assert.match(
      tr,
      /if \(!existingByPhone && input\.verifiedContactId && UUID_RE\.test\(input\.verifiedContactId\)\)/,
    );
  });
});

describe('Track 4: Web quote flow hardening (draft edit, idempotency, concurrency lock)', () => {
  it('trusted-records serializes quote creation with advisory lock, supports idempotencyKey, and restricts draft edits to status = draft', () => {
    const tr = readRepoFile('web/src/lib/db/trusted-records.ts');
    assert.match(tr, /pg_advisory_xact_lock\(hashtext\(/);
    assert.match(tr, /idempotency_key = \$\{cleanIdemKey\}/);
    assert.match(tr, /export async function updateContractorQuoteDraftRecord/);
    assert.match(tr, /if \(existing\.status !== 'draft'\)/);
  });

  it('offers API route exposes action=update behind apiMutationSession and returns 200 on idempotent replay', () => {
    const route = readRepoFile('web/src/app/api/quotes/offers/route.ts');
    assert.match(route, /action: z\.literal\('update'\)/);
    assert.match(route, /idempotencyKey:/);
    assert.match(route, /status: idempotentReplay \? 200 : 201/);
    assert.match(route, /updateContractorQuoteDraftRecord/);
  });
});
