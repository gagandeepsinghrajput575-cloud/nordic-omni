import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addCalendarMonthsUtc,
  buildWithdrawalNoticeAndModelFormDa,
  evaluateEstimateOverrunAlert,
  evaluateWithdrawalEligibility,
} from '../src/lib/quotes/quote-compliance';
import {
  buildCustomerFacingLineItems,
  detectPersonalizedPricingUsed,
  isRealTraderAddress,
  reconcileQuoteAmounts,
  resolveTraderIdentity,
} from '../src/lib/quotes/offer-integrity';
import {
  DEFAULT_FORMAL_OFFER_TOKEN_TTL_SECONDS,
  computeFormalOfferTokenTtlSeconds,
} from '../src/lib/quotes/offer-tokens';
import {
  CURRENT_CONSENT_COPY_VERSION,
  signConsentLinkToken,
  verifyConsentLinkToken,
} from '../src/lib/consent/quote-consent';
import {
  computeUnitEconomicsQuote,
  type TenantCostLedger,
} from '../src/lib/quotes/unit-economics-engine';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const CONTACT_ID = '22222222-2222-4222-8222-222222222222';

// C#8: real § 8 trader address, never "Danmark" or the contact string.
test('FixWave V3 C#8: trader address must be a real street address and is parsed out of the contact string', () => {
  assert.equal(isRealTraderAddress('Bygmestervej 12, 2400 København NV'), true);
  assert.equal(isRealTraderAddress('Vestergade 5, 8000 Aarhus C'), true);
  for (const invalid of [
    'Danmark',
    'denmark',
    '',
    'info@haandvaerker.dk',
    '+45 70 12 34 56',
    'info@haandvaerker.dk · +45 70 12 34 56',
    'Bygmestervej 12',
  ]) {
    assert.equal(isRealTraderAddress(invalid), false, `must reject ${JSON.stringify(invalid)}`);
  }

  const fromContact = resolveTraderIdentity({
    contact: 'info@haandvaerker.dk · +45 70 12 34 56 · Bygmestervej 12, 2400 København NV',
  });
  assert.equal(fromContact.address, 'Bygmestervej 12, 2400 København NV');
  assert.equal(fromContact.email, 'info@haandvaerker.dk');
  assert.equal(fromContact.phone, '+45 70 12 34 56');

  const contactOnly = resolveTraderIdentity({
    contact: 'info@haandvaerker.dk · +45 70 12 34 56',
  });
  assert.equal(contactOnly.address, null);

  const explicit = resolveTraderIdentity({
    contact: 'info@haandvaerker.dk · +45 70 12 34 56 · Gammel Vej 1, 2100 København Ø',
    explicitAddress: 'Nyvej 9, 8000 Aarhus C',
  });
  assert.equal(explicit.address, 'Nyvej 9, 8000 Aarhus C');

  const rejected = resolveTraderIdentity({ explicitAddress: 'Danmark' });
  assert.equal(rejected.address, null);
  assert.equal(rejected.rejectedAddress, 'Danmark');

  const offersRoute = read('src/app/api/quotes/offers/route.ts');
  assert.match(offersRoute, /resolveTraderIdentity/);
  assert.doesNotMatch(offersRoute, /\|\|\s*'Danmark'/);
});

