"""Pacing controls for long Azure utterances.

A long explanation read in one breath sounds rushed, especially with an
expressive Azure style. These tests pin the fix: long text gets a slightly
slower, bounded rate and natural pauses, while short replies stay untouched.
"""

from __future__ import annotations

import os
import pathlib
import sys
import unittest
from unittest.mock import patch
from xml.etree import ElementTree

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agents.azure_tts import (  # noqa: E402
    DEFAULT_LONG_TEXT_RATE,
    SafeAzureTTS,
    build_paced_ssml_text,
    paced_rate,
    split_for_pacing,
)

SPEECH_NS = "{http://www.w3.org/2001/10/synthesis}"
MSTTS_NS = "{http://www.w3.org/2001/mstts}"
LONG_TEXT = (
    "Vi kigger på opgaven sammen med dig. "
    "Først vurderer vi omfanget og de materialer, der skal bruges. "
    "Derefter giver vi dig et vejledende interval, og du kan altid få en kollega til at bekræfte prisen."
)


def make_tts() -> SafeAzureTTS:
    return SafeAzureTTS(
        voice="da-DK-ChristelNeural",
        language="da-DK",
        speech_key="test",
        speech_region="westeurope",
    )


class PacingTextTests(unittest.TestCase):
    def test_short_reply_is_unchanged(self):
        text = "Hej med dig."
        self.assertEqual(build_paced_ssml_text(text, threshold=180), text)

    def test_short_reply_has_no_breaks(self):
        self.assertNotIn("<break", build_paced_ssml_text("Tak for det.", threshold=180))

    def test_breaks_between_sentences(self):
        paced = build_paced_ssml_text(LONG_TEXT, threshold=60)
        self.assertGreaterEqual(paced.count("<break time="), 2)
        self.assertTrue(paced.startswith("Vi kigger på opgaven sammen med dig."))

    def test_no_trailing_break(self):
        paced = build_paced_ssml_text(LONG_TEXT, threshold=60)
        self.assertFalse(paced.rstrip().endswith("/>"))

    def test_long_run_on_sentence_gets_clause_breaks(self):
        run_on = (
            "Vi har set på billederne af badeværelset og vurderet, at fliserne kan blive siddende, "
            "at afløbet skal flyttes en smule, og at du skal regne med et par dages arbejde i alt."
        )
        paced = build_paced_ssml_text(run_on, threshold=60)
        self.assertIn("<break time=", paced)

    def test_abbreviation_does_not_become_a_sentence_break(self):
        text = (
            "Det koster ca. 500 kroner for hele opgaven, og vi kommer gerne forbi og kigger på det "
            "hele sammen med dig i næste uge, hvis det passer."
        )
        pieces = split_for_pacing(text)
        self.assertTrue(pieces[0][0].startswith("Det koster ca. 500 kroner"))

    def test_escaping_is_intact_around_inserted_breaks(self):
        text = (
            "Virksomheden hedder Dansk Byg & Renovering <ApS>. "
            "Vi svarer gerne på spørgsmål om priser og omfang. "
            "Du kan også få en kollega til at kigge på sagen."
        )
        paced = build_paced_ssml_text(text, threshold=40)
        self.assertIn("&amp;", paced)
        self.assertIn("&lt;ApS&gt;", paced)
        self.assertNotIn("<ApS>", paced)
        self.assertIn("<break time=", paced)
        # The only real markup left is our break tag.
        root = ElementTree.fromstring(
            f'<speak xmlns="http://www.w3.org/2001/10/synthesis"><voice name="test">{paced}</voice></speak>'
        )
        voice = root[0]
        self.assertIsNotNone(voice.find(f"{SPEECH_NS}break"))


