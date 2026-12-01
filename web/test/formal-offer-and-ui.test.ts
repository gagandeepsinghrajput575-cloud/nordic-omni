import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { adminSql } from '../src/lib/db/client';
import {
  acceptContractorQuoteRecord,
  completeContractorQuoteWorkRecord,
  createContractorQuoteRecord,
  createOrGetOverrunAlertRecord,
  getPublicFormalOfferByTokenRecord,
  OfferTransitionError,
  publishContractorQuoteRecord,
  recordCustomerWithdrawalRecord,
  runPrivacyRetentionPurgeRecord,
} from '../src/lib/db/trusted-records';
import {
  buildFormalOfferConfirmationArtifact,
  FORMAL_OFFER_ACCEPT_CTA_LABEL,
  getTradeComplaintBodies,
} from '../src/lib/quotes/quote-compliance';
import { signFormalOfferToken, verifyFormalOfferToken } from '../src/lib/quotes/offer-tokens';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('Formal Offer HMAC tokens bind tenant, contact, quote, and version and reject tampering', () => {
  const token = signFormalOfferToken({
    tenantId: '11111111-1111-4111-8111-111111111111',
    contactId: '22222222-2222-4222-8222-222222222222',
    quoteId: '33333333-3333-4333-8333-333333333333',
    versionNumber: 2,
  });

  const verified = verifyFormalOfferToken(token);
  assert.ok(verified);
  assert.equal(verified.versionNumber, 2);
  assert.equal(verified.quoteId, '33333333-3333-4333-8333-333333333333');

  const tampered = `${token.slice(0, -4)}dead`;
  assert.equal(verifyFormalOfferToken(tampered), null);

  const expired = signFormalOfferToken(
    {
      tenantId: '11111111-1111-4111-8111-111111111111',
      contactId: '22222222-2222-4222-8222-222222222222',
      quoteId: '33333333-3333-4333-8333-333333333333',
      versionNumber: 1,
    },
    -60,
  );
  assert.equal(verifyFormalOfferToken(expired), null);
});

