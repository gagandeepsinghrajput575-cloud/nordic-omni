import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

process.env.SESSION_SECRET ??= 'release-e2e-harness-secret-key-at-least-32-chars!!';

import {
  buildAuthoritativeProjectMemoryNote,
  extractScopeAndRefusalsFromMessage,
  mergeProjectScope,
  resolveEffectiveSquareMeters,
  signCustomerLinkToken,
  verifyCustomerLinkToken,
} from '../src/lib/identity/customer-linking';

// ---------------------------------------------------------------------------
// Track 1 & Track 2 Pure + Contract Tests (Always run, zero DB required)
// ---------------------------------------------------------------------------

test('Track 1 pure: homeowner 8 m² -> 12 m² correction deterministically overrides stale AI echo', () => {
  const turn1 = extractScopeAndRefusalsFromMessage('Vi skal have renoveret badeværelse på 8 m² i 2100 København.');
  const state1 = mergeProjectScope({}, turn1.patch, [], turn1.refusalsAdded);
  assert.equal(state1.scope.squareMeters, 8);
  assert.equal(state1.scope.postcode, '2100');

  const turn2 = extractScopeAndRefusalsFromMessage('Undskyld, det er faktisk 12 m² og jeg vil ikke oplyse budget endnu.');
  const state2 = mergeProjectScope(state1.scope, turn2.patch, state1.refusals, turn2.refusalsAdded);
  assert.equal(state2.scope.squareMeters, 12);
  assert.deepEqual(state2.refusals, ['budget']);

  // Even if LLM echoes stale 8 m², effective area resolves deterministically to 12 m².
  const effectiveArea = resolveEffectiveSquareMeters({
    extractedSquareMeters: turn2.patch.squareMeters,
    activeProjectSquareMeters: state2.scope.squareMeters,
    aiSquareMeters: 8,
    mediaSquareMeters: 8,
  });
  assert.equal(effectiveArea, 12);

  // Subsequent turn without new number still uses activeProject 12 m² over stale LLM 8 m².
  const nextTurnArea = resolveEffectiveSquareMeters({
    extractedSquareMeters: undefined,
    activeProjectSquareMeters: state2.scope.squareMeters,
    aiSquareMeters: 8,
    mediaSquareMeters: 8,
  });
  assert.equal(nextTurnArea, 12);

  const memoryNote = buildAuthoritativeProjectMemoryNote({
    title: 'Badeværelse',
    project_type: 'badeværelse',
    current_scope_json: state2.scope,
    refusals_json: state2.refusals,
  });
  assert.match(memoryNote, /12 m²/);
  assert.match(memoryNote, /budget/);

  // Regression checks: m² followed by space, punctuation, decimal comma, end-of-string, and non-matching m20/m2x
  assert.equal(extractScopeAndRefusalsFromMessage('Badeværelse på 8 m² i 2100').patch.squareMeters, 8);
  assert.equal(extractScopeAndRefusalsFromMessage('Det er 12 m².').patch.squareMeters, 12);
  assert.equal(extractScopeAndRefusalsFromMessage('12 m²').patch.squareMeters, 12);
  assert.equal(extractScopeAndRefusalsFromMessage('12,5 m² fliser').patch.squareMeters, 12.5);
  assert.equal(extractScopeAndRefusalsFromMessage('Model 8 m20 eller 8 m2x').patch.squareMeters, undefined);
});

test('Track 1 pure: owner-verified link token is strictly tenant-bound across two contractors', () => {
  const contractorA = crypto.randomUUID();
  const contractorB = crypto.randomUUID();
  const contactA = crypto.randomUUID();

  const token = signCustomerLinkToken(contractorA, contactA, 3600);
  assert.equal(verifyCustomerLinkToken(token, contractorA)?.contactId, contactA);
  assert.equal(verifyCustomerLinkToken(token, contractorB), null, 'Contractor A token must fail under Contractor B');
});

