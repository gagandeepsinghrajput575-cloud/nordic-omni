"""Estimate idempotency and catalog-only pricing for the voice receptionist.

The same pricing question asked twice in one call must not write a second
project_estimates row, a changed scope must still create one, and DKK figures
from knowledge prose must never reach the estimate.
"""

from __future__ import annotations

import pathlib
import sys
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agents.customer_agent import CustomerAgent, build_prompt  # noqa: E402


TENANT = {
    "id": "11111111-1111-4111-8111-111111111111",
    "name": "Dansk Byg",
    "slug": "dansk-byg",
    "default_language": "da-DK",
    "customer_system_prompt": "Du er receptionist.",
    "pricing_catalog": [{
        "id": "proj-bath",
        "service": "Komplet Nyt Badeværelse",
        "price_dkk": 115000,
        "unit": "vejledende overslag (typisk 95.000 - 165.000 kr.)",
    }],
    "business_hours": {},
    "escalation_policy": {},
}
CONTACT = {"id": "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", "preferred_language": "da"}


class FakeDB:
    """In-memory DB boundary: no pool, so only the in-process cache is exercised."""

    def __init__(self):
        self.estimates: list[dict] = []
        self.call_logs: list[dict] = []

    async def ensure_call_log(self, **kwargs):
        self.call_logs.append(kwargs)
        return "99999999-9999-4999-8999-999999999999"

    async def record_project_estimate(self, **kwargs):
        self.estimates.append(kwargs)


class EstimateIdempotencyTests(unittest.IsolatedAsyncioTestCase):
    def make_agent(self, knowledge: str = "") -> tuple[CustomerAgent, FakeDB]:
        db = FakeDB()
        agent = CustomerAgent(
            tenant=TENANT,
            contact=CONTACT,
            db=db,
            room_name="dansk-byg_call_contact_attempt",
            knowledge=knowledge,
        )
        return agent, db

    async def test_identical_re_ask_writes_one_estimate(self):
        agent, db = self.make_agent()
        args = dict(
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 kvadratmeter i rækkehus",
            square_meters=8,
            followup_notes="Ønsker besigtigelse",
        )
        first = await agent.record_project_estimate(None, **args)
        second = await agent.record_project_estimate(None, **args)
        third = await agent.record_project_estimate(None, **args)

        self.assertEqual(len(db.estimates), 1)
        self.assertEqual(second, first)
        self.assertEqual(third, first)

    async def test_re_ask_with_different_case_and_punctuation_is_reused(self):
        agent, db = self.make_agent()
        first = await agent.record_project_estimate(
            None,
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 kvadratmeter i rækkehus",
            square_meters=8,
            followup_notes="",
        )
        second = await agent.record_project_estimate(
            None,
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 KVADRATMETER i rækkehus!",
            square_meters=8,
            followup_notes="",
        )
        self.assertEqual(len(db.estimates), 1)
        self.assertEqual(second, first)

    async def test_changed_scope_creates_a_new_estimate(self):
        agent, db = self.make_agent()
        await agent.record_project_estimate(
            None,
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 kvadratmeter i rækkehus",
            square_meters=8,
            followup_notes="",
        )
        await agent.record_project_estimate(
            None,
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="12 kvadratmeter i rækkehus",
            square_meters=12,
            followup_notes="",
        )
        self.assertEqual(len(db.estimates), 2)

    async def test_reuse_window_expires(self):
        agent, db = self.make_agent()
        args = dict(
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 kvadratmeter i rækkehus",
            square_meters=8,
            followup_notes="",
        )
        await agent.record_project_estimate(None, **args)
        key = agent._estimate_ask_key(
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 kvadratmeter i rækkehus",
            square_meters=8,
            hours=None,
        )
        agent._estimate_ask_cache[key] = (
            time.monotonic() - agent.ESTIMATE_REUSE_WINDOW_SECONDS - 1,
            agent._estimate_ask_cache[key][1],
        )
        await agent.record_project_estimate(None, **args)
        self.assertEqual(len(db.estimates), 2)

    async def test_knowledge_prose_dkk_never_reaches_the_estimate(self):
        agent, db = self.make_agent(
            knowledge="Badeværelse: typisk 241.000-477.000 kr. ifølge vores FAQ."
        )
        reply = await agent.record_project_estimate(
            None,
            catalog_item_id="proj-bath",
            project_type="Badeværelse",
            scope_details="8 kvadratmeter i rækkehus",
            square_meters=8,
            followup_notes="",
        )
        self.assertEqual(len(db.estimates), 1)
        self.assertEqual(db.estimates[0]["estimated_min_dkk"], 95000)
        self.assertEqual(db.estimates[0]["estimated_max_dkk"], 165000)
        self.assertIn("95.000", reply)
        self.assertNotIn("241", reply)
        self.assertNotIn("477", reply)

    def test_prompt_forbids_prices_from_knowledge_prose(self):
        instructions = build_prompt(TENANT, CONTACT, "FAQ: bad 241.000 kr.", [])
        self.assertIn("Quote prices only from the list above", instructions)
        self.assertIn("Never write a DKK figure yourself", instructions)


if __name__ == "__main__":
    unittest.main()