test('VAL-QUOTE-003..007: Formal offer lifecycle, immutable snapshot, withdrawal, complaint boards & +15% overrun idempotency', async () => {
  const [tenant] = await adminSql`
    select id, name from public.tenants limit 1
  `;
  const [user] = await adminSql`
    select id from public.users where is_active = true limit 1
  `;
  if (!tenant || !user) {
    return;
  }

  const contactId = randomUUID();
  await adminSql`
    insert into public.contacts (id, tenant_id, full_name, phone_number, email, pipeline_stage)
    values (${contactId}::uuid, ${tenant.id}::uuid, 'Test Formal Offer Kunde', '+4520304050', 'offer-test@example.dk', 'qualified')
  `;

  try {
    // 1. Reviewed estimate + +15% overrun alert idempotency (VAL-QUOTE-003)
    const reviewed = await createContractorQuoteRecord({
      tenantId: String(tenant.id),
      contactId,
      quoteKind: 'reviewed_estimate',
      tradeCategory: 'construction',
      title: 'Gennemgået overslag — Badeværelse',
      scopeSummary: 'Komplet renovering af 8 m2 badeværelse inkl. vådrumssikring.',
      contractorName: String(tenant.name),
      cvrNumber: '12345678',
      contractorContact: 'info@haandvaerker.dk · +45 70 12 34 56',
      baseExVatDkk: 80000,
      vatRate: 0.25,
      totalIncVatDkk: 100000,
      reviewedByUserId: String(user.id),
    });

    const atThreshold = await createOrGetOverrunAlertRecord({
      tenantId: String(tenant.id),
      contactId,
      reviewedQuoteId: reviewed.id,
      revisedIncVatDkk: 115000, // exactly +15%
    });
    assert.equal(atThreshold.triggered, false);

    const above1 = await createOrGetOverrunAlertRecord({
      tenantId: String(tenant.id),
      contactId,
      reviewedQuoteId: reviewed.id,
      revisedIncVatDkk: 120000, // +20%
      idempotencyKey: 'rev-120000',
    });
    assert.equal(above1.triggered, true);
    assert.equal(above1.idempotentReplay, false);
    assert.ok(above1.alert);

    const aboveReplay = await createOrGetOverrunAlertRecord({
      tenantId: String(tenant.id),
      contactId,
      reviewedQuoteId: reviewed.id,
      revisedIncVatDkk: 120000,
      idempotencyKey: 'rev-120000',
    });
    assert.equal(aboveReplay.triggered, true);
    assert.equal(aboveReplay.idempotentReplay, true);
    assert.equal(aboveReplay.alert?.id, above1.alert?.id);

    // 2. Formal offer draft -> cannot accept draft -> publish -> accept -> immutable snapshot (VAL-QUOTE-004, 005)
    const draftOffer = await createContractorQuoteRecord({
      tenantId: String(tenant.id),
      contactId,
      quoteKind: 'formal_offer',
      tradeCategory: 'technical_installation',
      title: 'Fast tilbud — Varmepumpe & El-tavle',
      scopeSummary: 'Installation af luft-til-vand varmepumpe og ny gruppetavle.',
      contractorName: String(tenant.name),
      cvrNumber: '87654321',
      contractorContact: 'vvs@haandvaerker.dk · +45 70 65 43 21',
      paymentTerms: 'Netto 14 dage efter aflevering',
      personalizedPricingDisclosed: true,
      baseExVatDkk: 64000,
      vatRate: 0.25,
      totalIncVatDkk: 80000,
      reviewedByUserId: String(user.id),
    });

    await assert.rejects(
      () =>
        acceptContractorQuoteRecord({
          tenantId: String(tenant.id),
          contactId,
          quoteId: draftOffer.id,
          acceptedCtaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
        }),
      (err: unknown) => err instanceof OfferTransitionError && err.statusCode === 403,
    );

    const published = await publishContractorQuoteRecord({
      tenantId: String(tenant.id),
      quoteId: draftOffer.id,
      reviewedByUserId: String(user.id),
    });
    assert.equal(published.status, 'published');

    // Reject ambiguous CTA label
    await assert.rejects(
      () =>
        acceptContractorQuoteRecord({
          tenantId: String(tenant.id),
          contactId,
          quoteId: published.id,
          acceptedCtaLabel: 'Ja tak',
        }),
      (err: unknown) => err instanceof OfferTransitionError && err.statusCode === 400,
    );

    const accepted = await acceptContractorQuoteRecord({
      tenantId: String(tenant.id),
      contactId,
      quoteId: published.id,
      expectedVersionNumber: published.version_number,
      acceptedCtaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
      earlyStartRequested: false,
      earlyStartAcknowledged: false,
    });
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.accepted_cta_label, FORMAL_OFFER_ACCEPT_CTA_LABEL);
    assert.ok(accepted.accepted_snapshot_json);
    assert.ok(accepted.accepted_artifact_sha256);

    // Replay must fail with 409
    await assert.rejects(
      () =>
        acceptContractorQuoteRecord({
          tenantId: String(tenant.id),
          contactId,
          quoteId: published.id,
          acceptedCtaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
        }),
      (err: unknown) => err instanceof OfferTransitionError && err.statusCode === 409,
    );

    // Verify durable confirmation artifact + trade complaint board routing (VAL-QUOTE-007)
    const techBoards = getTradeComplaintBodies('technical_installation');
    assert.equal(techBoards[0]?.name, 'Ankenævnet for Tekniske Installationer');
    const constructionBoards = getTradeComplaintBodies('construction');
    assert.equal(constructionBoards[0]?.name, 'Byggeriets Ankenævn');

    const acceptedAtIso =
      (accepted.accepted_at as unknown) instanceof Date
        ? (accepted.accepted_at as unknown as Date).toISOString()
        : String(accepted.accepted_at);
    const toOptIso = (v: unknown) =>
      v instanceof Date ? v.toISOString() : v ? String(v) : null;

    const artifact = buildFormalOfferConfirmationArtifact({
      offer: {
        id: accepted.id,
        tenantId: accepted.tenant_id,
        contactId: accepted.contact_id,
        versionNumber: accepted.version_number,
        quoteKind: 'formal_offer',
        status: 'published',
        tradeCategory: 'technical_installation',
        title: accepted.title,
        scopeSummary: accepted.scope_summary,
        contractorName: accepted.contractor_name,
        cvrNumber: accepted.cvr_number,
        contractorAddress: 'Danmark',
        contractorEmail: 'vvs@haandvaerker.dk',
        contractorPhone: '+45 70 65 43 21',
        paymentTerms: accepted.payment_terms,
        personalizedPricingUsed: true,
        personalizedPricingDisclosed: true,
        totalIncVatDkk: accepted.total_inc_vat_dkk,
        vatRate: accepted.vat_rate,
        lineItems: [],
        reviewedByUserId: accepted.reviewed_by_user_id,
        reviewedAt: toOptIso(accepted.reviewed_at),
        publishedAt: toOptIso(accepted.published_at),
        expiresAt: toOptIso(accepted.expires_at),
      },
      ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
      earlyStartRequested: false,
      earlyStartAcknowledged: false,
      acceptedAtIso,
      durableDeliveredAtIso: acceptedAtIso,
    });
    assert.ok(artifact.pdfBytes.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
    assert.ok(artifact.html.includes('Ankenævnet for Tekniske Installationer'));
    assert.ok(!artifact.html.includes('Håndværkets Ankenævn'));

    // 3. Timely withdrawal cannot be overridden by subsequent completion (VAL-QUOTE-006)
    const withdrawn = await recordCustomerWithdrawalRecord({
      tenantId: String(tenant.id),
      quoteId: accepted.id,
      contactId,
    });
    assert.equal(withdrawn.withdrawal_status, 'withdrawn');

    await assert.rejects(
      () =>
        completeContractorQuoteWorkRecord({
          tenantId: String(tenant.id),
          quoteId: accepted.id,
        }),
      (err: unknown) => err instanceof OfferTransitionError && err.statusCode === 409,
    );

    const fetched = await getPublicFormalOfferByTokenRecord({
      tenantId: String(tenant.id),
      contactId,
      quoteId: accepted.id,
      versionNumber: accepted.version_number,
    });
    assert.equal(fetched?.withdrawal_status, 'withdrawn');
    assert.equal(fetched?.accepted_snapshot_json?.totalIncVatDkk, 80000);
  } finally {
    await adminSql`delete from public.contacts where id = ${contactId}::uuid`;
  }
});

