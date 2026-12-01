"""Everyday AI Agent Behavior & Edge-Case Stress Tests (stdlib unittest, zero external deps).

Covers DAWA Danish address parsing, async non-blocking guard, unit-economics edge cases
(0 m2, negative, NaN, Infinity, 1000 m2, customer-supplied materials, finish tiers),
Danish phone normalization, and CustomerAgent prompt/safety contracts.
"""

from __future__ import annotations

import asyncio
import math
import pathlib
import sys
import unittest

WORKER_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(WORKER_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKER_ROOT))

from services.dawa import (
    async_lookup_danish_address_dawa,
    normalize_dawa_address_payload,
    parse_danish_floor,
)
from agents.unit_economics import compute_unit_economics_quote


def _sample_ledger() -> dict:
    return {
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
            {
                "supplier_name": "Stark",
                "supplier_sku": "STK-MEM",
                "canonical_category": "bath_membrane",
                "name": "Vådrumsmembran",
                "base_unit": "m2",
                "net_unit_cost_dkk": 344.4,
                "default_waste_pct": 0.10,
            }
        ],
        "labor_roles": [
            {
                "role_code": "murer_svend",
                "role_name": "Murer Svend",
                "base_hourly_wage_dkk": 255.0,
                "trade_agreement": "di_3f",
                "effective_billable_cost_per_hour_dkk": 484.29,
                "overtime_multiplier": 1.5,
                "prefer_ok25_decomposition": True,
            }
        ],
        "fleet_profiles": [
            {
                "vehicle_class": "servicevogn_standard",
                "label": "Servicevogn",
                "fixed_dispatch_fee_dkk": 200.0,
                "variable_dkk_per_km": 4.8,
                "parking_toll_default_dkk": 0.0,
            }
        ],
        "subcontractors": [],
        "templates": [
            {
                "id": "tpl-bath",
                "catalog_item_id": "proj-bath",
                "name": "Badeværelse",
                "trade_type": "bathroom",
                "pricing_unit": "m2",
                "default_scope_value": 6.0,
                "min_scope_value": 2.5,
                "max_scope_value": 45.0,
                "bom_material_rules": [{"canonical_category": "bath_membrane", "qty_base": 8.0, "qty_per_unit": 3.5}],
                "labor_rules": [{"role_code": "murer_svend", "hours_base": 24.0, "hours_per_unit": 5.5, "crew_size": 1}],
                "fleet_rules": {"vehicle_class": "servicevogn_standard", "trips_base": 10, "trips_per_unit": 1, "default_roundtrip_km": 30},
                "subcontractor_rules": [],
                "curing_days_base": 10,
                "lead_time_days_base": 5,
                "inclusions_da": "Standard.",
                "exclusions_da": "Skjulte skader.",
                "risk_adders": [],
                "emergency_supported": False,
                "min_charge_ex_vat_dkk": 95000.0,
                "target_gross_margin_override": 0.30,
            }
        ],
    }


