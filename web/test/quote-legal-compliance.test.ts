import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AI_DISCLOSURE_CHAT_DA,
  AI_DISCLOSURE_CHAT_EN,
  FORBIDDEN_CLOSED_COMPLAINT_BOARD,
  FORMAL_OFFER_ACCEPT_CTA_LABEL,
  SKABELON_A_HEADING_DA,
  SKABELON_A_HEADING_EN,
  applyDanishVatOnce,
  assertTemplateACompliant,
  assertValidComplaintBodiesText,
  buildFormalOfferConfirmationArtifact,
  buildTemplateAIndication,
  evaluateEstimateOverrunAlert,
  evaluateWithdrawalEligibility,
  getTradeComplaintBodies,
  handleCustomerAcceptanceIntentOnIndication,
  inferTradeCategory,
  sanitizePublicEstimatePayload,
  validateFormalOfferAcceptance,
  validateFormalOfferPublishable,
  type FormalOfferRecord,
} from '../src/lib/quotes/quote-compliance';
import {
  buildChatPrompt,
  detectCustomerAcceptanceIntent,
  ensureChatComplianceReply,
  fallbackChatResult,
} from '../src/lib/ai/customer-chat';
import type { ChatContactContext } from '../src/lib/db/chat';

process.env.SESSION_SECRET ||= '024e8d23c9bd203300bcb3ae2e4e075507305f2b1b63f2cc7d776650ee76a7fe';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

function makeOffer(overrides: Partial<FormalOfferRecord> = {}): FormalOfferRecord {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    tenantId: '11111111-1111-4111-8111-111111111111',
    contactId: '22222222-2222-4222-8222-222222222222',
    versionNumber: 2,
    quoteKind: 'formal_offer',
    status: 'published',
    tradeCategory: 'construction',
    title: 'Komplet badeværelsesrenovering',
    scopeSummary: '8 m² flisearbejde, vådrumsmembran efter BR18 og nyt væghængt toilet.',
    contractorName: 'Dansk Byg & Renovering ApS',
    cvrNumber: '12345678',
    contractorAddress: 'Bygmestervej 12, 2400 København NV',
    contractorEmail: 'tilbud@danskbyg.dk',
    contractorPhone: '+4530405060',
    paymentTerms: 'Netto 14 dage efter aflevering',
    personalizedPricingUsed: true,
    personalizedPricingDisclosed: true,
    totalIncVatDkk: 150000,
    vatRate: 0.25,
    lineItems: [
      {
        title: 'Vådrumssikring og fliser',
        quantity: 1,
        unit: 'entreprise',
        unitPriceIncVatDkk: 150000,
        lineTotalIncVatDkk: 150000,
      },
    ],
    reviewedByUserId: '33333333-3333-4333-8333-333333333333',
    reviewedAt: '2026-11-27T10:00:00.000Z',
    publishedAt: '2026-11-27T10:05:00.000Z',
    expiresAt: '2026-12-31T23:59:59.000Z',
    ...overrides,
  };
}

function makeChatContext(preferredLanguage = 'da'): ChatContactContext {
  return {
    contact: {
      id: '22222222-2222-4222-8222-222222222222',
      tenant_id: '11111111-1111-4111-8111-111111111111',
      full_name: 'Henrik Nielsen',
      phone_number: '+4520304050',
      email: 'henrik@example.dk',
      preferred_language: preferredLanguage,
      pipeline_stage: 'contacted',
      lead_score: 60,
      estimated_value_dkk: 0,
      ai_auto_reply_enabled: true,
      shared_memory_summary: '',
    },
    tenant: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Dansk Byg & Renovering ApS',
      slug: 'dansk-byg',
      status: 'active',
      reception_mode: 'hybrid',
      default_language: preferredLanguage === 'da' ? 'da-DK' : 'en-US',
      owner_name: 'Morten Bondo',
      owner_phone: '+4530405060',
      owner_email: 'morten@danskbyg.dk',
      business_hours: {},
      pricing_catalog: [
        {
          id: 'proj-bath',
          service: 'Badeværelse',
          price_dkk: 100000,
          unit: 'ekskl. moms',
          estimate_model: 'fixed',
          estimate_min_dkk: 80000,
          estimate_max_dkk: 120000,
          vat_included: false,
        },
      ],
      active_broadcast_message: null,
    },
    agent: {
      customer_system_prompt: 'Du er hjælpsom receptionist.',
      escalation_policy: {},
    },
    knowledge: 'BR18 vådrumssikring.',
  };
}