test('Track 2 static contract: project-scoped supersede, cross-contact idempotency 409 guard, and pre-0042 savepoint fallbacks', () => {
  const filePath = path.resolve(process.cwd(), 'src/lib/db/trusted-records.ts');
  const src = fs.readFileSync(filePath, 'utf8');
  assert.match(
    src,
    /q\.project_id is not distinct from t\.project_id/,
    'publishContractorQuoteRecord must scope supersede by project_id so Job B does not supersede Job A',
  );
  assert.match(
    src,
    /pg_advisory_xact_lock\(hashtext\(\$\{`\$\{input\.tenantId\}:idem:\$\{cleanIdemKey\}`\}\)\)/,
    'createContractorQuoteRecord must serialize concurrent tenant idempotency retries',
  );
  assert.match(
    src,
    /String\(existing\.contact_id\) !== input\.contactId/,
    'createContractorQuoteRecord must reject cross-contact idempotency key reuse with 409 instead of returning another contact quote',
  );
  assert.match(
    src,
    /on conflict \(tenant_id, contact_id\) where status = 'requested'/,
    'requestChatInspection must fall back cleanly to the 0041 partial unique index on pre-0042 schemas',
  );
});

// ---------------------------------------------------------------------------
// Track 1 & Track 2 Live Disposable-DB (0042) Integration & Stress Harness
// Runs when DATABASE_URL is configured against a disposable DB with 0042.
// ---------------------------------------------------------------------------

const HAS_DB = Boolean(process.env.DATABASE_URL?.trim());

