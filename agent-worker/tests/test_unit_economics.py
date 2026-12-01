"""Enterprise unit-economics and estimation extension tests for Python worker."""

from __future__ import annotations

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agents.estimation import calculate_estimate  # noqa: E402
from agents.unit_economics import (  # noqa: E402
    compute_municipal_access_allowances,
    compute_ok25_loaded_labor_rate,
    compute_unit_economics_quote,
    evaluate_hidden_defect_adders,
    resolve_contingency_policy,
    resolve_material_waste_factor,
)


LEDGER = {
    "profile": {
        "vat_rate": 0.25,
        "default_target_gross_margin": 0.30,
        "default_material_markup_pct": 0.15,
        "default_waste_factor_pct": 0.08,
        "default_subcontractor_markup_pct": 0.12,
        "overhead_allocation_pct": 0.05,
        "default_contingency_pct": 0.15,
        "uncertainty_band_pct": 0.10,
        "billable_hours_per_day": 6.5,
        "emergency_overtime_multiplier": 2.0,
    },
    "materials": [
        {"canonical_category": "bath_membrane", "net_unit_cost_dkk": 344.4, "default_waste_pct": 0.08},
        {"canonical_category": "bath_sanitary_vvs", "net_unit_cost_dkk": 17550, "default_waste_pct": 0.05},
    ],
    "labor_roles": [
        {"role_code": "murer_svend", "effective_billable_cost_per_hour_dkk": 484.29, "overtime_multiplier": 1.5},
        {"role_code": "tomrer_svend", "effective_billable_cost_per_hour_dkk": 467.31, "overtime_multiplier": 1.5},
    ],
    "fleet_profiles": [
        {"vehicle_class": "servicevogn_standard", "fixed_dispatch_fee_dkk": 200.0, "variable_dkk_per_km": 4.8},
    ],
    "subcontractors": [
        {"rate_code": "affald_container", "unit_cost_ex_vat_dkk": 3800.0},
    ],
    "templates": [
        {
            "id": "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
            "catalog_item_id": "proj-bath",
            "name": "Komplet Nyt Badeværelse",
            "pricing_unit": "m2",
            "default_scope_value": 6.0,
            "min_scope_value": 2.5,
            "max_scope_value": 45.0,
            "bom_material_rules": [
                {"canonical_category": "bath_sanitary_vvs", "qty_base": 1, "qty_per_unit": 0},
                {"canonical_category": "bath_membrane", "qty_base": 8, "qty_per_unit": 3.5},
            ],
            "labor_rules": [
                {"role_code": "murer_svend", "hours_base": 24, "hours_per_unit": 5.5, "crew_size": 1},
                {"role_code": "tomrer_svend", "hours_base": 12, "hours_per_unit": 1.5, "crew_size": 1},
            ],
            "fleet_rules": {"vehicle_class": "servicevogn_standard", "trips_base": 12, "trips_per_unit": 1, "default_roundtrip_km": 30},
            "subcontractor_rules": [{"rate_code": "affald_container", "qty_base": 1, "qty_per_unit": 0}],
            "curing_days_base": 10,
            "lead_time_days_base": 5,
            "risk_adders": [
                {"key": "hidden_moisture_rot", "label_da": "Skjult fugt bag fliser", "min_ex_vat_dkk": 18000, "max_ex_vat_dkk": 36000, "extra_days": 5},
            ],
            "min_charge_ex_vat_dkk": 125000.0,
            "target_gross_margin_override": 0.30,
        },
        {
            "id": "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb",
            "catalog_item_id": "callout-urgent",
            "name": "Akut Udrykning",
            "pricing_unit": "callout",
            "default_scope_value": 1.0,
            "min_scope_value": 1.0,
            "max_scope_value": 1.0,
            "bom_material_rules": [],
            "labor_rules": [
                {"role_code": "tomrer_svend", "hours_base": 2.0, "hours_per_unit": 0, "crew_size": 1, "overtime": True},
            ],
            "fleet_rules": {"vehicle_class": "servicevogn_standard", "trips_base": 1, "trips_per_unit": 0, "default_roundtrip_km": 40},
            "subcontractor_rules": [],
            "curing_days_base": 0,
            "lead_time_days_base": 0,
            "risk_adders": [],
            "emergency_supported": True,
            "min_charge_ex_vat_dkk": 3400.0,
            "target_gross_margin_override": 0.32,
        },
    ],
}