test('VAL-QUOTE-001: Skabelon A emits exact Danish/English § 9 waiver and blocks contract creation on reply', () => {
  const da = buildTemplateAIndication({
    minIncVatDkk: 95000,
    maxIncVatDkk: 165000,
    language: 'da',
    basis: '8 m2 badeværelse ud fra video',
  });

  assert.equal(da.heading, SKABELON_A_HEADING_DA);
  assert.equal(da.nonBinding, true);
  assert.equal(da.acceptanceAllowed, false);
  assert.equal(da.silenceCreatesContract, false);
  assert.equal(da.section9Waived, true);
  assert.equal(da.contractorReviewRequired, true);
  assert.equal(assertTemplateACompliant(da.fullText, 'da'), true);
  assert.equal(assertTemplateACompliant(da.shortDisclaimer, 'da'), true);
  assert.match(da.fullText, /aftalelovens § 9, 2\. og 3\. pkt\./);
  assert.match(da.fullText, /inklusive 25 % moms/i);

  const en = buildTemplateAIndication({
    minIncVatDkk: 95000,
    maxIncVatDkk: 165000,
    language: 'en',
  });
  assert.equal(en.heading, SKABELON_A_HEADING_EN);
  assert.equal(assertTemplateACompliant(en.fullText, 'en'), true);
  assert.equal(assertTemplateACompliant(en.shortDisclaimer, 'en'), true);

  // Customer reply trying to accept an automated indication creates no contract
  assert.equal(detectCustomerAcceptanceIntent('Ja tak, vi bestiller til den pris'), true);
  const outcome = handleCustomerAcceptanceIntentOnIndication('Dansk Byg & Renovering ApS');
  assert.equal(outcome.contractCreated, false);
  assert.equal(outcome.transitionAllowed, false);
  assert.match(outcome.responseDa, /aftalelovens § 9, 2\. og 3\. pkt\./);
});

test('VAL-QUOTE-002: single 25% VAT calculation and stripping of internal COGS/margin ledger', () => {
  assert.equal(applyDanishVatOnce(100000, false), 125000);
  assert.equal(applyDanishVatOnce(125000, true), 125000); // never double VAT
  assert.throws(() => applyDanishVatOnce(-100, false));

  const publicPayload = sanitizePublicEstimatePayload({
    service: 'Komplet Badeværelse',
    squareMeters: 8,
    minimumIncVatDkk: 125000,
    maximumIncVatDkk: 175000,
    midpointIncVatDkk: 150000,
    estimatedHoursMin: 40,
    estimatedHoursMax: 56,
    calendarDaysMin: 12,
    calendarDaysMax: 18,
    contingencyMinIncVatDkk: 15000,
    contingencyMaxIncVatDkk: 35000,
    language: 'da',
  });

  assert.equal(publicPayload.vatRate, 0.25);
  assert.equal(publicPayload.vatIncluded, true);
  assert.equal(publicPayload.minimumIncVatDkk, 125000);
  assert.equal(publicPayload.maximumIncVatDkk, 175000);
  assert.equal(assertTemplateACompliant(publicPayload.disclaimer, 'da'), true);

  const serialized = JSON.stringify(publicPayload);
  for (const forbidden of [
    'rawMinDkk',
    'rawMaxDkk',
    'totalCogs',
    'costsExVatDkk',
    'targetGrossMargin',
    'projectedGrossProfitDkk',
    'sellPriceExVat',
    'unitCostExVatDkk',
  ]) {
    assert.equal(serialized.includes(forbidden), false, `Must strip internal key ${forbidden}`);
  }

  // Verify quote-assistant.ts and chat route never expose rawMinDkk / unitEconomics publicly
  const quoteAssistantCode = read('src/lib/quotes/quote-assistant.ts');
  assert.match(quoteAssistantCode, /buildTemplateAIndication/);
  assert.match(quoteAssistantCode, /stripInternalLedgerKeys/);
  assert.doesNotMatch(quoteAssistantCode, /rawMinDkk:/);

  const chatRouteCode = read('src/app/api/chat/[contactId]/route.ts');
  assert.match(chatRouteCode, /sanitizePublicEstimatePayload/);
  assert.match(chatRouteCode, /ensureChatComplianceReply/);
});

