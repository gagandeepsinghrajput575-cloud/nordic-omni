"""The spoken price refusal stays short, plain and owner-named.

Regression guard for the receptionist answering a pricing question with a
long legal speech. The legal honesty stays in the recorded indication and in
internal guidance, but the refusal itself is at most two short sentences:
what it cannot do -> what it can do -> who gives the final price.
"""

from __future__ import annotations

import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agents.customer_agent import SKABELON_A_HEADING_DA, build_prompt  # noqa: E402

CONTACT = {
    "full_name": "Morten Bondo",
    "shared_memory_summary": "",
    "pipeline_stage": "new_lead",
    "preferred_language": "da",
}


def tenant(owner_name: str = "Morten Bondo") -> dict:
    return {
        "id": "t1",
        "name": "Københavns VVS",
        "owner_name": owner_name,
        "default_language": "da-DK",
        "active_broadcast_message": None,
        "customer_system_prompt": "Du er receptionist.",
        "greeting_script": None,
        "business_hours": {},
        "pricing_catalog": [
            {"id": "tap", "service": "Udskiftning af blandingsbatteri", "price_dkk": 1250, "unit": "fixed"},
        ],
        "escalation_policy": {},
    }


def count_sentences(text: str) -> int:
    """Count spoken sentences, ignoring empty fragments."""
    return len([part for part in re.split(r"(?<=[.!?])\s+", text.strip()) if part.strip()])


class TestPriceRefusalBrevity(unittest.TestCase):
    def setUp(self) -> None:
        self.prompt = build_prompt(tenant(), CONTACT, "")

    def test_length_rule_is_in_the_prompt(self):
        self.assertIn("LENGTH RULE WHEN YOU DECLINE TO PRICE", self.prompt)
        self.assertIn("at most 2 short sentences", self.prompt)
        self.assertIn("what you cannot do", self.prompt)
        self.assertIn("who gives the final price", self.prompt)
        self.assertIn("PRICE REFUSAL LENGTH", self.prompt)

    def test_sample_refusals_are_at_most_two_sentences(self):
        danish = re.search(r'- Danish: "(Jeg kan ikke give dig et endeligt[^"]+)"', self.prompt)
        english = re.search(r'- English: "(I can\'t give you a final quote[^"]+)"', self.prompt)
        self.assertIsNotNone(danish, "Danish refusal example missing")
        self.assertIsNotNone(english, "English refusal example missing")
        self.assertLessEqual(count_sentences(danish.group(1)), 2, danish.group(1))
        self.assertLessEqual(count_sentences(english.group(1)), 2, english.group(1))

    def test_owner_name_is_interpolated_not_hardcoded(self):
        prompt = build_prompt(tenant("Mette Solberg"), CONTACT, "")
        self.assertIn("Den endelige pris skal Mette Solberg give dig.", prompt)
        self.assertIn("Mette Solberg has to give you the final price.", prompt)
        danish = re.search(r'- Danish: "(Jeg kan ikke give dig et endeligt[^"]+)"', prompt)
        self.assertIsNotNone(danish)
        self.assertNotIn("Morten", danish.group(1))

    def test_legal_honesty_moves_to_internal_guidance(self):
        self.assertIn("DO NOT READ THIS ALOUD", self.prompt)
        self.assertIn("No legal lecture", self.prompt)
        self.assertIn("incl. 25 % moms once", self.prompt)
        self.assertIn(SKABELON_A_HEADING_DA, self.prompt)
        self.assertIn("aftalelovens § 9", self.prompt)


if __name__ == "__main__":
    unittest.main()