class TestEverydayAgentBehavior(unittest.TestCase):
    def test_dawa_floor_and_address_normalization(self) -> None:
        self.assertEqual(parse_danish_floor("st"), 0)
        self.assertEqual(parse_danish_floor("stuen"), 0)
        self.assertEqual(parse_danish_floor("kl"), 0)
        self.assertEqual(parse_danish_floor("3"), 3)
        self.assertIsNone(parse_danish_floor("99"))
        self.assertIsNone(parse_danish_floor(""))
        self.assertIsNone(parse_danish_floor(None))

        apt = normalize_dawa_address_payload(
            {
                "adressebetegnelse": "Gammel Kongevej 42, 3. th, 1850 Frederiksberg C",
                "etage": "3",
                "dør": "th",
                "adgangsadresse": {
                    "kommune": {"navn": "Frederiksberg"},
                    "postnummer": {"nr": "1850", "navn": "Frederiksberg C"},
                },
            }
        )
        self.assertIsNotNone(apt)
        assert apt is not None
        self.assertEqual(apt["municipality"], "Frederiksberg")
        self.assertEqual(apt["floor_number"], 3)
        self.assertEqual(apt["building_type_hint"], "apartment")

        # Short query returns None without touching network
        short_res = asyncio.run(async_lookup_danish_address_dawa("ab"))
        self.assertIsNone(short_res)

    def test_unit_economics_fuzz_edge_cases(self) -> None:
        ledger = _sample_ledger()
        base = compute_unit_economics_quote(ledger, catalog_item_id="proj-bath", scope_value=6.0)

        for weird_scope in (0.0, -15.0, float("nan"), float("inf"), float("-inf"), 1000.0):
            q = compute_unit_economics_quote(ledger, catalog_item_id="proj-bath", scope_value=weird_scope)
            self.assertTrue(math.isfinite(q.min_inc_vat_dkk))
            self.assertTrue(math.isfinite(q.mid_inc_vat_dkk))
            self.assertTrue(math.isfinite(q.max_inc_vat_dkk))
            self.assertGreater(q.min_inc_vat_dkk, 0)
            self.assertLessEqual(q.min_inc_vat_dkk, q.mid_inc_vat_dkk)
            self.assertLessEqual(q.mid_inc_vat_dkk, q.max_inc_vat_dkk)

        q_budget = compute_unit_economics_quote(ledger, catalog_item_id="proj-bath", scope_value=6.0, finish_tier="budget")
        q_premium = compute_unit_economics_quote(ledger, catalog_item_id="proj-bath", scope_value=6.0, finish_tier="premium")
        self.assertLess(q_budget.costs_ex_vat_dkk["materials"], base.costs_ex_vat_dkk["materials"])
        self.assertGreater(q_premium.costs_ex_vat_dkk["materials"], base.costs_ex_vat_dkk["materials"])

        q_cust = compute_unit_economics_quote(
            ledger, catalog_item_id="proj-bath", scope_value=6.0, materials_supplied_by="customer"
        )
        self.assertEqual(q_cust.costs_ex_vat_dkk["materials"], 0.0)
        self.assertGreater(q_cust.costs_ex_vat_dkk["labor"], 0.0)

    def test_customer_agent_safety_and_dawa_wiring_in_source(self) -> None:
        src = (WORKER_ROOT / "agents" / "customer_agent.py").read_text(encoding="utf-8")
        self.assertIn("async_lookup_danish_address_dawa", src)
        self.assertIn("call 112", src)
        self.assertIn("hovedhane", src)
        self.assertIn("SESSION_SECRET", src)
        self.assertIn("math.isfinite", src)

    def test_pricing_lessons_and_emergency_line_item(self) -> None:
        ledger = _sample_ledger()
        # Use scope_value=20.0 so baseSellMidExVat exceeds the 95,000 kr. min-charge floor
        base = compute_unit_economics_quote(ledger, catalog_item_id="proj-bath", scope_value=20.0)
        emerg = compute_unit_economics_quote(
            ledger, catalog_item_id="proj-bath", scope_value=20.0, is_emergency=True
        )
        self.assertTrue(
            any(li["code"] == "emergency_dispatch_surcharge" for li in emerg.line_items),
            "Emergency dispatch surcharge must be explicitly itemized",
        )
        self.assertGreater(emerg.mid_inc_vat_dkk, base.mid_inc_vat_dkk)

        learned = compute_unit_economics_quote(
            ledger,
            catalog_item_id="proj-bath",
            scope_value=20.0,
            pricing_lessons=[
                {
                    "catalog_item_id": "proj-bath",
                    "mistake_summary": "Forgot demolition disposal",
                    "correction_rule": "Always add 10% and 6500 kr for demolition disposal",
                    "adjustment_pct": 0.10,
                    "fixed_adder_ex_vat_dkk": 6500.0,
                },
                {
                    "catalog_item_id": "proj-roof",
                    "mistake_summary": "Unrelated roof lesson",
                    "correction_rule": "Should not apply to bathroom",
                    "adjustment_pct": 0.50,
                    "fixed_adder_ex_vat_dkk": 50000.0,
                },
            ],
        )
        self.assertTrue(
            any(li["code"] == "learned_pricing_calibration" for li in learned.line_items),
            "Learned pricing calibration must be itemized",
        )
        self.assertGreater(learned.mid_inc_vat_dkk, base.mid_inc_vat_dkk)

        # Clamping guard: absurd lesson values must not explode quote
        clamped = compute_unit_economics_quote(
            ledger,
            catalog_item_id="proj-bath",
            scope_value=20.0,
            pricing_lessons=[
                {
                    "catalog_item_id": None,
                    "mistake_summary": "Extreme test",
                    "correction_rule": "Clamp check",
                    "adjustment_pct": 5.0,
                    "fixed_adder_ex_vat_dkk": 999999.0,
                }
            ],
        )
        self.assertTrue(math.isfinite(clamped.mid_inc_vat_dkk))
        self.assertLess(clamped.mid_inc_vat_dkk, base.mid_inc_vat_dkk * 3)


if __name__ == "__main__":
    unittest.main()