class UnitEconomicsTests(unittest.TestCase):
    def test_unit_economics_bathroom_computes_hours_days_and_contingencies(self):
        quote = compute_unit_economics_quote(
            LEDGER,
            catalog_item_id="proj-bath",
            scope_value=6.0,
            active_risk_keys=["hidden_moisture_rot"],
        )
        self.assertGreater(quote.min_inc_vat_dkk, 140000)
        self.assertGreater(quote.estimated_hours_max, quote.estimated_hours_min)
        self.assertGreaterEqual(quote.calendar_days_min, 15)
        self.assertEqual(quote.risk_factors[0]["triggeredByVideo"], True)
        self.assertGreater(quote.worst_case_max_dkk, quote.max_inc_vat_dkk)
        self.assertTrue(quote.structured_ledger["reconciliation"]["reconciliationCheckPassed"])

    def test_emergency_callout_applies_overtime_and_minimum(self):
        quote = compute_unit_economics_quote(LEDGER, catalog_item_id="callout-urgent", is_emergency=True)
        self.assertTrue(quote.is_emergency)
        self.assertGreaterEqual(quote.min_inc_vat_dkk, 3800)

    def test_hourly_and_callout_legacy_catalog_items_work(self):
        catalog = [
            {
                "id": "trade-01",
                "service": "Tømrer",
                "price_dkk": 625,
                "unit": "time (ekskl. moms)",
                "estimate_model": "per_hour",
                "estimate_min_dkk": 625,
                "estimate_max_dkk": 700,
                "vat_included": False,
            },
            {
                "id": "callout-urgent",
                "service": "Akut udrykning",
                "price_dkk": 4900,
                "unit": "udrykning inkl. moms",
                "estimate_model": "callout",
                "estimate_min_dkk": 4200,
                "estimate_max_dkk": 6800,
                "vat_included": True,
            },
        ]
        hourly = calculate_estimate(catalog, "trade-01", 4)
        self.assertEqual((hourly.minimum, hourly.maximum, hourly.vat_included), (2500, 2800, False))
        callout = calculate_estimate(catalog, "callout-urgent", None)
        self.assertEqual((callout.minimum, callout.maximum, callout.vat_included), (4200, 6800, True))

    def test_val_cost_001_ok25_burden_and_utilization_parity(self):
        di_proj = compute_ok25_loaded_labor_rate(base_hourly_wage_dkk=245, work_mode="project", trade_agreement="di_3f")
        di_serv = compute_ok25_loaded_labor_rate(base_hourly_wage_dkk=245, work_mode="service", trade_agreement="di_3f")
        maler = compute_ok25_loaded_labor_rate(base_hourly_wage_dkk=225, work_mode="service", trade_agreement="maler")
        vvs = compute_ok25_loaded_labor_rate(base_hourly_wage_dkk=275, work_mode="service", trade_agreement="vvs")
        el = compute_ok25_loaded_labor_rate(base_hourly_wage_dkk=265, work_mode="project", trade_agreement="elektriker")

        self.assertEqual(maler["directCompoundedBurdenPct"], 0.4076)
        self.assertEqual(di_proj["directCompoundedBurdenPct"], 0.411)
        self.assertEqual(vvs["directCompoundedBurdenPct"], 0.4143)
        self.assertEqual(el["directCompoundedBurdenPct"], 0.4148)
        self.assertEqual(di_serv["utilizationRate"], 0.70)
        self.assertEqual(di_proj["utilizationRate"], 0.82)
        self.assertGreater(di_serv["effectiveBillableCostPerHourDkk"], di_proj["effectiveBillableCostPerHourDkk"])
        for row in (di_proj, di_serv, maler, vvs, el):
            self.assertEqual(row["productiveHoursBase"], 1568)
            self.assertGreaterEqual(row["totalEmployerBurdenPct"], 0.499)
            self.assertLessEqual(row["totalEmployerBurdenPct"], 0.508)
        with self.assertRaises(ValueError):
            compute_ok25_loaded_labor_rate(base_hourly_wage_dkk=245, work_mode="service", utilization_rate=0.82)

    def test_val_cost_003_waste_and_gross_margin_formula(self):
        std = resolve_material_waste_factor(
            rule_waste_override=None,
            material_default_waste=None,
            profile={"default_waste_factor_pct": 0.08},
            is_tile=False,
        )
        tile = resolve_material_waste_factor(
            rule_waste_override=None,
            material_default_waste=None,
            profile={"default_waste_factor_pct": 0.08},
            is_tile=True,
        )
        self.assertEqual(std["wastePct"], 0.10)
        self.assertEqual(tile["wastePct"], 0.15)

        waste_ledger = {
            "profile": {
                "vat_rate": 0.25,
                "default_target_gross_margin": 0.30,
                "default_material_markup_pct": 0.0,
                "default_waste_factor_pct": 0.08,
                "default_subcontractor_markup_pct": 0.0,
                "overhead_allocation_pct": 0.0,
                "default_contingency_pct": 0.15,
                "uncertainty_band_pct": 0.10,
                "billable_hours_per_day": 6.5,
                "emergency_overtime_multiplier": 2.0,
            },
            "materials": [
                {"supplier_name": "Stark", "supplier_sku": "STD-1", "canonical_category": "lumber_beams", "name": "Spærtræ", "base_unit": "m", "net_unit_cost_dkk": 100, "default_waste_pct": None},
                {"supplier_name": "Stark", "supplier_sku": "TILE-1", "canonical_category": "bath_tiles", "name": "Gulvklinker", "base_unit": "m2", "net_unit_cost_dkk": 200, "default_waste_pct": None},
            ],
            "labor_roles": [
                {"role_code": "tomrer_svend", "role_name": "Tømrer", "effective_billable_cost_per_hour_dkk": 500, "overtime_multiplier": 1.5},
            ],
            "fleet_profiles": [
                {"vehicle_class": "van", "label": "Servicevogn", "fixed_dispatch_fee_dkk": 0, "variable_dkk_per_km": 0, "parking_toll_default_dkk": 0},
            ],
            "subcontractors": [],
            "templates": [
                {
                    "id": "cccccccc-cccc-4ccc-accc-cccccccccccc",
                    "catalog_item_id": "waste-margin-test",
                    "name": "Materiale & Margin Test",
                    "trade_type": "carpentry",
                    "pricing_unit": "m2",
                    "default_scope_value": 10,
                    "min_scope_value": 1,
                    "max_scope_value": 100,
                    "bom_material_rules": [
                        {"canonical_category": "lumber_beams", "qty_base": 0, "qty_per_unit": 1},
                        {"canonical_category": "bath_tiles", "qty_base": 0, "qty_per_unit": 1},
                    ],
                    "labor_rules": [{"role_code": "tomrer_svend", "hours_base": 0, "hours_per_unit": 1, "crew_size": 1}],
                    "fleet_rules": {"vehicle_class": "van", "trips_base": 1, "trips_per_unit": 0, "default_roundtrip_km": 0},
                    "subcontractor_rules": [],
                    "curing_days_base": 0,
                    "lead_time_days_base": 0,
                    "risk_adders": [],
                    "min_charge_ex_vat_dkk": 0,
                    "target_gross_margin_override": 0.30,
                }
            ],
        }
        q = compute_unit_economics_quote(waste_ledger, catalog_item_id="waste-margin-test", scope_value=10)
        self.assertEqual(q.costs_ex_vat_dkk["materials"], 3400.0)
        self.assertEqual(q.costs_ex_vat_dkk["labor"], 5000.0)
        self.assertEqual(q.total_cogs_ex_vat_dkk, 8400.0)
        self.assertEqual(q.sell_price_ex_vat_mid_dkk, 12000.0)
        self.assertEqual(q.mid_inc_vat_dkk, 15000)

    def test_val_cost_004_contingency_precedence(self):
        self.assertEqual(
            resolve_contingency_policy(property_age_year=2015, building_type="apartment", work_scope_type="cosmetic")["appliedContingencyPct"],
            0.10,
        )
        y2000_mep = resolve_contingency_policy(
            property_age_year=2000,
            building_type="villa",
            work_scope_type="cosmetic",
            includes_mep=True,
            model_recommended_pct=0.10,
        )
        self.assertEqual(y2000_mep["effectiveScopeType"], "mep")
        self.assertEqual(y2000_mep["appliedContingencyPct"], 0.20)
        self.assertTrue(y2000_mep["modelOverrideBlocked"])

        pre1960 = resolve_contingency_policy(
            property_age_year=1932,
            building_type="apartment",
            work_scope_type="wetroom_kitchen",
            model_recommended_pct=0.10,
        )
        self.assertEqual(pre1960["appliedContingencyPct"], 0.25)
        self.assertTrue(pre1960["modelOverrideBlocked"])

        unk = resolve_contingency_policy(
            property_age_year=None,
            property_era="unknown",
            work_scope_type="cosmetic",
            model_recommended_pct=0.10,
        )
        self.assertTrue(unk["isAgeUnknown"])
        self.assertGreaterEqual(unk["appliedContingencyPct"], 0.15)
        self.assertTrue(unk["modelOverrideBlocked"])

    def test_val_cost_005_and_006_municipal_and_all_nine_defects(self):
        cph = compute_municipal_access_allowances(
            access={"municipality": "København", "parking_zone": "red", "street_occupancy_m2": 15, "street_occupancy_days": 20, "requires_building_permit": True},
            site_days_min=5,
            site_days_max=6,
            billable_hours_per_day=8,
            vat_rate=0.25,
        )
        self.assertEqual(cph["streetOccupancyCostIncVatDkk"]["mid"], 147)
        self.assertEqual(cph["permitLeadDaysMin"], 10)
        self.assertEqual(cph["permitLeadDaysMax"], 15)

        frb = compute_municipal_access_allowances(
            access={"municipality": "Frederiksberg", "street_occupancy_m2": 15, "street_occupancy_days": 20, "requires_building_permit": True, "building_permit_hours_estimate": 6},
            site_days_min=5,
            site_days_max=6,
            billable_hours_per_day=8,
            vat_rate=0.25,
        )
        self.assertEqual(frb["streetOccupancyCostIncVatDkk"]["mid"], 1500)
        self.assertEqual(frb["municipalPermitFeeIncVatDkk"]["mid"], 6 * 1411)

        unsup = compute_municipal_access_allowances(
            access={"municipality": "Aarhus", "street_occupancy_m2": 15, "street_occupancy_days": 20},
            site_days_min=5,
            site_days_max=6,
            billable_hours_per_day=8,
            vat_rate=0.25,
        )
        self.assertEqual(unsup["status"], "unsupported_municipality")
        self.assertTrue(unsup["requiresManualLookup"])
        self.assertIsNone(unsup["streetOccupancyCostIncVatDkk"])

        mixed = evaluate_hidden_defect_adders(
            active_risk_keys=["lead", "pcb", "pah", "asbestos", "structural_dry_rot", "uneven_joists", "apartment_structural_wall", "cast_iron_risers", "cloth_wiring", "sewer_subslab"],
            building_type="apartment",
            municipality_canonical="kobenhavn",
            template_risk_adders=[],
            vat_multiplier=1.25,
        )
        self.assertEqual(len(mixed["assessments"]), 10)
        self.assertTrue(mixed["hazmat_screening_triggered"])

    def test_val_cost_007_and_verify_002_parity_oracle(self):
        parity_ledger = {
            "profile": {
                "vat_rate": 0.25,
                "default_target_gross_margin": 0.30,
                "default_material_markup_pct": 0.15,
                "default_waste_factor_pct": 0.08,
                "default_subcontractor_markup_pct": 0.12,
                "overhead_allocation_pct": 0.05,
                "default_contingency_pct": 0.15,
                "uncertainty_band_pct": 0.10,
                "billable_hours_per_day": 6.5,
                "emergency_overtime_multiplier": 2.0,
            },
            "materials": [
                {"supplier_name": "Stark", "supplier_sku": "STK-TR", "canonical_category": "lumber_beams", "name": "Konstruktionstræ", "base_unit": "m", "net_unit_cost_dkk": 120, "default_waste_pct": None},
                {"supplier_name": "Stark", "supplier_sku": "STK-FL", "canonical_category": "bath_tiles", "name": "Vægklinker", "base_unit": "m2", "net_unit_cost_dkk": 310, "default_waste_pct": None},
            ],
            "labor_roles": [
                {"role_code": "murer_svend", "role_name": "Murer Svend", "base_hourly_wage_dkk": 255, "trade_agreement": "di_3f", "effective_billable_cost_per_hour_dkk": 484.29, "overtime_multiplier": 1.5, "prefer_ok25_decomposition": True},
                {"role_code": "vvs_autoriseret", "role_name": "Autoriseret VVS", "base_hourly_wage_dkk": 275, "trade_agreement": "vvs", "effective_billable_cost_per_hour_dkk": 520, "overtime_multiplier": 1.75, "prefer_ok25_decomposition": True},
            ],
            "fleet_profiles": [
                {"vehicle_class": "servicevogn_standard", "label": "Servicevogn 3,5t", "fixed_dispatch_fee_dkk": 200, "variable_dkk_per_km": 4.8, "parking_toll_default_dkk": 0},
            ],
            "subcontractors": [
                {"rate_code": "affald_container", "label": "Affaldscontainer", "unit": "fixed", "unit_cost_ex_vat_dkk": 3800, "markup_pct_override": None},
            ],
            "templates": [
                {
                    "id": "dddddddd-dddd-4ddd-addd-dddddddddddd",
                    "catalog_item_id": "parity-bath",
                    "name": "Paritets Badeværelse",
                    "trade_type": "bathroom",
                    "pricing_unit": "m2",
                    "default_scope_value": 6,
                    "min_scope_value": 2,
                    "max_scope_value": 40,
                    "bom_material_rules": [
                        {"canonical_category": "lumber_beams", "qty_base": 4, "qty_per_unit": 1},
                        {"canonical_category": "bath_tiles", "qty_base": 4, "qty_per_unit": 3},
                    ],
                    "labor_rules": [
                        {"role_code": "murer_svend", "hours_base": 20, "hours_per_unit": 5, "crew_size": 1},
                        {"role_code": "vvs_autoriseret", "hours_base": 10, "hours_per_unit": 1.5, "crew_size": 1},
                    ],
                    "fleet_rules": {"vehicle_class": "servicevogn_standard", "trips_base": 8, "trips_per_unit": 1, "default_roundtrip_km": 30},
                    "subcontractor_rules": [{"rate_code": "affald_container", "qty_base": 1, "qty_per_unit": 0}],
                    "curing_days_base": 10,
                    "lead_time_days_base": 5,
                    "inclusions_da": "Standard renovering.",
                    "exclusions_da": "Skjulte rør.",
                    "risk_adders": [
                        {"key": "hidden_moisture_rot", "label_da": "Skjult fugt", "min_ex_vat_dkk": 18000, "max_ex_vat_dkk": 36000, "extra_days": 5},
                    ],
                    "emergency_supported": False,
                    "min_charge_ex_vat_dkk": 95000,
                    "target_gross_margin_override": 0.30,
                }
            ],
        }
        q = compute_unit_economics_quote(
            parity_ledger,
            catalog_item_id="parity-bath",
            scope_value=7,
            work_mode="project",
            property_age_year=1938,
            building_type="apartment",
            work_scope_type="wetroom_kitchen",
            includes_mep=True,
            active_risk_keys=["lead", "pcb", "pah", "apartment_structural_wall", "cast_iron_risers"],
            recommended_contingency_pct=0.10,
            access={
                "municipality": "København",
                "parkingZone": "blue",
                "streetOccupancyM2": 15,
                "streetOccupancyDays": 20,
                "requiresBuildingPermit": True,
                "requiresContainer": True,
                "stairWidthCm": 80,
                "hasElevator": False,
                "floorNumber": 3,
                "estimatedWasteKg": 1001,
            },
        )
        rec = q.structured_ledger["reconciliation"]
        self.assertTrue(rec["reconciliationCheckPassed"])
        self.assertEqual(rec["adoptedReservesIncVatDkk"]["mid"], 0)
        self.assertEqual(
            rec["bindingTotalIncVatDkk"]["mid"],
            rec["baseRenovationIncVatDkk"]["mid"] + rec["triggeredComplianceAndLogisticsIncVatDkk"]["mid"],
        )
        # Anti-double-count check: container already in base template, env screening only once
        sec2_codes = [it["code"] for it in q.structured_ledger["triggeredComplianceAndLogistics"]["items"]]
        self.assertEqual(sec2_codes.count("env_hazmat_screening"), 1)
        self.assertNotIn("access_container", sec2_codes)
        # Safety gates: 80cm stair + >1t waste sorting + apartment structural wall
        gate_codes = {g["code"] for g in q.safety_gates}
        self.assertIn("NARROW_STAIR_MANUAL_HAUL_BLOCKED", gate_codes)
        self.assertIn("WASTE_SORTING_OVER_1T_MANDATORY", gate_codes)
        self.assertIn("APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED", gate_codes)

    def test_quoting_audit_regressions_nan_band_missing_refs_and_dry_rot_dedup(self):
        # 1. NaN/Inf scope, complexity, and roundtrip_km fall back safely instead of maxing out
        q_nan = compute_unit_economics_quote(
            LEDGER,
            catalog_item_id="proj-bath",
            scope_value=float("nan"),
            complexity_factor=float("nan"),
            roundtrip_km=float("nan"),
        )
        self.assertEqual(q_nan.scope_value, 6.0)
        self.assertEqual(q_nan.roundtrip_km, 30.0)
        self.assertTrue(q_nan.min_inc_vat_dkk <= q_nan.mid_inc_vat_dkk <= q_nan.max_inc_vat_dkk)

        # 2. Negative uncertainty_band_pct and zero billable_hours_per_day cannot invert range or divide by zero
        bad_profile_ledger = {
            **LEDGER,
            "profile": {
                **LEDGER["profile"],
                "uncertainty_band_pct": -0.15,
                "billable_hours_per_day": 0,
            },
        }
        q_bad = compute_unit_economics_quote(bad_profile_ledger, catalog_item_id="proj-bath", scope_value=6.0)
        self.assertLessEqual(q_bad.min_inc_vat_dkk, q_bad.mid_inc_vat_dkk)
        self.assertLessEqual(q_bad.mid_inc_vat_dkk, q_bad.max_inc_vat_dkk)
        self.assertGreaterEqual(q_bad.calendar_days_min, 1)

        # 3. Missing required material/labor reference raises ValueError instead of silent underquoting
        no_mat_ledger = {**LEDGER, "materials": []}
        with self.assertRaises(ValueError):
            compute_unit_economics_quote(no_mat_ledger, catalog_item_id="proj-bath", scope_value=6.0)

        no_labor_ledger = {**LEDGER, "labor_roles": []}
        with self.assertRaises(ValueError):
            compute_unit_economics_quote(no_labor_ledger, catalog_item_id="proj-bath", scope_value=6.0)

        # 4. Tier 1 structural_dry_rot suppresses generic hidden_moisture_rot (no double-counting)
        #    and worst_case_max_dkk includes BOTH section 2 defects and contingency reserve
        q_rot = compute_unit_economics_quote(
            LEDGER,
            catalog_item_id="proj-bath",
            scope_value=6.0,
            active_risk_keys=["hidden_moisture_rot", "structural_dry_rot"],
        )
        sec2_codes = [it["code"] for it in q_rot.structured_ledger["triggeredComplianceAndLogistics"]["items"]]
        self.assertIn("defect_structural_dry_rot", sec2_codes)
        self.assertNotIn("risk_hidden_moisture_rot", sec2_codes)
        sec2_max = q_rot.structured_ledger["triggeredComplianceAndLogistics"]["incVatDkk"]["max"]
        self.assertEqual(q_rot.worst_case_max_dkk, q_rot.max_inc_vat_dkk + sec2_max + q_rot.contingency_max_dkk)

    def test_finish_tier_and_customer_supplied_materials(self):
        q_std = compute_unit_economics_quote(LEDGER, catalog_item_id="proj-bath", scope_value=6.0)
        q_budget = compute_unit_economics_quote(
            LEDGER, catalog_item_id="proj-bath", scope_value=6.0, finish_tier="budget"
        )
        q_premium = compute_unit_economics_quote(
            LEDGER, catalog_item_id="proj-bath", scope_value=6.0, finish_tier="premium"
        )
        q_cust = compute_unit_economics_quote(
            LEDGER, catalog_item_id="proj-bath", scope_value=6.0, materials_supplied_by="customer"
        )
        self.assertAlmostEqual(
            q_budget.costs_ex_vat_dkk["materials"],
            round(q_std.costs_ex_vat_dkk["materials"] * 0.80, 2),
            places=1,
        )
        self.assertAlmostEqual(
            q_premium.costs_ex_vat_dkk["materials"],
            round(q_std.costs_ex_vat_dkk["materials"] * 1.35, 2),
            places=1,
        )
        self.assertEqual(q_cust.costs_ex_vat_dkk["materials"], 0.0)
        self.assertEqual(q_cust.costs_ex_vat_dkk["labor"], q_std.costs_ex_vat_dkk["labor"])

    def test_dawa_address_enrichment_normalizes_municipality_and_floor(self):
        from services.dawa import normalize_dawa_address_payload, parse_danish_floor

        self.assertEqual(parse_danish_floor("st"), 0)
        self.assertEqual(parse_danish_floor("kl"), 0)
        self.assertEqual(parse_danish_floor("3"), 3)
        self.assertIsNone(parse_danish_floor(""))

        enriched = normalize_dawa_address_payload({
            "adressebetegnelse": "Bredgade 45, 3. th, 1260 København K",
            "etage": "3",
            "dør": "th",
            "adgangsadresse": {
                "kommune": {"navn": "København"},
                "postnummer": {"nr": "1260", "navn": "København K"},
            },
        })
        self.assertIsNotNone(enriched)
        self.assertEqual(enriched["municipality"], "København")
        self.assertEqual(enriched["floor_number"], 3)
        self.assertEqual(enriched["building_type_hint"], "apartment")


if __name__ == "__main__":
    unittest.main()