test('VAL-PRIVACY-005: Privacy retention route enforces CRON_SECRET/agency auth and preserves legal holds', async () => {
  const retentionRoute = read('src/app/api/privacy/retention/route.ts');
  assert.match(retentionRoute, /timingSafeEqual/);
  assert.match(retentionRoute, /verifyCronBearer/);
  assert.match(retentionRoute, /apiSession\(\)/);
  assert.match(retentionRoute, /session\.isAgency/);
  assert.match(retentionRoute, /runPrivacyRetentionPurgeRecord/);

  const [tenant] = await adminSql`select id from public.tenants limit 1`;
  if (!tenant) return;

  const contactId = randomUUID();
  const expiredUnheldId = randomUUID();
  const expiredHeldId = randomUUID();
  await adminSql`
    insert into public.contacts (id, tenant_id, full_name, phone_number)
    values (${contactId}::uuid, ${tenant.id}::uuid, 'Retention Test', '+4520304051')
  `;
  await adminSql`
    insert into public.contact_media (
      id, tenant_id, contact_id, file_path, file_name, mime_type, file_size_bytes,
      legal_hold, retention_expires_at
    ) values
      (${expiredUnheldId}::uuid, ${tenant.id}::uuid, ${contactId}::uuid, '/tmp/nonexistent-unheld.jpg', 'unheld.jpg', 'image/jpeg', 100, false, now() - interval '1 day'),
      (${expiredHeldId}::uuid, ${tenant.id}::uuid, ${contactId}::uuid, '/tmp/nonexistent-held.jpg', 'held.jpg', 'image/jpeg', 100, true, now() - interval '1 day')
  `;

  try {
    const result = await runPrivacyRetentionPurgeRecord();
    assert.ok(result.media_purged >= 1);

    const rows = await adminSql`
      select id, file_path, purged_at, legal_hold
        from public.contact_media
       where id in (${expiredUnheldId}::uuid, ${expiredHeldId}::uuid)
    `;
    const unheld = rows.find((r) => r.id === expiredUnheldId);
    const held = rows.find((r) => r.id === expiredHeldId);
    assert.equal(unheld?.file_path, '[PURGED]');
    assert.ok(unheld?.purged_at);
    assert.equal(held?.file_path, '/tmp/nonexistent-held.jpg');
    assert.equal(held?.purged_at, null);
  } finally {
    await adminSql`delete from public.contacts where id = ${contactId}::uuid`;
  }
});

