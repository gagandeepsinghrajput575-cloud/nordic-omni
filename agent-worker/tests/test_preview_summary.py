import unittest

from services.preview_summary import build_sanitized_preview_summary


class PreviewSummaryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.preview = {
            "language": "da",
            "setup": [
                {"question": "Hvilke opgaver tager I?", "answer": "Tag og renovering"},
                {"question": "Hvor arbejder I?", "answer": "Inden for 30 km"},
                {"question": "Hvad vil I vide før I kører ud?", "answer": "Postnummer, opgavetype og tidsplan"},
            ],
        }

    def test_asked_postcode_but_caller_did_not_answer_is_not_confirmed(self) -> None:
        turns = [
            {"role": "assistant", "content": "Hej, jeg er AI-receptionisten. Hvad kan jeg hjælpe med, og hvad er dit postnummer?"},
            {"role": "user", "content": "Vi skal have skiftet tag på huset næste måned."},
        ]
        summary = build_sanitized_preview_summary(
            turns=turns,
            preview=self.preview,
            room_name="prospect-preview-test-1",
        )
        self.assertEqual(summary["status"], "incomplete")
        by_key = {item["key"]: item for item in summary["items"]}
        self.assertEqual(by_key["postcode"]["state"], "asked_unanswered")
        self.assertEqual(by_key["job_type"]["state"], "answered")
        self.assertEqual(by_key["timeline"]["state"], "answered")
        self.assertTrue(any("spurgt, men ikke besvaret" in m for m in summary["missedOrUnconfirmed"]))

    def test_unasked_and_unanswered_postcode_is_missed(self) -> None:
        turns = [
            {"role": "assistant", "content": "Hej, hvad kan jeg hjælpe dig med i dag?"},
            {"role": "user", "content": "Jeg vil gerne have renoveret badeværelse til sommer."},
        ]
        summary = build_sanitized_preview_summary(
            turns=turns,
            preview=self.preview,
            room_name="prospect-preview-test-2",
        )
        self.assertEqual(summary["status"], "incomplete")
        by_key = {item["key"]: item for item in summary["items"]}
        self.assertEqual(by_key["postcode"]["state"], "missed")
        self.assertTrue(any("ikke spurgt" in m for m in summary["missedOrUnconfirmed"]))

    def test_assistant_mentioning_four_digits_does_not_confirm_postcode(self) -> None:
        turns = [
            {"role": "assistant", "content": "Giver du lige dit postnummer, f.eks. 2800?"},
            {"role": "user", "content": "Det er en tagrenovering i næste uge."},
        ]
        summary = build_sanitized_preview_summary(
            turns=turns,
            preview=self.preview,
            room_name="prospect-preview-test-3",
        )
        self.assertEqual(summary["status"], "incomplete")
        by_key = {item["key"]: item for item in summary["items"]}
        self.assertEqual(by_key["postcode"]["state"], "asked_unanswered")

    def test_caller_answering_postcode_and_details_is_observed_and_pii_scrubbed(self) -> None:
        turns = [
            {"role": "assistant", "content": "Hvad skal der laves, hvornår passer det, og hvad er dit postnummer?"},
            {"role": "user", "content": "Nyt tag i 2800 til sommer. Ring på 22 33 44 55 eller skriv til test@example.dk."},
        ]
        summary = build_sanitized_preview_summary(
            turns=turns,
            preview=self.preview,
            room_name="prospect-preview-test-4",
        )
        self.assertEqual(summary["status"], "observed")
        by_key = {item["key"]: item for item in summary["items"]}
        self.assertEqual(by_key["postcode"]["state"], "answered")
        self.assertEqual(by_key["postcode"]["evidence"], "2800")
        self.assertEqual(by_key["job_type"]["state"], "answered")
        self.assertEqual(by_key["timeline"]["state"], "answered")
        self.assertEqual(summary["missedOrUnconfirmed"], [])
        self.assertIn("[redacted-phone]", summary["observedFacts"][0])
        self.assertIn("[redacted-email]", summary["observedFacts"][0])
        self.assertIn("2800", summary["observedFacts"][0])

    def test_quick_audio_check_mode_sets_mode_without_false_postcode_miss(self) -> None:
        quick_preview = {
            "mode": "quick_audio_check",
            "language": "da",
            "setup": [],
            "website_facts": ["Tagrenovering og tømrerarbejde i Storkøbenhavn"],
        }
        turns = [
            {"role": "assistant", "content": "Hej, jeg er AI-receptionisten i en hurtig stemmetest. Hvad kan jeg hjælpe med?"},
            {"role": "user", "content": "Laver I tagrenovering på parcelhuse?"},
        ]
        summary = build_sanitized_preview_summary(
            turns=turns,
            preview=quick_preview,
            room_name="prospect-preview-quick-1",
        )
        self.assertEqual(summary["mode"], "quick_audio_check")
        self.assertEqual(summary["status"], "observed")
        self.assertEqual(summary["missedOrUnconfirmed"], [])


if __name__ == "__main__":
    unittest.main()