test(
  'Track 1 + Track 2 disposable DB (0042): baseline two-contractor journey, shared-browser reconnect, concurrent quotes, two jobs per customer, and repeatable synthetic batch',
  { skip: !HAS_DB ? 'Set DATABASE_URL to a disposable PostgreSQL DB with migration 0042 to run live DB release stress tests' : false },
  async () => {
    const { adminSql } = await import('../src/lib/db/client');
    const {
      createContractorQuoteRecord,
      getPublicFormalOfferByTokenRecord,
      publishContractorQuoteRecord,
      requestChatInspection,
      resolvePublicVisitorContactRecord,
      updateContractorQuoteDraftRecord,
      upsertCustomerProjectRecord,
    } = await import('../src/lib/db/trusted-records');

    // Verify migration 0042 is present before running 0042 stress checks.
    const [colCheck] = await adminSql`
      select count(*)::int as cnt
        from information_schema.columns
       where table_schema = 'public'
         and table_name = 'contractor_quotes'
         and column_name in ('project_id', 'idempotency_key')
    `;
    assert.equal(
      Number(colCheck?.cnt ?? 0),
      2,
      'Disposable DB must have migration 0042 applied (contractor_quotes.project_id & idempotency_key)',
    );

    const runId = crypto.randomBytes(4).toString('hex');
    const tenantAId = crypto.randomUUID();
    const tenantBId = crypto.randomUUID();
    const ownerUserId = crypto.randomUUID();

    try {
      // Seed two fake contractors + one active owner user
      await adminSql`
        insert into public.tenants (id, name, slug, owner_name, owner_email, owner_phone, default_language, status)
        values
          (${tenantAId}::uuid, ${`Release Contractor A ${runId}`}, ${`rel-a-${runId}`}, 'Mester A', ${`a-${runId}@example.test`}, '+4520111111', 'da-DK', 'active'),
          (${tenantBId}::uuid, ${`Release Contractor B ${runId}`}, ${`rel-b-${runId}`}, 'Mester B', ${`b-${runId}@example.test`}, '+4520222222', 'da-DK', 'active')
      `;
      await adminSql`
        insert into public.users (id, email, password_hash, full_name, is_active)
        values (${ownerUserId}::uuid, ${`owner-${runId}@example.test`}, 'not-a-login-hash', 'Release Owner', true)
      `;

      // --- TRACK 1 BASELINE: Contractor A anonymous chat -> verified reconnect -> 8 m² -> 12 m² -> visit -> owner-approved quote ---
      const visitorKey = `rel-browser-${runId}`;
      const anonA = await resolvePublicVisitorContactRecord({
        tenantId: tenantAId,
        visitorKey,
        language: 'da',
      });
      const projA1 = await upsertCustomerProjectRecord({
        tenantId: tenantAId,
        contactId: anonA.contactId,
        title: 'Badeværelse',
        projectType: 'badeværelse',
        scopePatch: { squareMeters: 8, postcode: '2100' },
      });
      assert.ok(projA1?.id, 'Project A1 should be created');

      // Existing phone customer for Contractor A (established lead)
      const [phoneContactA] = await adminSql`
        insert into public.contacts (tenant_id, full_name, phone_number, preferred_language, pipeline_stage, shared_memory_summary)
        values (${tenantAId}::uuid, 'Mette Holm', '+4520990001', 'da', 'contacted', 'Ringede tidligere om renovering')
        returning id
      `;
      const phoneContactAId = String(phoneContactA.id);

      // Unverified phone entry must stay separate (fail-closed)
      const unverifiedAttempt = await resolvePublicVisitorContactRecord({
        tenantId: tenantAId,
        visitorKey,
        phoneNumber: '+4520990001',
      });
      assert.equal(unverifiedAttempt.ambiguousPhoneMatch, true);
      assert.equal(unverifiedAttempt.contactId, anonA.contactId);

      // Owner issues verified link -> reconnect merges truly anonymous stub onto phoneContactA
      const tokenA = signCustomerLinkToken(tenantAId, phoneContactAId, 3600);
      const verifiedPayload = verifyCustomerLinkToken(tokenA, tenantAId);
      assert.equal(verifiedPayload?.contactId, phoneContactAId);

      const reconnectedA = await resolvePublicVisitorContactRecord({
        tenantId: tenantAId,
        visitorKey,
        verifiedContactId: verifiedPayload!.contactId,
      });
      assert.equal(reconnectedA.contactId, phoneContactAId);
      assert.equal(reconnectedA.mergedAnonymousLead, true);

      // Homeowner corrects 8 m² -> 12 m² on the same project
      const updatedProjA1 = await upsertCustomerProjectRecord({
        tenantId: tenantAId,
        contactId: phoneContactAId,
        projectId: projA1!.id,
        scopePatch: { squareMeters: 12 },
        refusalsAdded: ['budget'],
      });
      assert.equal(updatedProjA1?.current_scope_json.squareMeters, 12);
      assert.deepEqual(updatedProjA1?.refusals_json, ['budget']);

      // Double-click / retried visit requests on Job A1 must keep 1 pending row
      const [visit1, visit2] = await Promise.all([
        requestChatInspection({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA1!.id,
          requestedTimeText: 'Tirsdag kl. 10',
          address: 'Østerbrogade 12, 2100 København Ø',
          notes: 'Første forsøg',
        }),
        requestChatInspection({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA1!.id,
          requestedTimeText: 'Tirsdag kl. 10',
          address: 'Østerbrogade 12, 2100 København Ø',
          notes: 'Dobbeltklik',
        }),
      ]);
      assert.equal(visit1, visit2, 'Concurrent visit requests for same project must deduplicate to 1 row');

      // --- TRACK 2 STRESS: Concurrent quote creates, same idempotencyKey retry, distinct creates, draft edit, two jobs per customer ---
      const retryKey = `retry-offer-a1-${runId}`;
      const [idem1, idem2, idem3] = await Promise.all([
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA1!.id,
          quoteKind: 'formal_offer',
          title: 'Badeværelse 12 m²',
          scopeSummary: 'Første udkast 12 m²',
          baseExVatDkk: 96000,
          reviewedByUserId: ownerUserId,
          idempotencyKey: retryKey,
        }),
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA1!.id,
          quoteKind: 'formal_offer',
          title: 'Badeværelse 12 m²',
          scopeSummary: 'Første udkast 12 m²',
          baseExVatDkk: 96000,
          reviewedByUserId: ownerUserId,
          idempotencyKey: retryKey,
        }),
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA1!.id,
          quoteKind: 'formal_offer',
          title: 'Badeværelse 12 m²',
          scopeSummary: 'Første udkast 12 m²',
          baseExVatDkk: 96000,
          reviewedByUserId: ownerUserId,
          idempotencyKey: retryKey,
        }),
      ]);
      assert.equal(idem1.id, idem2.id);
      assert.equal(idem2.id, idem3.id);

      // Same retry key reused simultaneously on TWO DIFFERENT contacts under the same tenant
      // must fail closed with HTTP 409 for the second contact rather than leaking Contact A's quote.
      const [otherContactA] = await adminSql`
        insert into public.contacts (tenant_id, full_name, phone_number, preferred_language, pipeline_stage)
        values (${tenantAId}::uuid, 'Søren Lind', '+4520990002', 'da', 'contacted')
        returning id
      `;
      const otherContactAId = String(otherContactA.id);
      const sharedKeyAcrossContacts = `shared-cross-contact-${runId}`;
      const crossResults = await Promise.allSettled([
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA1!.id,
          quoteKind: 'formal_offer',
          title: 'Contact A Offer',
          scopeSummary: 'Only for Contact A',
          baseExVatDkk: 40000,
          reviewedByUserId: ownerUserId,
          idempotencyKey: sharedKeyAcrossContacts,
        }),
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: otherContactAId,
          quoteKind: 'formal_offer',
          title: 'Contact B Offer',
          scopeSummary: 'Only for Contact B',
          baseExVatDkk: 55000,
          reviewedByUserId: ownerUserId,
          idempotencyKey: sharedKeyAcrossContacts,
        }),
      ]);
      const fulfilledCross = crossResults.filter((r) => r.status === 'fulfilled');
      const rejectedCross = crossResults.filter((r) => r.status === 'rejected');
      assert.equal(fulfilledCross.length, 1, 'Exactly one contact may claim a tenant idempotency key');
      assert.equal(rejectedCross.length, 1, 'Second contact reusing the same idempotency key must be rejected');
      const errObj = (rejectedCross[0] as PromiseRejectedResult).reason as { statusCode?: number; message?: string };
      assert.equal(errObj?.statusCode, 409, 'Cross-contact idempotency collision must return HTTP 409');

      // Owner edits draft before publishing; customer must see edited scope & total
      const editedDraftA1 = await updateContractorQuoteDraftRecord({
        tenantId: tenantAId,
        quoteId: idem1.id,
        reviewedByUserId: ownerUserId,
        scopeSummary: 'Godkendt omfang: 12 m² badeværelse inkl. vådrumssikring',
        baseExVatDkk: 100000,
      });
      assert.equal(editedDraftA1.total_inc_vat_dkk, 125000);

      assert.equal(editedDraftA1.reviewed_at, null);
      await assert.rejects(publishContractorQuoteRecord({
        tenantId: tenantAId, quoteId: idem1.id, reviewedByUserId: ownerUserId,
      }), /requires review/i);
      const reviewedA1 = await updateContractorQuoteDraftRecord({
        tenantId: tenantAId, quoteId: idem1.id, reviewedByUserId: ownerUserId,
        reviewOnly: true, expectedUpdatedAt: new Date(editedDraftA1.updated_at).toISOString(),
      });
      assert.ok(reviewedA1.reviewed_at);
      assert.equal(reviewedA1.total_inc_vat_dkk, 125000);
      const publishedA1 = await publishContractorQuoteRecord({
        expectedUpdatedAt: new Date(reviewedA1.updated_at).toISOString(),
        tenantId: tenantAId,
        quoteId: idem1.id,
        reviewedByUserId: ownerUserId,
      });
      assert.equal(publishedA1.status, 'published');

      // Second job (Job A2) for the SAME customer with its own visit and its own formal offer
      const [projA2Row] = await adminSql`
        insert into public.customer_projects (tenant_id, contact_id, title, project_type, current_scope_json)
        values (${tenantAId}::uuid, ${phoneContactAId}::uuid, 'Køkken', 'køkken', '{"squareMeters": 18}'::jsonb)
        returning id
      `;
      const projA2Id = String(projA2Row.id);

      const visitA2 = await requestChatInspection({
        tenantId: tenantAId,
        contactId: phoneContactAId,
        projectId: projA2Id,
        requestedTimeText: 'Onsdag kl. 14',
        address: 'Østerbrogade 12, 2100 København Ø',
        notes: 'Køkkenbesigtigelse',
      });
      assert.notEqual(visitA2, visit1, 'Job A2 must keep its own pending visit separate from Job A1');

      // Two simultaneous distinct quote creates (no shared retry key) must produce distinct version numbers
      const [qA2v1, qA2v2] = await Promise.all([
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA2Id,
          quoteKind: 'formal_offer',
          title: 'Køkken v1',
          scopeSummary: 'Køkken 18 m² basis',
          baseExVatDkk: 60000,
          reviewedByUserId: ownerUserId,
        }),
        createContractorQuoteRecord({
          tenantId: tenantAId,
          contactId: phoneContactAId,
          projectId: projA2Id,
          quoteKind: 'formal_offer',
          title: 'Køkken v2',
          scopeSummary: 'Køkken 18 m² inkl. bordplade',
          baseExVatDkk: 72000,
          reviewedByUserId: ownerUserId,
        }),
      ]);
      assert.notEqual(qA2v1.id, qA2v2.id);
      assert.notEqual(qA2v1.version_number, qA2v2.version_number);

      // Publish Job A2 formal offer -> MUST NOT supersede Job A1's active published formal offer!
      const publishedA2 = await publishContractorQuoteRecord({
        tenantId: tenantAId,
        quoteId: qA2v2.id,
        reviewedByUserId: ownerUserId,
      });
      assert.equal(publishedA2.status, 'published');

      const publicViewA1 = await getPublicFormalOfferByTokenRecord({
        tenantId: tenantAId,
        contactId: phoneContactAId,
        quoteId: publishedA1.id,
      });
      assert.equal(publicViewA1?.status, 'published', 'Publishing Job A2 must NOT supersede Job A1 published offer');
      assert.equal(publicViewA1?.scope_summary, 'Godkendt omfang: 12 m² badeværelse inkl. vådrumssikring');
      assert.equal(publicViewA1?.total_inc_vat_dkk, 125000);

      // --- TRACK 1 CONTRACTOR B ISOLATION: same visitor key & phone stay strictly isolated ---
      const contactB = await resolvePublicVisitorContactRecord({
        tenantId: tenantBId,
        visitorKey,
        phoneNumber: '+4520990001',
        language: 'da',
      });
      assert.notEqual(contactB.contactId, phoneContactAId);
      const crossTenantOffer = await getPublicFormalOfferByTokenRecord({
        tenantId: tenantBId,
        contactId: contactB.contactId,
        quoteId: publishedA1.id,
      });
      assert.equal(crossTenantOffer, null, 'Contractor B must never read Contractor A offers');

      // --- REPEATABLE SYNTHETIC BATCH (5 cases): verify zero duplicate drafts or cross-job leaks ---
      for (let i = 1; i <= 5; i += 1) {
        const batchKey = `batch-${runId}-${i}`;
        const [b1, b2] = await Promise.all([
          createContractorQuoteRecord({
            tenantId: tenantBId,
            contactId: contactB.contactId,
            quoteKind: 'formal_offer',
            title: `Batch Job ${i}`,
            scopeSummary: `Batch omfang ${i}`,
            baseExVatDkk: 10000 * i,
            reviewedByUserId: ownerUserId,
            idempotencyKey: batchKey,
          }),
          createContractorQuoteRecord({
            tenantId: tenantBId,
            contactId: contactB.contactId,
            quoteKind: 'formal_offer',
            title: `Batch Job ${i}`,
            scopeSummary: `Batch omfang ${i}`,
            baseExVatDkk: 10000 * i,
            reviewedByUserId: ownerUserId,
            idempotencyKey: batchKey,
          }),
        ]);
        assert.equal(b1.id, b2.id, `Batch case ${i} retry must return single draft`);
      }
    } finally {
      await adminSql`delete from public.tenants where id in (${tenantAId}::uuid, ${tenantBId}::uuid)`.catch(() => undefined);
      await adminSql`delete from public.users where id = ${ownerUserId}::uuid`.catch(() => undefined);
    }
  },
);
