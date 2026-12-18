from __future__ import annotations

import asyncio
import pathlib
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from xml.etree import ElementTree

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agents.azure_tts import escape_ssml_text, detect_utterance_language  # noqa: E402
from livekit.agents import UserInputTranscribedEvent
from livekit.plugins.azure.tts import ChunkedStream
from main import build_session


class AzureTtsTests(unittest.TestCase):
    def test_company_ampersand_cannot_break_ssml(self):
        self.assertEqual(
            escape_ssml_text("Dansk Byg & Renovering <ApS>"),
            "Dansk Byg &amp; Renovering &lt;ApS&gt;",
        )

    def test_plain_danish_text_is_unchanged(self):
        text = "Et vejledende overslag på 95.000 kroner."
        self.assertEqual(escape_ssml_text(text), text)

    def test_detect_utterance_language(self):
        # Danish with special characters
        self.assertEqual(detect_utterance_language("Hej, vi vil meget gerne hjælpe med dit badeværelse"), "da-DK")
        self.assertEqual(detect_utterance_language("Vi har åbent fra 7 til 16 på hverdage"), "da-DK")

        # English
        self.assertEqual(detect_utterance_language("Hello, how can I help you with your renovation project?"), "en-US")
        self.assertEqual(detect_utterance_language("Thank you, our team will call you back shortly"), "en-US")

        # Fallback to default
        self.assertEqual(detect_utterance_language("", "da-DK"), "da-DK")

    def test_short_replies_and_local_names(self):
        for text, language in [
            ("Hi!", "en-US"), ("Thanks!", "en-US"), ("Yes.", "en-US"), ("Sure.", "en-US"),
            ("Good morning.", "en-US"), ("Tak!", "da-DK"), ("Ja.", "da-DK"), ("Nej.", "da-DK"),
            ("Hello, is this Søren at København VVS?", "en-US"),
            ("Thanks, Søren.", "en-US"), ("Kan jeg booke en inspection?", "da-DK"),
        ]:
            with self.subTest(text=text):
                opposite = "da-DK" if language == "en-US" else "en-US"
                self.assertEqual(detect_utterance_language(text, opposite), language)


class VoiceSessionTests(unittest.IsolatedAsyncioTestCase):
    async def test_overlapping_requests_keep_voice_text_and_latest_final_caller_language(self):
        config = SimpleNamespace(
            tts_voice="", tts_model="azure", stt_model="azure", llm_model="test",
            azure_speech_region="westeurope", azure_speech_key="test",
        )
        with patch("main.inference.LLM", return_value=None):
            session = build_session(config, "da", SimpleNamespace(userdata={"vad": None}),
                                    voice_override="azure:da-DK-JeppeNeural")
        async def hold_request(*_):
            await asyncio.Event().wait()

        with patch.object(ChunkedStream, "_run", hold_request):
            try:
                danish = session.tts.synthesize("Ja, det er Søren & Søn.")
                session.emit("user_input_transcribed", UserInputTranscribedEvent(
                    transcript="Good morning", language="en-US", is_final=True,
                ))
                session.emit("user_input_transcribed", UserInputTranscribedEvent(
                    transcript="...", language="da-DK", is_final=False,
                ))
                english = session.tts.synthesize("1234.")
                session.emit("user_input_transcribed", UserInputTranscribedEvent(
                    transcript="Tak", language="da-DK", is_final=True,
                ))
                switched_back = session.tts.synthesize("5678.")
                expected = [
                    (danish, "da-DK", "da-DK-JeppeNeural", "Ja, det er Søren & Søn."),
                    (english, "en-US", "en-US-JennyNeural", "1234."),
                    (switched_back, "da-DK", "da-DK-JeppeNeural", "5678."),
                ]
                for stream, locale, name, text in expected:
                    with self.subTest(text=text):
                        xml = ElementTree.fromstring(stream._build_ssml())
                        self.assertEqual(xml.get("{http://www.w3.org/XML/1998/namespace}lang"), locale)
                        voice = xml[0]
                        self.assertEqual(voice.get("name"), name)
                        # Expressions nest the spoken text inside mstts:express-as.
                        styled = voice.find("{http://www.w3.org/2001/mstts}express-as")
                        spoken = styled if styled is not None else voice
                        self.assertEqual(spoken.text, text)
                        if styled is not None:
                            self.assertTrue(styled.get("style"))
            finally:
                await session.tts.aclose()


if __name__ == "__main__":
    unittest.main()