// C#7: total = base × VAT and line items must reconcile.
test('FixWave V3 C#7: offer total reconciles with base × VAT and line items', () => {
  const ok = reconcileQuoteAmounts({
    baseExVatDkk: 80000,
    vatRate: 0.25,
    totalIncVatDkk: 100000,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.expectedTotalIncVatDkk, 100000);

  const badTotal = reconcileQuoteAmounts({
    baseExVatDkk: 80000,
    vatRate: 0.25,
    totalIncVatDkk: 95000,
  });
  assert.equal(badTotal.ok, false);
  assert.ok(badTotal.issues.some((issue) => issue.code === 'TOTAL_BASE_VAT_MISMATCH'));

  const badLines = reconcileQuoteAmounts({
    baseExVatDkk: 80000,
    vatRate: 0.25,
    totalIncVatDkk: 100000,
    lineItems: [
      { title: 'Vådrum', quantity: 1, unit: 'entreprise', lineTotalIncVatDkk: 40000 },
    ],
  });
  assert.equal(badLines.ok, false);
  assert.ok(badLines.issues.some((issue) => issue.code === 'LINE_ITEMS_TOTAL_MISMATCH'));

  const okLines = reconcileQuoteAmounts({
    baseExVatDkk: 80000,
    vatRate: 0.25,
    totalIncVatDkk: 100000,
    lineItems: [
      { title: 'Vådrum', quantity: 1, unit: 'entreprise', lineTotalIncVatDkk: 60000 },
      { title: 'Fliser', quantity: 1, unit: 'entreprise', lineTotalIncVatDkk: 40000 },
    ],
  });
  assert.equal(okLines.ok, true);
});

// C#17: customer-facing lines never expose internal COGS labels and always reconcile.
test('FixWave V3 C#17: customer-facing line items reconcile and hide internal COGS labels', () => {
  const raw = [
    {
      kind: 'material',
      code: 'material_base',
      label: 'Materialer inkl. spild',
      quantity: 1,
      unit: 'sats',
      lineCostExVatDkk: 16000,
    },
    {
      kind: 'overhead',
      code: 'learned_pricing_calibration',
      label: 'Priskalibrering fra 2 læring(er)',
      quantity: 1,
      unit: 'kalibrering',
      lineCostExVatDkk: 2000,
    },
    {
      title: 'Vådrumssikring og fliser',
      quantity: 1,
      unit: 'entreprise',
      unitPriceIncVatDkk: 60000,
      lineTotalIncVatDkk: 60000,
    },
  ];

  const lines = buildCustomerFacingLineItems(raw, 100000, 0.25);
  const serialized = JSON.stringify(lines).toLowerCase();
  for (const forbidden of ['cogs', 'kostpris', 'kalibrering', 'materialer inkl', 'overhead']) {
    assert.equal(serialized.includes(forbidden), false, `must not expose ${forbidden}`);
  }
  const sum = lines.reduce((acc, line) => acc + Math.round(line.lineTotalIncVatDkk * 100), 0);
  assert.equal(sum, 10_000_000);
  assert.equal(lines[0]?.title, 'Vådrumssikring og fliser');
  assert.equal(lines.at(-1)?.title, 'Øvrige ydelser');

  const allInternal = buildCustomerFacingLineItems(
    [{ kind: 'labor', label: 'Arbejdsløn', lineCostExVatDkk: 40000 }],
    50000,
    0.25,
  );
  assert.equal(allInternal.length, 1);
  assert.equal(allInternal[0]?.title, 'Samlet opgave');
  assert.equal(allInternal[0]?.lineTotalIncVatDkk, 50000);

  const overTotal = buildCustomerFacingLineItems(
    [{ title: 'Stor post', quantity: 1, unit: 'entreprise', lineTotalIncVatDkk: 120000 }],
    100000,
    0.25,
  );
  const overSum = overTotal.reduce(
    (acc, line) => acc + Math.round(line.lineTotalIncVatDkk * 100),
    0,
  );
  assert.equal(overSum, 10_000_000);
  assert.equal(overTotal.at(-1)?.title, 'Rabat og regulering');
  assert.equal(overTotal.at(-1)?.lineTotalIncVatDkk, -20000);
});

// C#9: personalized pricing detection gives the disclosure check a real input.
test('FixWave V3 C#9: personalized pricing is detected from learned calibration, not mirrored from disclosure', () => {
  assert.equal(
    detectPersonalizedPricingUsed([
      { code: 'learned_pricing_calibration', label: 'Priskalibrering' },
    ]),
    true,
  );
  assert.equal(
    detectPersonalizedPricingUsed([{ source: 'quote_pricing_lessons', label: 'Læring' }]),
    true,
  );
  assert.equal(
    detectPersonalizedPricingUsed([{ title: 'Vådrumssikring', lineTotalIncVatDkk: 1000 }]),
    false,
  );
  const route = read('src/app/api/quotes/offers/route.ts');
  assert.match(route, /personalizedPricingUsed/);
  assert.match(route, /detectPersonalizedPricingUsed/);
  assert.match(route, /reviewedByUserId:\s*null/);
});

// C#19: the § 19(4) extension is 12 calendar months + 14 days.
test('FixWave V3 C#19: extended withdrawal deadline uses 12 calendar months + 14 days', () => {
  assert.equal(
    new Date(addCalendarMonthsUtc(Date.parse('2024-01-31T10:00:00.000Z'), 1)).toISOString(),
    '2024-02-29T10:00:00.000Z',
  );

  const extended = evaluateWithdrawalEligibility({
    acceptedAtIso: '2026-01-31T10:00:00.000Z',
    durableConfirmationDeliveredAtIso: null,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
    totalIncVatDkk: 100000,
  });
  assert.equal(extended.extendedDueToMissingDurableNotice, true);
  assert.equal(
    extended.effectiveDeadlineIso,
    new Date(Date.parse('2027-01-31T10:00:00.000Z') + 14 * 86_400_000).toISOString(),
  );
});

// C#3: no invented "aftaleindgåelse" date before the offer is accepted.
test('FixWave V3 C#3: withdrawal notice never uses the publication date as the agreement date', () => {
  const pending = buildWithdrawalNoticeAndModelFormDa({
    contractorName: 'Dansk Byg ApS',
    cvrNumber: '12345678',
    contractorAddress: 'Bygmestervej 12, 2400 København NV',
    contractorEmail: 'info@danskbyg.dk',
    contractorPhone: '+4530405060',
    title: 'Badeværelse',
    acceptedAtIso: null,
    deadlineIso: null,
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
  });
  assert.match(pending.noticeDa, /regnet fra den dag, du godkender tilbuddet/);
  assert.doesNotMatch(pending.noticeDa, /aftaleindgåelsen \(\d{4}-\d{2}-\d{2}\)/);
  assert.match(pending.modelFormDa, /Bestilt \/ godkendt den: ________________/);

  const accepted = buildWithdrawalNoticeAndModelFormDa({
    contractorName: 'Dansk Byg ApS',
    cvrNumber: '12345678',
    contractorAddress: 'Bygmestervej 12, 2400 København NV',
    contractorEmail: 'info@danskbyg.dk',
    contractorPhone: '+4530405060',
    title: 'Badeværelse',
    acceptedAtIso: '2026-11-01T10:00:00.000Z',
    deadlineIso: '2026-11-15T10:00:00.000Z',
    earlyStartRequested: false,
    earlyStartAcknowledged: false,
  });
  assert.match(accepted.noticeDa, /2026-11-01/);
  assert.match(accepted.noticeDa, /2026-11-15/);
});

// C#18: the consent link token binds the channel.
test('FixWave V3 C#18: consent token payload binds the channel', () => {
  const whatsappToken = signConsentLinkToken({
    tenantId: TENANT_ID,
    contactId: CONTACT_ID,
    purpose: 'quote_followup',
    channel: 'whatsapp',
    normalizedEndpoint: '0045 31 22 33 44',
    copyVersion: CURRENT_CONSENT_COPY_VERSION,
  });
  const verified = verifyConsentLinkToken(whatsappToken);
  assert.ok(verified);
  assert.equal(verified.channel, 'whatsapp');
  assert.equal(verified.normalizedEndpoint, '+4531223344');

  const defaultToken = signConsentLinkToken({
    tenantId: TENANT_ID,
    contactId: CONTACT_ID,
    purpose: 'quote_followup',
    normalizedEndpoint: '+4531223344',
    copyVersion: CURRENT_CONSENT_COPY_VERSION,
  });
  assert.equal(verifyConsentLinkToken(defaultToken)?.channel, 'sms');

  const optOutRoute = read('src/app/api/consent/opt-out/route.ts');
  assert.match(optOutRoute, /channel mismatch against signed link/);
  assert.match(optOutRoute, /endpoint is bound to the contact in the review link/);
});

// C#20: documented overrun unit.
test('FixWave V3 C#20: overrunPct is documented and returned as a ratio', () => {
  const exact = evaluateEstimateOverrunAlert(100000, 115000, {
    quoteKind: 'reviewed_estimate',
  });
  assert.equal(exact.overrunPct, 0.15);
  assert.equal(exact.overrunPctUnit, 'ratio');
});

// C#25: token lifetime follows offer validity, and expired offers render expired.
test('FixWave V3 C#25: offer token TTL follows offer validity and expired offers cannot be accepted', () => {
  const now = Date.parse('2026-12-13T12:00:00.000Z');
  assert.equal(
    computeFormalOfferTokenTtlSeconds('2026-12-13T13:00:00.000Z', now),
    3600,
  );
  assert.equal(computeFormalOfferTokenTtlSeconds(null, now), DEFAULT_FORMAL_OFFER_TOKEN_TTL_SECONDS);
  assert.equal(computeFormalOfferTokenTtlSeconds('2026-12-01T12:00:00.000Z', now), 60);

  const page = read('src/app/offer/[token]/page.tsx');
  assert.match(page, /isExpired/);
  assert.match(page, /canAccept = offer\.status === 'published' && !isExpired/);
});

const V3_LEDGER: TenantCostLedger = {
  profile: {
    vat_rate: 0.25,
    default_target_gross_margin: 0.3,
    default_material_markup_pct: 0.15,
    default_waste_factor_pct: 0.08,
    default_subcontractor_markup_pct: 0.12,
    overhead_allocation_pct: 0.05,
    default_contingency_pct: 0.15,
    uncertainty_band_pct: 0.1,
    billable_hours_per_day: 6.5,
    emergency_overtime_multiplier: 2,
  },
  materials: [
    {
      supplier_name: 'Stark',
      supplier_sku: 'SKU-1',
      canonical_category: 'bath_membrane',
      name: 'Vådrumssikring',
      base_unit: 'm2',
      net_unit_cost_dkk: 100,
      default_waste_pct: 0.08,
    },
  ],
  laborRoles: [
    {
      role_code: 'murer_svend',
      role_name: 'Murer',
      effective_billable_cost_per_hour_dkk: 500,
      overtime_multiplier: 1.5,
    },
  ],
  fleetProfiles: [
    {
      vehicle_class: 'servicevogn_standard',
      label: 'Servicevogn',
      fixed_dispatch_fee_dkk: 200,
      variable_dkk_per_km: 4.8,
      parking_toll_default_dkk: 0,
    },
  ],
  subcontractors: [],
  templates: [
    {
      id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
      catalog_item_id: 'v3-bath',
      name: 'V3 Badeværelse',
      trade_type: 'bathroom',
      pricing_unit: 'm2',
      default_scope_value: 4,
      min_scope_value: 1,
      max_scope_value: 40,
      bom_material_rules: [{ canonical_category: 'bath_membrane', qty_base: 4, qty_per_unit: 2 }],
      labor_rules: [{ role_code: 'murer_svend', hours_base: 4, hours_per_unit: 2, crew_size: 1 }],
      fleet_rules: {
        vehicle_class: 'servicevogn_standard',
        trips_base: 2,
        trips_per_unit: 0.5,
        default_roundtrip_km: 20,
      },
      subcontractor_rules: [],
      curing_days_base: 10,
      lead_time_days_base: 5,
      inclusions_da: 'Standard.',
      exclusions_da: 'Skjulte forhold.',
      risk_adders: [],
      emergency_supported: false,
      min_charge_ex_vat_dkk: 200000,
      target_gross_margin_override: 0.3,
    },
  ],
};

// C#21–C#24: calibrated price floor, shared contingency pct, min-charge floor, lead time.
test('FixWave V3 C#21–C#24: calibration floors at COGS, contingency uses one pct, min range respects min charge, calendar min includes lead time', () => {
  const base = computeUnitEconomicsQuote(V3_LEDGER, {
    catalogItemId: 'v3-bath',
    scopeValue: 4,
  });

  assert.ok(base.economics.sellPriceExVatMinDkk >= 200000);
  assert.equal(base.economics.sellPriceExVatMinDkk, 200000);
  assert.ok(base.duration.calendarDaysMin >= base.duration.activeSiteDaysMin + 15);

  const pct = base.riskAndContingency.contingencyPct;
  assert.equal(
    base.riskAndContingency.contingencyMinIncVatDkk,
    Math.round(base.economics.sellPriceIncVatMinDkk * pct),
  );
  assert.equal(
    base.riskAndContingency.contingencyMaxIncVatDkk,
    Math.round(base.economics.sellPriceIncVatMaxDkk * pct),
  );

  const lossMaking = computeUnitEconomicsQuote(V3_LEDGER, {
    catalogItemId: 'v3-bath',
    scopeValue: 4,
    pricingLessons: [
      {
        catalogItemId: 'v3-bath',
        mistakeSummary: 'Alt for lav pris',
        correctionRule: 'Sænk prisen kraftigt',
        adjustmentPct: -0.3,
        fixedAdderExVatDkk: -150000,
      },
    ],
  });
  assert.ok(
    lossMaking.economics.sellPriceExVatMidDkk >= lossMaking.costsExVatDkk.totalCogs,
    'calibrated price must never fall below COGS',
  );
  assert.ok(
    lossMaking.lineItems.some((item) => item.label?.includes('justeret op til kostpris')),
    'the COGS floor must be visible in the calibration line',
  );
});

// C#10 / C#26 / C#13: static contracts for the non-DB surfaces.
test('FixWave V3 C#10/C#13/C#26: copilot uses the real quote table, approve-all surfaces skipped rows, review copy is honest', () => {
  const copilot = read('src/lib/copilot/tenant-actions.ts');
  assert.doesNotMatch(copilot, /public\.formal_offers/);
  assert.match(copilot, /from public\.contractor_quotes/);
  assert.doesNotMatch(copilot, /kopieres automatisk til Google/);
  assert.doesNotMatch(copilot, /auto-copies straight to Google/);

  const ingestion = read('src/lib/quotes/cost-document-ingestion.ts');
  assert.match(ingestion, /skippedRows/);
  assert.match(ingestion, /unsupported_target_table/);
  assert.match(ingestion, /unverified_cost_basis/);

  const panel = read('src/components/portal/CostLedgerPanel.tsx');
  assert.match(panel, /skippedRows/);
  assert.match(panel, /skippedReasons/);
});