test('VAL-QUOTE-003: +15% overrun alert evaluates strictly above 1.15x on reviewed estimate with idempotency', () => {
  // AI indication baseline must be rejected
  assert.throws(
    () =>
      evaluateEstimateOverrunAlert(100000, 130000, {
        quoteKind: 'ai_indication',
      }),
    /AI price indication cannot be used as the baseline/i,
  );

  // Just below +15%
  const below = evaluateEstimateOverrunAlert(100000, 114999, {
    quoteKind: 'reviewed_estimate',
    reviewedQuoteId: 'q-1',
    reviewedVersion: 2,
  });
  assert.equal(below.triggered, false);

  // Exactly +15% (must NOT trigger)
  const exact = evaluateEstimateOverrunAlert(100000, 115000, {
    quoteKind: 'reviewed_estimate',
    reviewedQuoteId: 'q-1',
    reviewedVersion: 2,
  });
  assert.equal(exact.triggered, false);
  assert.equal(exact.overrunPct, 0.15);

  // Strictly above +15% (115001 vs 100000)
  const above = evaluateEstimateOverrunAlert(100000, 115001, {
    quoteKind: 'reviewed_estimate',
    reviewedQuoteId: 'q-1',
    reviewedVersion: 2,
  });
  assert.equal(above.triggered, true);
  assert.match(above.warningMessageDa ?? '', /AB-Forbruger § 24, stk\. 2/);

  // Replay produces identical idempotencyKey
  const replay = evaluateEstimateOverrunAlert(100000, 115001, {
    quoteKind: 'reviewed_estimate',
    reviewedQuoteId: 'q-1',
    reviewedVersion: 2,
  });
  assert.equal(replay.idempotencyKey, above.idempotencyKey);

  // Same basis comparison when baseline is ex-VAT (80.000 ex-VAT = 100.000 inc-VAT)
  const sameBasisOk = evaluateEstimateOverrunAlert(80000, 115000, {
    quoteKind: 'reviewed_estimate',
    baselineBasis: 'ex_vat',
    revisedBasis: 'inc_vat',
  });
  assert.equal(sameBasisOk.baselineIncVatDkk, 100000);
  assert.equal(sameBasisOk.triggered, false);
});

test('VAL-QUOTE-004: formal offer acceptance validates human review, exact CTA, § 8 fields, version lock, and tenant ownership', () => {
  const offer = makeOffer();
  assert.equal(validateFormalOfferPublishable(offer).valid, true);

  const validAccept = validateFormalOfferAcceptance(offer, {
    tenantId: offer.tenantId,
    versionNumber: 2,
    expectedTotalIncVatDkk: 150000,
    ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
    acceptedAtIso: '2026-11-28T12:00:00.000Z',
  });
  assert.equal(validAccept.valid, true);

  // Draft, AI indication, cross-tenant, stale version, wrong amount, wrong CTA, and unacknowledged early start fail
  const draftCheck = validateFormalOfferAcceptance(makeOffer({ status: 'draft' }), {
    tenantId: offer.tenantId,
    versionNumber: 2,
    expectedTotalIncVatDkk: 150000,
    ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
  });
  assert.equal(draftCheck.valid, false);
  assert.ok(draftCheck.issues.some((i) => i.code === 'OFFER_NOT_PUBLISHED'));

  const aiCheck = validateFormalOfferAcceptance(makeOffer({ quoteKind: 'ai_indication' }), {
    tenantId: offer.tenantId,
    versionNumber: 2,
    expectedTotalIncVatDkk: 150000,
    ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
  });
  assert.equal(aiCheck.valid, false);
  assert.ok(aiCheck.issues.some((i) => i.code === 'CANNOT_ACCEPT_NON_FORMAL_QUOTE'));

  const replayCheck = validateFormalOfferAcceptance(offer, {
    tenantId: offer.tenantId,
    versionNumber: 1,
    expectedTotalIncVatDkk: 140000,
    ctaLabel: 'Accepter',
    earlyStartRequested: true,
    earlyStartAcknowledged: false,
  });
  assert.equal(replayCheck.valid, false);
  assert.ok(replayCheck.issues.some((i) => i.code === 'STALE_VERSION_REPLAY'));
  assert.ok(replayCheck.issues.some((i) => i.code === 'STALE_AMOUNT_MISMATCH'));
  assert.ok(replayCheck.issues.some((i) => i.code === 'AMBIGUOUS_CTA_LABEL'));
  assert.ok(replayCheck.issues.some((i) => i.code === 'MISSING_EARLY_START_ACKNOWLEDGMENT'));

  const foreignCheck = validateFormalOfferAcceptance(offer, {
    tenantId: '99999999-9999-4999-8999-999999999999',
    versionNumber: 2,
    expectedTotalIncVatDkk: 150000,
    ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
  });
  assert.equal(foreignCheck.valid, false);
  assert.ok(foreignCheck.issues.some((i) => i.code === 'TENANT_MISMATCH'));
});