test('UI compliance: zero raw hex literals, privacy banner before upload, neutral reviews, 3-section ledger & cost-basis badges', () => {
  const offerPage = read('src/app/offer/[token]/page.tsx');
  const uploadPage = read('src/app/media/upload/page.tsx');
  const leadPage = read('src/app/(client)/portal/leads/[id]/page.tsx');
  const costPanel = read('src/components/portal/CostLedgerPanel.tsx');
  const offersRoute = read('src/app/api/quotes/offers/route.ts');
  const offerTokenRoute = read('src/app/api/quotes/offers/[token]/route.ts');

  // Strictly zero raw hex literals in UI files
  for (const [name, src] of [
    ['offer/[token]/page.tsx', offerPage],
    ['media/upload/page.tsx', uploadPage],
    ['leads/[id]/page.tsx', leadPage],
    ['CostLedgerPanel.tsx', costPanel],
  ] as const) {
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,6}\b/, `${name} must have zero raw hex literals`);
  }

  // VAL-PRIVACY-001 & VAL-MEDIA-001 on media/upload/page.tsx
  const bannerIdx = uploadPage.indexOf('Undlad at filme eller fotografere');
  const inputIdx = uploadPage.indexOf('type="file"');
  assert.ok(bannerIdx > 0 && inputIdx > bannerIdx, 'Privacy & AI disclosure banner must appear BEFORE file input');
  assert.match(uploadPage, /AI-gennemgang/);
  assert.match(uploadPage, /Pass 2: Guidet opfølgende optagelse/);
  assert.match(uploadPage, /Sikkerheds- og lovkravsbemærkninger/);

  // VAL-REVIEW-001..003, VAL-COST-007 & RLS on leads/[id]/page.tsx
  assert.doesNotMatch(leadPage, /Google Review Gatekeeper/i);
  assert.doesNotMatch(leadPage, /adminSql/);
  assert.match(leadPage, /Neutral Completed-Job Review Invitation/);
  assert.match(leadPage, /listServiceJobs/);
  assert.match(leadPage, /listContractorQuotes/);
  assert.match(leadPage, /listQuoteOverrunAlerts/);
  assert.match(leadPage, /Base Renovation Scope/);
  assert.match(leadPage, /Triggered Statutory Compliance/);
  assert.match(leadPage, /Recommended Contingency/);
  assert.match(leadPage, /is_verified_experience/);

  // VAL-COST-002 on CostLedgerPanel.tsx
  assert.match(costPanel, /verified_net/);
  assert.match(costPanel, /needs_review/);
  assert.match(costPanel, /utilization_rate/);

  // VAL-QUOTE-004..007 on offer/[token]/page.tsx & API routes
  assert.match(offerPage, /earlyStartRequested/);
  assert.match(offerPage, /earlyStartAcknowledged/);
  assert.doesNotMatch(offerPage, /Håndværkets Ankenævn/);
  assert.match(offersRoute, /listContractorQuotes/);
  assert.match(offerTokenRoute, /accepted_snapshot_json/);
  assert.match(offerTokenRoute, /application\/pdf/);
});
