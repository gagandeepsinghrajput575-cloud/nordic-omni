import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from services.call_memory import build_structured_call_summary


class QaBrowserFixesCallMemoryTests(unittest.TestCase):
    def test_roof_sloped_area_preferred_over_footprint_both_orders(self) -> None:
        turns_a = [
            {
                "role": "user",
                "content": (
                    "We need a roof replacement in Albertslund 2620. "
                    "It is a 140 m2 sloped roof on a 121 m2 house footprint."
                ),
            }
        ]
        summary_a = build_structured_call_summary(turns_a, language="en", recorded=False)
        self.assertEqual(summary_a["scope_patch"].get("square_meters"), 140.0)
        self.assertEqual(summary_a["scope_patch"].get("house_footprint_meters"), 121.0)
        self.assertEqual(summary_a["scope_patch"].get("postcode"), "2620")

        turns_b = [
            {
                "role": "user",
                "content": (
                    "House footprint is 121 m2 and the sloped roof area is 140 m2 in 2620."
                ),
            }
        ]
        summary_b = build_structured_call_summary(turns_b, language="en", recorded=False)
        self.assertEqual(summary_b["scope_patch"].get("square_meters"), 140.0)
        self.assertEqual(summary_b["scope_patch"].get("house_footprint_meters"), 121.0)

    def test_bathroom_correction_and_budget_refusal(self) -> None:
        turns = [
            {
                "role": "user",
                "content": "Bathroom renovation in Glostrup 2600, around 8 m2.",
            },
            {
                "role": "user",
                "content": "I measured it again, it is 6 m2 and I would rather not give a budget yet.",
            },
        ]
        summary = build_structured_call_summary(turns, language="en", recorded=False)
        self.assertEqual(summary["scope_patch"].get("square_meters"), 6.0)
        self.assertEqual(summary["scope_patch"].get("postcode"), "2600")
        self.assertIn("budget", summary["refusals"])


if __name__ == "__main__":
    unittest.main()