test('VAL-QUOTE-005 & VAL-QUOTE-007: durable PDF/HTML confirmation artifact is immutable and names current trade complaint bodies', () => {
  const constructionOffer = makeOffer({ tradeCategory: 'construction' });
  const artifact = buildFormalOfferConfirmationArtifact({
    offer: constructionOffer,
    acceptedAtIso: '2026-11-28T12:00:00.000Z',
    ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: true,
    earlyStartAcknowledged: true,
  });

  // Valid PDF binary header & EOF
  assert.equal(artifact.pdfBytes.subarray(0, 8).toString('latin1'), '%PDF-1.4');
  assert.ok(artifact.pdfBytes.toString('latin1').includes('%%EOF'));
  assert.match(artifact.sha256, /^[0-9a-f]{64}$/);

  // Required disclosures in HTML & PDF
  const pdfLatin1 = artifact.pdfBytes.toString('latin1');
  for (const snippet of [
    FORMAL_OFFER_ACCEPT_CTA_LABEL,
    '12345678',
    'Netto 14 dage efter aflevering',
    'Byggeriets Anken',
    'STANDARDFORTRYDELSESFORMULAR',
  ]) {
    assert.ok(artifact.html.includes(snippet), `HTML missing ${snippet}`);
    assert.ok(pdfLatin1.includes(snippet), `PDF missing ${snippet}`);
  }
  assert.equal(artifact.html.includes(FORBIDDEN_CLOSED_COMPLAINT_BOARD), false);
  assert.equal(pdfLatin1.includes(FORBIDDEN_CLOSED_COMPLAINT_BOARD), false);

  // Subsequent mutation of source offer object leaves accepted snapshot untouched
  constructionOffer.totalIncVatDkk = 999999;
  constructionOffer.title = 'MUTATED DRAFT';
  assert.equal(artifact.snapshot.pricing.totalIncVatDkk, 150000);
  assert.equal(artifact.snapshot.title, 'Komplet badeværelsesrenovering');
  assert.throws(() => {
    (artifact.snapshot.pricing as { totalIncVatDkk: number }).totalIncVatDkk = 1;
  });

  // Technical installation trades map to Ankenævnet for Tekniske Installationer
  assert.equal(inferTradeCategory('Autoriseret VVS- og elinstallation'), 'technical_installation');
  assert.equal(inferTradeCategory('Tømrerarbejde og tag'), 'construction');
  const techBodies = getTradeComplaintBodies('technical_installation');
  assert.ok(techBodies.some((b) => b.name === 'Ankenævnet for Tekniske Installationer'));
  assert.equal(
    techBodies.some((b) => b.name === FORBIDDEN_CLOSED_COMPLAINT_BOARD),
    false,
  );
  const techArtifact = buildFormalOfferConfirmationArtifact({
    offer: makeOffer({ tradeCategory: 'technical_installation', title: 'Varmepumpe installation' }),
    acceptedAtIso: '2026-11-28T12:00:00.000Z',
    ctaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
  });
  assert.equal(
    assertValidComplaintBodiesText(techArtifact.html, 'technical_installation').valid,
    true,
  );
  assert.equal(
    assertValidComplaintBodiesText('Klage til Håndværkets Ankenævn', 'construction').valid,
    false,
  );
});

