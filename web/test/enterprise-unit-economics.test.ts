import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { calculateEstimate, type CatalogItem } from '../src/lib/estimation';
import {
  computeMunicipalAccessAllowances,
  computeOk25LoadedLaborRate,
  computeUnitEconomicsQuote,
  evaluateHiddenDefectAdders,
  loadTenantCostLedger,
  resolveContingencyPolicy,
  resolveMaterialWasteFactor,
  type TenantCostLedger,
} from '../src/lib/quotes/unit-economics-engine';
import {
  parseCompanyCostCsv,
  parseDanishLocaleNumber,
} from '../src/lib/quotes/cost-document-ingestion';
import {
  buildKimiInspectionSystemPrompt,
  buildKimiMediaContentParts,
} from '../src/lib/ai/video-inspector';
import { validateMediaMagicBytes } from '../src/lib/media/magic-bytes';
import {
  UnitEconomicsQuoteResultSchema,
  VideoInspectionResultSchema,
} from '../src/contracts/unit-economics';

const TEST_LEDGER: TenantCostLedger = {
  profile: {
    vat_rate: 0.25,
    default_target_gross_margin: 0.30,
    default_material_markup_pct: 0.15,
    default_waste_factor_pct: 0.08,
    default_subcontractor_markup_pct: 0.12,
    overhead_allocation_pct: 0.05,
    default_contingency_pct: 0.15,
    uncertainty_band_pct: 0.10,
    billable_hours_per_day: 6.5,
    emergency_overtime_multiplier: 2.0,
  },
  materials: [
    {
      supplier_name: 'Stark',
      supplier_sku: 'STK-BAD-MEM',
      canonical_category: 'bath_membrane',
      name: 'Vådrumssikring',
      base_unit: 'm2',
      net_unit_cost_dkk: 344.4,
      default_waste_pct: 0.08,
    },
    {
      supplier_name: 'Brødrene Dahl',
      supplier_sku: 'BD-BAD-VVS',
      canonical_category: 'bath_sanitary_vvs',
      name: 'VVS Basispakke',
      base_unit: 'stk',
      net_unit_cost_dkk: 17550,
      default_waste_pct: 0.05,
    },
  ],
  laborRoles: [
    {
      role_code: 'murer_svend',
      role_name: 'Murer Svend',
      effective_billable_cost_per_hour_dkk: 484.29,
      overtime_multiplier: 1.5,
    },
    {
      role_code: 'tomrer_svend',
      role_name: 'Tømrer Svend',
      effective_billable_cost_per_hour_dkk: 467.31,
      overtime_multiplier: 1.5,
    },
  ],
  fleetProfiles: [
    {
      vehicle_class: 'servicevogn_standard',
      label: 'Servicevogn 3,5t',
      fixed_dispatch_fee_dkk: 200,
      variable_dkk_per_km: 4.8,
      parking_toll_default_dkk: 0,
    },
  ],
  subcontractors: [
    {
      rate_code: 'stillads_tag',
      label: 'Stillads',
      unit: 'fixed',
      unit_cost_ex_vat_dkk: 14500,
      markup_pct_override: null,
    },
  ],
  templates: [
    {
      id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
      catalog_item_id: 'proj-bath',
      name: 'Komplet Badeværelse',
      trade_type: 'bathroom',
      pricing_unit: 'm2',
      default_scope_value: 6,
      min_scope_value: 2.5,
      max_scope_value: 45,
      bom_material_rules: [
        { canonical_category: 'bath_sanitary_vvs', qty_base: 1, qty_per_unit: 0 },
        { canonical_category: 'bath_membrane', qty_base: 8, qty_per_unit: 3.5 },
      ],
      labor_rules: [
        { role_code: 'murer_svend', hours_base: 24, hours_per_unit: 5.5, crew_size: 1 },
        { role_code: 'tomrer_svend', hours_base: 12, hours_per_unit: 1.5, crew_size: 1 },
      ],
      fleet_rules: {
        vehicle_class: 'servicevogn_standard',
        trips_base: 12,
        trips_per_unit: 1,
        default_roundtrip_km: 30,
      },
      subcontractor_rules: [],
      curing_days_base: 10,
      lead_time_days_base: 5,
      inclusions_da: 'Standard VVS & vådrumssikring.',
      exclusions_da: 'Skjult fugt og faldstammer.',
      risk_adders: [
        {
          key: 'hidden_moisture_rot',
          label_da: 'Skjult fugt bag fliser',
          min_ex_vat_dkk: 18000,
          max_ex_vat_dkk: 36000,
          extra_days: 5,
        },
      ],
      emergency_supported: false,
      min_charge_ex_vat_dkk: 125000,
      target_gross_margin_override: 0.30,
    },
  ],
};