class PacingRateTests(unittest.TestCase):
    def test_short_text_keeps_base_rate(self):
        self.assertEqual(paced_rate("Hej.", base_rate=1.0, threshold=180), 1.0)

    def test_long_text_is_slowed(self):
        self.assertEqual(
            paced_rate(LONG_TEXT, base_rate=1.0, threshold=60, pacing_rate=0.92),
            DEFAULT_LONG_TEXT_RATE,
        )

    def test_long_text_never_speeds_up_a_faster_base(self):
        rate = paced_rate(LONG_TEXT, base_rate=1.05, threshold=60, pacing_rate=0.92)
        self.assertLess(rate, 1.05)
        self.assertGreater(rate, 0.9)

    def test_aggressive_pacing_setting_cannot_speed_up(self):
        rate = paced_rate(LONG_TEXT, base_rate=1.0, threshold=60, pacing_rate=1.5)
        self.assertEqual(rate, 1.0)

    def test_very_slow_base_is_never_sped_up(self):
        rate = paced_rate(LONG_TEXT, base_rate=0.8, threshold=60, pacing_rate=0.92)
        self.assertLessEqual(rate, 0.8)

    def test_threshold_boundary(self):
        text = "a" * 100
        self.assertEqual(paced_rate(text, base_rate=1.0, threshold=100), 1.0)
        self.assertLess(paced_rate(text + "b", base_rate=1.0, threshold=100), 1.0)


class AzureSsmlIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_short_reply_ssml_is_unchanged(self):
        tts = make_tts()
        stream = tts.synthesize("Tak for det.")
        xml = ElementTree.fromstring(stream._build_ssml())
        voice = xml[0]
        styled = voice.find(f"{MSTTS_NS}express-as")
        container = styled if styled is not None else voice
        self.assertIsNone(container.find(f"{SPEECH_NS}prosody"))
        self.assertIsNone(container.find(f"{SPEECH_NS}break"))
        self.assertEqual(container.text, "Tak for det.")

    async def test_long_reply_ssml_has_slower_rate_and_breaks(self):
        tts = make_tts()
        stream = tts.synthesize(LONG_TEXT)
        xml = ElementTree.fromstring(stream._build_ssml())
        voice = xml[0]
        styled = voice.find(f"{MSTTS_NS}express-as")
        container = styled if styled is not None else voice
        prosody = container.find(f"{SPEECH_NS}prosody")
        self.assertIsNotNone(prosody)
        self.assertAlmostEqual(float(prosody.get("rate")), 0.92, places=2)
        self.assertIsNotNone(prosody.find(f"{SPEECH_NS}break"))

    async def test_short_reply_after_long_reply_does_not_inherit_slow_rate(self):
        tts = make_tts()
        tts.synthesize(LONG_TEXT)
        stream = tts.synthesize("Tak for det.")
        xml = ElementTree.fromstring(stream._build_ssml())
        voice = xml[0]
        styled = voice.find(f"{MSTTS_NS}express-as")
        container = styled if styled is not None else voice
        self.assertIsNone(container.find(f"{SPEECH_NS}prosody"))

    def test_style_degree_is_capped(self):
        with patch.dict(
            os.environ,
            {"TTS_STYLE": "friendly", "TTS_STYLE_DEGREE": "1.8", "TTS_STYLE_DEGREE_MAX": "1.0"},
        ):
            tts = make_tts()
        self.assertEqual(tts._style, "friendly")
        self.assertLessEqual(tts._style_degree, 1.0)

    def test_explicitly_low_style_degree_is_kept(self):
        with patch.dict(os.environ, {"TTS_STYLE_DEGREE": "0.5"}):
            tts = make_tts()
        self.assertEqual(tts._style_degree, 0.5)


class PromptPacingRuleTests(unittest.TestCase):
    def test_voice_prompt_requires_short_punctuated_sentences(self):
        from agents.customer_agent import build_prompt

        prompt = build_prompt(
            {
                "id": "t1",
                "name": "Københavns VVS",
                "default_language": "da-DK",
                "pricing_catalog": [],
                "business_hours": {},
            },
            {"full_name": "Test", "preferred_language": "da"},
            "",
        )
        self.assertIn("Never deliver an explanation as one long run-on sentence", prompt)
        self.assertIn("2–4 short sentences", prompt)


if __name__ == "__main__":
    unittest.main()