test('VAL-QUOTE-006: 14-day withdrawal boundaries, extension if undisclosed, proportionate payment, and completion cannot override timely withdrawal', () => {
  // Timely withdrawal on day 14 cannot be overridden by subsequent completion on day 16
  const timely = evaluateWithdrawalEligibility({
    acceptedAtIso: '2026-11-01T10:00:00.000Z',
    durableConfirmationDeliveredAtIso: '2026-11-01T10:05:00.000Z',
    withdrawnAtIso: '2026-11-15T10:00:00.000Z', // exactly day 14
    completedAtIso: '2026-11-17T15:00:00.000Z', // completed AFTER withdrawal
    earlyStartRequested: true,
    earlyStartAcknowledged: true,
    completedWorkRatio: 0.4,
    totalIncVatDkk: 100000,
  });
  assert.equal(timely.timelyWithdrawal, true);
  assert.equal(timely.completionBlockedByWithdrawal, true);
  assert.equal(timely.effectiveStatus, 'withdrawn');
  assert.equal(timely.proportionatePaymentIncVatDkk, 40000);

  // Without prior early-start consent + acknowledgment, consumer owes 0 even if partial work happened
  const noConsent = evaluateWithdrawalEligibility({
    acceptedAtIso: '2026-11-01T10:00:00.000Z',
    durableConfirmationDeliveredAtIso: '2026-11-01T10:05:00.000Z',
    withdrawnAtIso: '2026-11-05T10:00:00.000Z',
    completedAtIso: '2026-11-04T12:00:00.000Z', // even if contractor rushed ahead without opt-in!
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
    completedWorkRatio: 0.5,
    totalIncVatDkk: 100000,
  });
  assert.equal(noConsent.effectiveStatus, 'withdrawn');
  assert.equal(noConsent.withdrawalLostOnCompletion, false);
  assert.equal(noConsent.proportionatePaymentIncVatDkk, 0);

  // Full completion BEFORE withdrawal with valid opt-in + durable notice extinguishes withdrawal
  const lostOnCompletion = evaluateWithdrawalEligibility({
    acceptedAtIso: '2026-11-01T10:00:00.000Z',
    durableConfirmationDeliveredAtIso: '2026-11-01T10:05:00.000Z',
    completedAtIso: '2026-11-03T16:00:00.000Z',
    withdrawnAtIso: '2026-11-05T10:00:00.000Z',
    earlyStartRequested: true,
    earlyStartAcknowledged: true,
    completedWorkRatio: 1.0,
    totalIncVatDkk: 100000,
  });
  assert.equal(lostOnCompletion.withdrawalLostOnCompletion, true);
  assert.equal(lostOnCompletion.effectiveStatus, 'lost_on_completion');

  // Missing durable withdrawal notice extends period under § 19, stk. 4
  const extended = evaluateWithdrawalEligibility({
    acceptedAtIso: '2026-11-01T10:00:00.000Z',
    durableConfirmationDeliveredAtIso: null,
    withdrawnAtIso: '2026-12-20T10:00:00.000Z', // > 14 days
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
    totalIncVatDkk: 100000,
  });
  assert.equal(extended.extendedDueToMissingDurableNotice, true);
  assert.equal(extended.timelyWithdrawal, true);
  assert.equal(extended.effectiveStatus, 'withdrawn');
});

test('VAL-PRIVACY-001: web chat enforces upfront EU AI Act Art. 50 disclosure and VAT-normalized catalog prompt', () => {
  const ctxDa = makeChatContext('da');
  const promptDa = buildChatPrompt(ctxDa, []);
  assert.match(promptDa.system, /FIRST INTERACTION/);
  assert.match(promptDa.system, /100\.000 DKK–150\.000 DKK inkl\. 25 % moms/); // 80k-120k ex-VAT -> +25% VAT once!
  assert.match(promptDa.system, /SKABELON A/i);
  assert.match(promptDa.system, /aftalelovens § 9/);

  const fbDa = fallbackChatResult(ctxDa, false);
  assert.ok(fbDa.reply.includes(AI_DISCLOSURE_CHAT_DA));

  const fbEn = fallbackChatResult(makeChatContext('en'), false);
  assert.ok(fbEn.reply.includes(AI_DISCLOSURE_CHAT_EN));

  const compliantReply = ensureChatComplianceReply({
    reply: 'Her er et forslag til dit badeværelse.',
    isDanish: true,
    hasPriorAiTurn: false,
    businessName: 'Dansk Byg & Renovering ApS',
    templateA: buildTemplateAIndication({ minIncVatDkk: 100000, maxIncVatDkk: 150000, language: 'da' }),
    customerAcceptanceIntent: true,
  });
  assert.match(compliantReply, /automatisk AI-assistent/i);
  assert.equal(assertTemplateACompliant(compliantReply, 'da'), true);
  assert.match(compliantReply, /skaber ingen bindende aftale/i);
});