test('Migration 0027 adds enterprise ledger tables cleanly with RLS', () => {
  const sql = readFileSync(
    new URL('../../db/migrations/0027_enterprise_unit_economics_and_video.sql', import.meta.url),
    'utf8',
  );
  for (const tbl of [
    'tenant_economic_profiles',
    'supplier_materials',
    'labor_roles',
    'fleet_cost_profiles',
    'subcontractor_rates',
    'trade_job_templates',
    'tenant_cost_documents',
    'cost_ingestion_rows',
    'quote_calculations',
  ]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${tbl}`, 'i'));
  }
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /prevent_tenant_reassignment/i);
});

test('Unit-economics engine computes deterministic DKK, margin, hours, calendar days, and Kimi risk adders', () => {
  const video = VideoInspectionResultSchema.parse({
    detected_project_category: 'Badeværelse totalrenovering',
    catalog_item_id: 'proj-bath',
    estimated_scope_value: 7,
    scope_unit: 'm2',
    complexity_factor: 1.15,
    recommended_contingency_pct: 0.20,
    visible_observations: ['Ældre fliser med misfarvning ved gulvafløb'],
    occluded_risk_flags: ['hidden_moisture_rot'],
    active_emergency_detected: false,
    emergency_reason: null,
    danish_customer_summary: 'Ældre ca. 7 m² badeværelse med tegn på slidt fuge.',
    confidence: 0.88,
  });

  const res = computeUnitEconomicsQuote(TEST_LEDGER, {
    catalogItemId: 'proj-bath',
    scopeValue: 7,
    videoInspection: video,
  });

  assert.equal(res.engineVersion, 'unit-econ-v1');
  assert.equal(res.economics.targetGrossMargin, 0.30);
  assert.ok(res.economics.sellPriceIncVatMinDkk >= 140000);
  assert.ok(res.duration.estimatedHoursMax > res.duration.estimatedHoursMin);
  assert.ok(res.duration.calendarDaysMin >= 15);
  assert.equal(res.riskAndContingency.contingencyPct, 0.20);
  assert.equal(res.riskAndContingency.riskFactors[0]?.triggeredByVideo, true);
  assert.ok(res.riskAndContingency.worstCaseIncVatMaxDkk > res.economics.sellPriceIncVatMaxDkk);
  UnitEconomicsQuoteResultSchema.parse(res);
});

test('Legacy calculateEstimate supports per_hour, callout, and vatIncluded flags without breaking', () => {
  const catalog: CatalogItem[] = [
    {
      id: 'trade-01',
      service: 'Tømrer',
      price_dkk: 625,
      unit: 'time (ekskl. moms)',
      estimate_model: 'per_hour',
      estimate_min_dkk: 625,
      estimate_max_dkk: 700,
      vat_included: false,
    },
    {
      id: 'callout-urgent',
      service: 'Akut udrykning',
      price_dkk: 4900,
      unit: 'udrykning inkl. moms',
      estimate_model: 'callout',
      estimate_min_dkk: 4200,
      estimate_max_dkk: 6800,
      vat_included: true,
    },
  ];
  const hourly = calculateEstimate(catalog, 'trade-01', 4);
  assert.equal(hourly.minimum, 2500);
  assert.equal(hourly.maximum, 2800);
  assert.equal(hourly.vatIncluded, false);

  const urgent = calculateEstimate(catalog, 'callout-urgent', null);
  assert.equal(urgent.minimum, 4200);
  assert.equal(urgent.maximum, 6800);
  assert.equal(urgent.vatIncluded, true);
});

test('Danish supplier CSV, payroll CSV & price-delta detector parse deterministically without LLM math', () => {
  assert.equal(parseDanishLocaleNumber('1.234,56 kr.'), 1234.56);
  assert.equal(parseDanishLocaleNumber('18%'), 0.18);
  assert.equal(parseDanishLocaleNumber('420,-'), 420);

  const supplierCsv = [
    'Varenr;Varenavn;Enhed;Listepris;Rabat;Kategori',
    'STK-BAD-MEM;Vådrumsmembran 10kg;m2;495,00;15%;bath_membrane',
    'STK-NEW-1;Gipsplade 13mm;m2;89,50;20%;drywall',
  ].join('\n');

  const existing = new Map<string, number>([['Stark::STK-BAD-MEM', 344.4]]);
  const parsed = parseCompanyCostCsv(supplierCsv, 'supplier_pricelist', {
    supplierHint: 'Stark',
    existingPricesByKey: existing,
  });

  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.rows.length, 2);
  // Row 0 jumped from 344.4 to 420.75 (+22.1%) -> flagged needs_review!
  assert.equal(parsed.rows[0].reviewStatus, 'needs_review');
  assert.ok(Math.abs(parsed.rows[0].priceDeltaPct! - 0.2217) < 0.01);
  // Row 1 is new & valid -> auto_valid
  assert.equal(parsed.rows[1].reviewStatus, 'auto_valid');

  const payrollCsv = 'Rolle;Timeløn;Feriepenge;Pension;Faktureringsgrad\nTømrer;275,00;12,5%;11%;0,80';
  const payrollParsed = parseCompanyCostCsv(payrollCsv, 'payroll_sheet');
  assert.equal(payrollParsed.rows[0].targetTable, 'labor_roles');
  assert.equal(payrollParsed.rows[0].normalized.base_hourly_wage_dkk, 275);
  assert.equal(payrollParsed.rows[0].normalized.utilization_rate, 0.8);
});

test('VAL-COST-002: Wholesaler gross list prices and unknown bases never auto-promote as net costs', () => {
  const wholesalerCsv = [
    'Varenr;Varenavn;Enhed;Listepris;Rabat;Nettopris;Basis;Kategori',
    'BD-FITTING-1;PEX-bøjning 15mm;stk;180,00;75%;;gross_minus_discount;vvs_fittings',
    'AO-VALVE-2;Afløbsventil;stk;1.250,00;;312,50;verified_net;vvs_fittings',
    'BD-GROSS-ONLY;Grossist katalogpris uden rabat;stk;1.850,00;;;;vvs_fittings',
    'AO-ZERO-DISC;Brutto med 0% uden NT;stk;640,00;0%;;;vvs_fittings',
  ].join('\n');

  const parsed = parseCompanyCostCsv(wholesalerCsv, 'supplier_pricelist', {
    supplierHint: 'Brødrene Dahl',
  });
  assert.equal(parsed.rows.length, 4);

  // Row 0: 75% gross-to-net discount -> auto_valid, net = 45.0
  assert.equal(parsed.rows[0].reviewStatus, 'auto_valid');
  assert.equal(parsed.rows[0].costBasis, 'gross_minus_discount');
  assert.equal(parsed.rows[0].normalized.net_unit_cost_ex_vat_dkk, 45);
  assert.equal(parsed.rows[0].normalized.discount_pct, 0.75);

  // Row 1: verified_net alongside 1250 list -> derives 75% discount, auto_valid
  assert.equal(parsed.rows[1].reviewStatus, 'auto_valid');
  assert.equal(parsed.rows[1].costBasis, 'verified_net');
  assert.equal(parsed.rows[1].normalized.net_unit_cost_ex_vat_dkk, 312.5);
  assert.equal(parsed.rows[1].normalized.discount_pct, 0.75);

  // Row 2: unverified gross list price -> MUST stay needs_review & net_unit_cost_ex_vat_dkk=null
  assert.equal(parsed.rows[2].reviewStatus, 'needs_review');
  assert.equal(parsed.rows[2].costBasis, 'unverified_gross_list');
  assert.equal(parsed.rows[2].normalized.is_verified_net_cost, false);
  assert.equal(parsed.rows[2].normalized.net_unit_cost_ex_vat_dkk, null);
  assert.equal(parsed.rows[2].normalized.original_list_price_ex_vat_dkk, 1850);

  // Row 3: 0% discount on Listepris without verified_net/NT -> unverified_gross_list, needs_review
  assert.equal(parsed.rows[3].reviewStatus, 'needs_review');
  assert.equal(parsed.rows[3].costBasis, 'unverified_gross_list');
  assert.equal(parsed.rows[3].normalized.is_verified_net_cost, false);

  // Generic "Pris" column without discount or verified_net -> unknown basis -> needs_review
  const unknownCsv = 'Varenr;Varenavn;Enhed;Pris\nUNK-1;Ukendt basis vare;stk;499,00';
  const unknownParsed = parseCompanyCostCsv(unknownCsv, 'supplier_pricelist', { supplierHint: 'AO' });
  assert.equal(unknownParsed.rows[0].costBasis, 'unknown');
  assert.equal(unknownParsed.rows[0].reviewStatus, 'needs_review');
  assert.equal(unknownParsed.rows[0].normalized.net_unit_cost_ex_vat_dkk, null);
});

test('VAL-COST-001: OK25 compounded employer burden (40.76-41.48% / 50.0-50.7%) and 1,568h service vs project utilization', () => {
  const di3fProject = computeOk25LoadedLaborRate({
    baseHourlyWageDkk: 245,
    workMode: 'project',
    tradeAgreement: 'di_3f',
  });
  const di3fService = computeOk25LoadedLaborRate({
    baseHourlyWageDkk: 245,
    workMode: 'service',
    tradeAgreement: 'di_3f',
  });
  const maler = computeOk25LoadedLaborRate({
    baseHourlyWageDkk: 225,
    workMode: 'service',
    tradeAgreement: 'maler',
  });
  const vvs = computeOk25LoadedLaborRate({
    baseHourlyWageDkk: 275,
    workMode: 'service',
    tradeAgreement: 'vvs',
  });
  const el = computeOk25LoadedLaborRate({
    baseHourlyWageDkk: 265,
    workMode: 'project',
    tradeAgreement: 'elektriker',
  });

  // Exact compounded direct OK26 rates from benchmark
  assert.equal(maler.directCompoundedBurdenPct, 0.4076);
  assert.equal(di3fProject.directCompoundedBurdenPct, 0.411);
  assert.equal(vvs.directCompoundedBurdenPct, 0.4143);
  assert.equal(el.directCompoundedBurdenPct, 0.4148);

  // Total employer burden bands 50.0% - 50.7% on 1,568h baseline
  for (const item of [di3fProject, di3fService, maler, vvs, el]) {
    assert.equal(item.productiveHoursBase, 1568);
    assert.ok(
      item.totalEmployerBurdenPct >= 0.499 && item.totalEmployerBurdenPct <= 0.508,
      `Expected ~50.0-50.7% total burden for ${item.tradeAgreement}, got ${item.totalEmployerBurdenPct}`,
    );
  }

  // Utilization defaults: 70% service vs 82% project -> same wage produces distinct billable rates
  assert.equal(di3fService.utilizationRate, 0.70);
  assert.equal(di3fProject.utilizationRate, 0.82);
  assert.ok(di3fService.effectiveBillableCostPerHourDkk > di3fProject.effectiveBillableCostPerHourDkk);
  assert.equal(di3fService.loadedCostPerPresenceHourDkk, di3fProject.loadedCostPerPresenceHourDkk);

  // Out-of-band rejection unless verified override
  assert.throws(() =>
    computeOk25LoadedLaborRate({
      baseHourlyWageDkk: 245,
      workMode: 'service',
      utilizationRate: 0.82,
    }),
  );
  assert.throws(() =>
    computeOk25LoadedLaborRate({
      baseHourlyWageDkk: 245,
      workMode: 'project',
      utilizationRate: 0.70,
    }),
  );
  const verifiedHistorical = computeOk25LoadedLaborRate({
    baseHourlyWageDkk: 260,
    workMode: 'project',
    utilizationRate: 0.78,
    allowOutOfBandOverride: true,
  });
  assert.equal(verifiedHistorical.utilizationRate, 0.78);
  assert.equal(verifiedHistorical.utilizationWithinModeBand, false);
});

test('VAL-COST-003: Waste factors (1.10 standard vs 1.15 tile), overrides, and strict gross margin formula', () => {
  const stdWaste = resolveMaterialWasteFactor({
    profile: { default_waste_factor_pct: 0.08 },
    isTile: false,
  });
  assert.equal(stdWaste.wastePct, 0.10);
  assert.equal(stdWaste.multiplier, 1.10);

  const tileWaste = resolveMaterialWasteFactor({
    profile: { default_waste_factor_pct: 0.08 },
    isTile: true,
  });
  assert.equal(tileWaste.wastePct, 0.15);
  assert.equal(tileWaste.multiplier, 1.15);

  const itemOverride = resolveMaterialWasteFactor({
    materialDefaultWaste: 0.06,
    profile: { default_waste_factor_pct: 0.08 },
    isTile: true,
  });
  assert.equal(itemOverride.wastePct, 0.06);

  const ruleOverride = resolveMaterialWasteFactor({
    ruleWasteOverride: 0.04,
    materialDefaultWaste: 0.06,
    profile: { default_waste_factor_pct: 0.08 },
    isTile: true,
  });
  assert.equal(ruleOverride.wastePct, 0.04);

  const wasteLedger: TenantCostLedger = {
    profile: {
      vat_rate: 0.25,
      default_target_gross_margin: 0.30,
      default_material_markup_pct: 0.0,
      default_waste_factor_pct: 0.08,
      default_subcontractor_markup_pct: 0.0,
      overhead_allocation_pct: 0.0,
      default_contingency_pct: 0.15,
      uncertainty_band_pct: 0.10,
      billable_hours_per_day: 6.5,
      emergency_overtime_multiplier: 2.0,
    },
    materials: [
      {
        supplier_name: 'Stark',
        supplier_sku: 'STD-1',
        canonical_category: 'lumber_beams',
        name: 'Spærtræ C24',
        base_unit: 'm',
        net_unit_cost_dkk: 100,
        default_waste_pct: null,
      },
      {
        supplier_name: 'Stark',
        supplier_sku: 'TILE-1',
        canonical_category: 'bath_tiles',
        name: 'Gulvklinker 30x60',
        base_unit: 'm2',
        net_unit_cost_dkk: 200,
        default_waste_pct: null,
      },
    ],
    laborRoles: [
      {
        role_code: 'tomrer_svend',
        role_name: 'Tømrer',
        effective_billable_cost_per_hour_dkk: 500,
        overtime_multiplier: 1.5,
      },
    ],
    fleetProfiles: [
      {
        vehicle_class: 'van',
        label: 'Servicevogn',
        fixed_dispatch_fee_dkk: 0,
        variable_dkk_per_km: 0,
        parking_toll_default_dkk: 0,
      },
    ],
    subcontractors: [],
    templates: [
      {
        id: 'cccccccc-cccc-4ccc-accc-cccccccccccc',
        catalog_item_id: 'waste-margin-test',
        name: 'Materiale & Margin Test',
        trade_type: 'carpentry',
        pricing_unit: 'm2',
        default_scope_value: 10,
        min_scope_value: 1,
        max_scope_value: 100,
        bom_material_rules: [
          { canonical_category: 'lumber_beams', qty_base: 0, qty_per_unit: 1 },
          { canonical_category: 'bath_tiles', qty_base: 0, qty_per_unit: 1 },
        ],
        labor_rules: [{ role_code: 'tomrer_svend', hours_base: 0, hours_per_unit: 1, crew_size: 1 }],
        fleet_rules: { vehicle_class: 'van', trips_base: 1, trips_per_unit: 0, default_roundtrip_km: 0 },
        subcontractor_rules: [],
        curing_days_base: 0,
        lead_time_days_base: 0,
        inclusions_da: '',
        exclusions_da: '',
        risk_adders: [],
        emergency_supported: false,
        min_charge_ex_vat_dkk: 0,
        target_gross_margin_override: 0.30,
      },
    ],
  };

  const q = computeUnitEconomicsQuote(wasteLedger, { catalogItemId: 'waste-margin-test', scopeValue: 10 });
  // Lumber: 10 * 1.10 * 100 = 1100; Tiles: 10 * 1.15 * 200 = 2300; Labor: 10 * 500 = 5000; Total COGS = 8400
  assert.equal(q.costsExVatDkk.materials, 3400);
  assert.equal(q.costsExVatDkk.labor, 5000);
  assert.equal(q.costsExVatDkk.totalCogs, 8400);
  // Gross margin formula: 8400 / (1 - 0.30) = 12000 ex VAT -> 15000 inc VAT
  assert.equal(q.economics.sellPriceExVatMidDkk, 12000);
  assert.equal(q.economics.sellPriceIncVatMidDkk, 15000);
  for (const li of q.lineItems) {
    assert.ok(li.source && li.source.length > 0, `Line ${li.code} missing source attribution`);
    assert.ok(li.quantity >= 0);
  }
});

test('VAL-COST-004: Property-age & work-scope contingency precedence across boundaries and model-floor guards', () => {
  // Post-2000 cosmetic -> 10%
  const modernCosmetic = resolveContingencyPolicy({
    propertyAgeYear: 2015,
    buildingType: 'apartment',
    workScopeType: 'cosmetic',
    modelRecommendedPct: 0.10,
  });
  assert.equal(modernCosmetic.resolvedEra, 'post_2000');
  assert.equal(modernCosmetic.appliedContingencyPct, 0.10);
  assert.equal(modernCosmetic.modelOverrideBlocked, false);

  // 1970 & 2000 inclusive boundary wetroom/kitchen -> 15-20%; overlapping MEP forces >= 20%
  const year1970Wet = resolveContingencyPolicy({
    propertyAgeYear: 1970,
    buildingType: 'villa',
    workScopeType: 'wetroom_kitchen',
    modelRecommendedPct: 0.10, // model tries to drop to 10%, MUST be blocked
  });
  assert.equal(year1970Wet.resolvedEra, '1970_2000');
  assert.equal(year1970Wet.appliedContingencyPct, 0.15);
  assert.equal(year1970Wet.modelOverrideBlocked, true);

  const year2000CosmeticPlusMep = resolveContingencyPolicy({
    propertyAgeYear: 2000,
    buildingType: 'villa',
    workScopeType: 'cosmetic',
    includesMep: true,
    modelRecommendedPct: 0.12,
  });
  assert.equal(year2000CosmeticPlusMep.resolvedEra, '1970_2000');
  assert.equal(year2000CosmeticPlusMep.effectiveScopeType, 'mep');
  assert.equal(year2000CosmeticPlusMep.mandatoryFloorPct, 0.20);
  assert.equal(year2000CosmeticPlusMep.appliedContingencyPct, 0.20);
  assert.equal(year2000CosmeticPlusMep.modelOverrideBlocked, true);

  // 1960-1969 era
  const era1965 = resolveContingencyPolicy({
    propertyAgeYear: 1965,
    buildingType: 'villa',
    workScopeType: 'wetroom_kitchen',
  });
  assert.equal(era1965.resolvedEra, '1960_1969');
  assert.ok(era1965.appliedContingencyPct >= 0.18 && era1965.appliedContingencyPct <= 0.22);

  // Pre-1960 apartment/villa -> 20-25%, model cannot lower below 20%
  const pre1960Apt = resolveContingencyPolicy({
    propertyAgeYear: 1932,
    buildingType: 'apartment',
    workScopeType: 'wetroom_kitchen',
    modelRecommendedPct: 0.10,
  });
  assert.equal(pre1960Apt.resolvedEra, 'pre_1960');
  assert.equal(pre1960Apt.mandatoryFloorPct, 0.20);
  assert.equal(pre1960Apt.appliedContingencyPct, 0.25);
  assert.equal(pre1960Apt.modelOverrideBlocked, true);

  // Unknown age -> NEVER treated as modern 10%, explicit unknown flag emitted
  const unknownAge = resolveContingencyPolicy({
    propertyAgeYear: null,
    propertyEra: 'unknown',
    workScopeType: 'cosmetic',
    modelRecommendedPct: 0.10,
  });
  assert.equal(unknownAge.resolvedEra, 'unknown');
  assert.equal(unknownAge.isAgeUnknown, true);
  assert.ok(unknownAge.explicitUnknownFlags.includes('property_age_unknown'));
  assert.ok(unknownAge.appliedContingencyPct >= 0.15);
  assert.equal(unknownAge.modelOverrideBlocked, true);
});

test('VAL-COST-005: Copenhagen vs Frederiksberg vs unsupported municipality access allowances', () => {
  const cph = computeMunicipalAccessAllowances({
    access: {
      municipality: 'København',
      parkingZone: 'red',
      streetOccupancyM2: 15,
      streetOccupancyDays: 20,
      requiresBuildingPermit: true,
    },
    siteDaysMin: 5,
    siteDaysMax: 6,
    billableHoursPerDay: 8,
    vatRate: 0.25,
  });
  assert.equal(cph.status, 'verified_municipal_schedule');
  assert.equal(cph.canonicalMunicipality, 'kobenhavn');
  assert.equal(cph.streetOccupancyCostIncVatDkk?.mid, 147); // 15 * 0.49 * 20 = 147 kr.
  assert.equal(cph.permitLeadDaysMin, 10);
  assert.equal(cph.permitLeadDaysMax, 15);
  assert.equal(cph.structuralPermitLeadDaysEstimate, 90);
  assert.equal(cph.municipalPermitFeeIncVatDkk?.mid, 0);
  assert.equal(cph.parkingCostIncVatDkk?.min, 45 * 8 * 5);

  const frb = computeMunicipalAccessAllowances({
    access: {
      municipality: 'Frederiksberg Kommune',
      streetOccupancyM2: 15,
      streetOccupancyDays: 20,
      requiresBuildingPermit: true,
      buildingPermitHoursEstimate: 6,
    },
    siteDaysMin: 5,
    siteDaysMax: 6,
    billableHoursPerDay: 8,
    vatRate: 0.25,
  });
  assert.equal(frb.status, 'verified_municipal_schedule');
  assert.equal(frb.canonicalMunicipality, 'frederiksberg');
  assert.equal(frb.streetOccupancyCostIncVatDkk?.mid, 1500); // 1 block * 75 * 20
  assert.equal(frb.municipalPermitFeeIncVatDkk?.mid, 6 * 1411);
  assert.equal(frb.structuralPermitLeadDaysEstimate, 49);

  const unsupported = computeMunicipalAccessAllowances({
    access: {
      municipality: 'Aarhus',
      streetOccupancyM2: 15,
      streetOccupancyDays: 20,
    },
    siteDaysMin: 5,
    siteDaysMax: 6,
    billableHoursPerDay: 8,
    vatRate: 0.25,
  });
  assert.equal(unsupported.status, 'unsupported_municipality');
  assert.equal(unsupported.requiresManualLookup, true);
  assert.equal(unsupported.streetOccupancyCostIncVatDkk, null);
  assert.equal(unsupported.parkingCostIncVatDkk, null);
  assert.equal(unsupported.municipalPermitFeeIncVatDkk, null);
  assert.equal(unsupported.permitLeadDaysMin, null);
  assert.ok(unsupported.unknownItems.includes('municipal_street_occupancy_rate'));
});

test('VAL-COST-006 & VAL-MEDIA-006: All 9 hidden defects, independent lead/PCB/PAH detection, stair & >1t gates', () => {
  // Isolated trigger per defect + mixed lead/PCB/PAH deduplication
  const singleHazards = [
    'asbestos',
    'lead',
    'pcb',
    'pah',
    'structural_dry_rot',
    'uneven_joists',
    'apartment_structural_wall',
    'cast_iron_risers',
    'cloth_wiring',
    'sewer_subslab',
  ] as const;

  for (const h of singleHazards) {
    const ev = evaluateHiddenDefectAdders({
      activeRiskKeys: [h],
      buildingType: 'apartment',
      municipalityCanonical: 'kobenhavn',
      templateRiskAdders: [],
      vatMultiplier: 1.25,
    });
    assert.equal(ev.assessments.length, 1, `Expected 1 isolated assessment for ${h}`);
    assert.equal(ev.assessments[0].canonicalDefect, h);
  }

  // Mixed lead + pcb + pah: 3 independent assessments, 1 deduplicated screening package
  const mixedHazmat = evaluateHiddenDefectAdders({
    activeRiskKeys: ['lead', 'pcb', 'pah'],
    buildingType: 'apartment',
    municipalityCanonical: 'kobenhavn',
    templateRiskAdders: [],
    vatMultiplier: 1.25,
  });
  assert.deepEqual(
    mixedHazmat.assessments.map((a) => a.canonicalDefect),
    ['lead', 'pcb', 'pah'],
  );
  assert.equal(mixedHazmat.hazmatScreeningTriggered, true);
  assert.equal(mixedHazmat.hazmatScreeningRangeIncVat?.min, 2495);

  // Full quote with multi-risk + VAL-MEDIA-006 stair (80 vs 85 cm) and waste (999/1000/1001 kg)
  const q80and1001 = computeUnitEconomicsQuote(TEST_LEDGER, {
    catalogItemId: 'proj-bath',
    scopeValue: 7,
    propertyAgeYear: 1935,
    buildingType: 'apartment',
    workScopeType: 'wetroom_kitchen',
    includesMep: true,
    activeRiskKeys: ['lead', 'pcb', 'pah', 'apartment_structural_wall', 'structural_dry_rot'],
    access: {
      municipality: 'København',
      parkingZone: 'green',
      streetOccupancyM2: 15,
      streetOccupancyDays: 10,
      stairWidthCm: 80,
      hasElevator: false,
      floorNumber: 3,
      estimatedWasteKg: 1001,
    },
  });
  UnitEconomicsQuoteResultSchema.parse(q80and1001);
  assert.equal(q80and1001.structuredLedger?.reconciliation.reconciliationCheckPassed, true);
  // Env screening appears ONCE in Section 2 items
  const screeningItems = q80and1001.structuredLedger!.triggeredComplianceAndLogistics.items.filter(
    (i) => i.code === 'env_hazmat_screening',
  );
  assert.equal(screeningItems.length, 1);
  // Safety gates: narrow stair blocked + >1t waste sorting + dry rot Tier 1 + apartment structural wall
  const gateByCode = new Map(q80and1001.safetyGates!.map((g) => [g.code, g]));
  assert.equal(gateByCode.get('NARROW_STAIR_MANUAL_HAUL_BLOCKED')?.blocksManualStairHaul, true);
  assert.ok(gateByCode.has('WASTE_SORTING_OVER_1T_MANDATORY'));
  assert.equal(gateByCode.get('DRY_ROT_STOP_WORK_INSURANCE_GATE')?.severity, 'tier_1_stop_work');
  assert.equal(gateByCode.get('APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED')?.blocksAutomatedQuoteExecution, true);

  // Boundary: 85 cm WITH elevator + 1000 kg -> NO stair block and NO >1t sorting gate
  const q85and1000 = computeUnitEconomicsQuote(TEST_LEDGER, {
    catalogItemId: 'proj-bath',
    scopeValue: 7,
    access: {
      stairWidthCm: 85,
      hasElevator: true,
      floorNumber: 3,
      estimatedWasteKg: 1000,
    },
  });
  assert.ok(!q85and1000.safetyGates!.some((g) => g.code === 'NARROW_STAIR_MANUAL_HAUL_BLOCKED'));
  assert.ok(!q85and1000.safetyGates!.some((g) => g.code === 'WASTE_SORTING_OVER_1T_MANDATORY'));
});

test('VAL-COST-007: Structured 3-section ledger keeps recommended reserves outside binding total unless adopted', () => {
  const baseOnly = computeUnitEconomicsQuote(TEST_LEDGER, {
    catalogItemId: 'proj-bath',
    scopeValue: 6,
    propertyAgeYear: 2018,
    buildingType: 'villa',
    workScopeType: 'cosmetic',
  });
  const ledgerBase = baseOnly.structuredLedger!;
  assert.equal(ledgerBase.reconciliation.reconciliationCheckPassed, true);
  assert.equal(ledgerBase.triggeredComplianceAndLogistics.incVatDkk.max, 0);
  assert.equal(ledgerBase.reconciliation.adoptedReservesIncVatDkk.max, 0);
  assert.deepEqual(
    ledgerBase.reconciliation.bindingTotalIncVatDkk,
    ledgerBase.baseRenovationScope.incVatDkk,
  );

  // Multi-risk without adopting reserves vs with adopting reserves
  const unAdopted = computeUnitEconomicsQuote(TEST_LEDGER, {
    catalogItemId: 'proj-bath',
    scopeValue: 7,
    propertyAgeYear: 1985,
    buildingType: 'apartment',
    workScopeType: 'wetroom_kitchen',
    activeRiskKeys: ['hidden_moisture_rot'],
    access: { municipality: 'Frederiksberg', streetOccupancyM2: 15, streetOccupancyDays: 10 },
  });
  const l1 = unAdopted.structuredLedger!;
  assert.equal(l1.reconciliation.reconciliationCheckPassed, true);
  assert.equal(l1.reconciliation.adoptedReservesIncVatDkk.mid, 0);
  assert.equal(
    l1.reconciliation.bindingTotalIncVatDkk.mid,
    l1.baseRenovationScope.incVatDkk.mid + l1.triggeredComplianceAndLogistics.incVatDkk.mid,
  );
  assert.ok(
    l1.reconciliation.advisoryTotalIncludingReservesIncVatDkk.mid >
      l1.reconciliation.bindingTotalIncVatDkk.mid,
  );

  const adopted = computeUnitEconomicsQuote(TEST_LEDGER, {
    catalogItemId: 'proj-bath',
    scopeValue: 7,
    propertyAgeYear: 1985,
    buildingType: 'apartment',
    workScopeType: 'wetroom_kitchen',
    activeRiskKeys: ['hidden_moisture_rot'],
    access: { municipality: 'Frederiksberg', streetOccupancyM2: 15, streetOccupancyDays: 10 },
    adoptRecommendedContingency: true,
    adoptPreInspectionPackage: true,
  });
  const l2 = adopted.structuredLedger!;
  assert.equal(l2.reconciliation.reconciliationCheckPassed, true);
  assert.equal(l2.reconciliation.recommendedReservesOutsideBindingIncVatDkk.mid, 0);
  assert.deepEqual(
    l2.reconciliation.bindingTotalIncVatDkk,
    l2.reconciliation.advisoryTotalIncludingReservesIncVatDkk,
  );
});

test('VAL-VERIFY-002: Machine-verified zero-difference TypeScript/Python parity on shared fixture corpus', () => {
  const parityLedger: TenantCostLedger = {
    profile: {
      vat_rate: 0.25,
      default_target_gross_margin: 0.30,
      default_material_markup_pct: 0.15,
      default_waste_factor_pct: 0.08,
      default_subcontractor_markup_pct: 0.12,
      overhead_allocation_pct: 0.05,
      default_contingency_pct: 0.15,
      uncertainty_band_pct: 0.10,
      billable_hours_per_day: 6.5,
      emergency_overtime_multiplier: 2.0,
    },
    materials: [
      {
        supplier_name: 'Stark',
        supplier_sku: 'STK-TR',
        canonical_category: 'lumber_beams',
        name: 'Konstruktionstræ',
        base_unit: 'm',
        net_unit_cost_dkk: 120,
        default_waste_pct: null,
      },
      {
        supplier_name: 'Stark',
        supplier_sku: 'STK-FL',
        canonical_category: 'bath_tiles',
        name: 'Vægklinker',
        base_unit: 'm2',
        net_unit_cost_dkk: 310,
        default_waste_pct: null,
      },
    ],
    laborRoles: [
      {
        role_code: 'murer_svend',
        role_name: 'Murer Svend',
        base_hourly_wage_dkk: 255,
        trade_agreement: 'di_3f',
        effective_billable_cost_per_hour_dkk: 484.29,
        overtime_multiplier: 1.5,
        prefer_ok25_decomposition: true,
      },
      {
        role_code: 'vvs_autoriseret',
        role_name: 'Autoriseret VVS',
        base_hourly_wage_dkk: 275,
        trade_agreement: 'vvs',
        effective_billable_cost_per_hour_dkk: 520,
        overtime_multiplier: 1.75,
        prefer_ok25_decomposition: true,
      },
    ],
    fleetProfiles: [
      {
        vehicle_class: 'servicevogn_standard',
        label: 'Servicevogn 3,5t',
        fixed_dispatch_fee_dkk: 200,
        variable_dkk_per_km: 4.8,
        parking_toll_default_dkk: 0,
      },
    ],
    subcontractors: [
      {
        rate_code: 'affald_container',
        label: 'Affaldscontainer',
        unit: 'fixed',
        unit_cost_ex_vat_dkk: 3800,
        markup_pct_override: null,
      },
    ],
    templates: [
      {
        id: 'dddddddd-dddd-4ddd-addd-dddddddddddd',
        catalog_item_id: 'parity-bath',
        name: 'Paritets Badeværelse',
        trade_type: 'bathroom',
        pricing_unit: 'm2' as const,
        default_scope_value: 6,
        min_scope_value: 2,
        max_scope_value: 40,
        bom_material_rules: [
          { canonical_category: 'lumber_beams', qty_base: 4, qty_per_unit: 1 },
          { canonical_category: 'bath_tiles', qty_base: 4, qty_per_unit: 3 },
        ],
        labor_rules: [
          { role_code: 'murer_svend', hours_base: 20, hours_per_unit: 5, crew_size: 1 },
          { role_code: 'vvs_autoriseret', hours_base: 10, hours_per_unit: 1.5, crew_size: 1 },
        ],
        fleet_rules: {
          vehicle_class: 'servicevogn_standard',
          trips_base: 8,
          trips_per_unit: 1,
          default_roundtrip_km: 30,
        },
        subcontractor_rules: [
          { rate_code: 'affald_container', qty_base: 1, qty_per_unit: 0 },
        ],
        curing_days_base: 10,
        lead_time_days_base: 5,
        inclusions_da: 'Standard renovering.',
        exclusions_da: 'Skjulte rør.',
        risk_adders: [
          {
            key: 'hidden_moisture_rot',
            label_da: 'Skjult fugt',
            min_ex_vat_dkk: 18000,
            max_ex_vat_dkk: 36000,
            extra_days: 5,
          },
        ],
        emergency_supported: false,
        min_charge_ex_vat_dkk: 95000,
        target_gross_margin_override: 0.30,
      },
    ],
  };

  const parityCases = [
    {
      name: 'copenhagen_pre1960_apartment_multi_hazard',
      input: {
        catalogItemId: 'parity-bath',
        scopeValue: 7,
        workMode: 'project' as const,
        propertyAgeYear: 1938,
        buildingType: 'apartment' as const,
        workScopeType: 'wetroom_kitchen' as const,
        includesMep: true,
        activeRiskKeys: ['lead', 'pcb', 'pah', 'apartment_structural_wall', 'cast_iron_risers'],
        recommendedContingencyPct: 0.10,
        access: {
          municipality: 'København',
          parkingZone: 'blue' as const,
          streetOccupancyM2: 15,
          streetOccupancyDays: 20,
          requiresBuildingPermit: true,
          requiresContainer: true,
          stairWidthCm: 80,
          hasElevator: false,
          floorNumber: 3,
          estimatedWasteKg: 1001,
        },
      },
    },
    {
      name: 'frederiksberg_1985_service_mode_adopted',
      input: {
        catalogItemId: 'parity-bath',
        scopeValue: 5,
        workMode: 'service' as const,
        propertyAgeYear: 1985,
        buildingType: 'villa' as const,
        workScopeType: 'wetroom_kitchen' as const,
        activeRiskKeys: ['hidden_moisture_rot', 'cloth_wiring'],
        access: {
          municipality: 'Frederiksberg',
          streetOccupancyM2: 20,
          streetOccupancyDays: 10,
          requiresBuildingPermit: true,
          buildingPermitHoursEstimate: 5,
          requiresScaffolding: true,
          scaffoldingKind: 'facade' as const,
          scaffoldingAreaM2: 40,
          scaffoldingDays: 10,
        },
        adoptRecommendedContingency: true,
        adoptPreInspectionPackage: false,
      },
    },
    {
      name: 'unsupported_city_unknown_age_legacy_fallback',
      input: {
        catalogItemId: 'parity-bath',
        scopeValue: 6,
        activeRiskKeys: ['asbestos', 'sewer_subslab'],
        access: {
          municipality: 'Aarhus',
          streetOccupancyM2: 15,
          streetOccupancyDays: 10,
        },
      },
    },
  ];

  const tsOutputs = parityCases.map((c) => ({
    name: c.name,
    result: computeUnitEconomicsQuote(parityLedger, c.input),
  }));

  const agentWorkerDir = fileURLToPath(new URL('../../agent-worker', import.meta.url));
  const pythonBin = `${agentWorkerDir}/.venv/bin/python`;
  const pyScript = `
import json, sys
from agents.unit_economics import compute_unit_economics_quote
payload = json.load(sys.stdin)
ledger = payload["ledger"]
out = []
for c in payload["cases"]:
    inp = c["input"]
    acc = inp.get("access")
    q = compute_unit_economics_quote(
        ledger,
        catalog_item_id=inp["catalogItemId"],
        scope_value=inp.get("scopeValue"),
        roundtrip_km=inp.get("roundtripKm"),
        is_emergency=bool(inp.get("isEmergency", False)),
        complexity_factor=inp.get("complexityFactor"),
        active_risk_keys=inp.get("activeRiskKeys"),
        recommended_contingency_pct=inp.get("recommendedContingencyPct"),
        work_mode=inp.get("workMode"),
        property_age_year=inp.get("propertyAgeYear"),
        property_era=inp.get("propertyEra"),
        building_type=inp.get("buildingType"),
        work_scope_type=inp.get("workScopeType"),
        includes_mep=inp.get("includesMep"),
        access=acc,
        adopt_recommended_contingency=bool(inp.get("adoptRecommendedContingency", False)),
        adopt_pre_inspection_package=bool(inp.get("adoptPreInspectionPackage", False)),
    )
    out.append({"name": c["name"], "result": q.to_canonical_dict()})
print(json.dumps(out))
`;
  const pyStdout = execFileSync(pythonBin, ['-c', pyScript], {
    cwd: agentWorkerDir,
    input: JSON.stringify({ ledger: parityLedger, cases: parityCases }),
    encoding: 'utf8',
  });
  const pyOutputs = JSON.parse(pyStdout) as Array<{ name: string; result: unknown }>;

  assert.equal(pyOutputs.length, tsOutputs.length);
  for (let i = 0; i < tsOutputs.length; i += 1) {
    assert.deepEqual(
      tsOutputs[i].result,
      pyOutputs[i].result,
      `TS/Python parity mismatch on fixture "${tsOutputs[i].name}"`,
    );
  }
});

test('Video upload magic-byte detector validates MP4, MOV, WebM and blocks spoofing', () => {
  const mp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.deepEqual(validateMediaMagicBytes(mp4), {
    valid: true,
    ext: 'mp4',
    mime: 'video/mp4',
    mediaKind: 'video',
  });

  const mov = Buffer.from([0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]);
  assert.equal(validateMediaMagicBytes(mov).ext, 'mov');
  assert.equal(validateMediaMagicBytes(mov).mediaKind, 'video');

  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f]);
  assert.equal(validateMediaMagicBytes(webm).mime, 'video/webm');

  const html = Buffer.from('<html><script>alert(1)</script></html>');
  assert.equal(validateMediaMagicBytes(html).valid, false);
});

test('Kimi K3.1 Pro prompt & multimodal video parts never delegate krone pricing', () => {
  const prompt = buildKimiInspectionSystemPrompt(['proj-bath', 'proj-roof']);
  assert.match(prompt, /NEVER invent or output DKK prices/i);
  assert.match(prompt, /hidden_moisture_rot/);

  const parts = buildKimiMediaContentParts({
    mediaKind: 'video',
    mimeType: 'video/mp4',
    base64Data: 'AAAA',
    description: 'Fugt ved gulvafløb',
  });
  assert.equal(parts.length, 2);
  assert.equal(parts[1].type, 'video_url');
});

test('Live PostgreSQL Dansk Byg ledger computes realistic 2025-2026 Storkøbenhavn quotes across all 8 services', async () => {
  const ledger = await loadTenantCostLedger('11111111-1111-4111-8111-111111111111');
  assert.ok(ledger, 'Dansk Byg ledger must exist after migration 0027');

  const bath6 = computeUnitEconomicsQuote(ledger, { catalogItemId: 'proj-bath', scopeValue: 6 });
  assert.ok(bath6.economics.sellPriceIncVatMinDkk >= 200_000 && bath6.economics.sellPriceIncVatMaxDkk <= 330_000);
  assert.ok(bath6.duration.calendarDaysMin >= 15);
  assert.equal(bath6.structuredLedger?.reconciliation.reconciliationCheckPassed, true);

  const roof120 = computeUnitEconomicsQuote(ledger, { catalogItemId: 'proj-roof', scopeValue: 120 });
  assert.ok(roof120.economics.sellPriceIncVatMinDkk >= 230_000 && roof120.economics.sellPriceIncVatMaxDkk <= 400_000);

  const ext35 = computeUnitEconomicsQuote(ledger, { catalogItemId: 'proj-extension', scopeValue: 35 });
  assert.ok(ext35.economics.sellPriceIncVatMinDkk >= 800_000 && ext35.economics.sellPriceIncVatMaxDkk <= 1_400_000);

  const urgent = computeUnitEconomicsQuote(ledger, { catalogItemId: 'callout-urgent', isEmergency: true });
  assert.ok(urgent.economics.sellPriceIncVatMinDkk >= 5_000 && urgent.economics.sellPriceIncVatMaxDkk <= 10_000);
  assert.equal(urgent.isEmergency, true);
});
