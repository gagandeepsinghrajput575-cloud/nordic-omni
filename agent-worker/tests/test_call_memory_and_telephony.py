"""Regression tests for the lawful call-memory consent split and SIP transfer hardening."""

from __future__ import annotations

import asyncio
import pathlib
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from services.call_memory import build_structured_call_summary, scrub_pii  # noqa: E402


class CallMemoryExtractionTests(unittest.TestCase):
    def test_unrecorded_call_extracts_structured_facts_and_refusals_without_verbatim_text(self) -> None:
        turns = [
            {"role": "assistant", "content": "Hej, hvordan kan jeg hjælpe?"},
            {
                "role": "user",
                "content": (
                    "Hej, vi skal have lavet et nyt badeværelse på 8 m2 — nej vent, 12 m2 — "
                    "i 2100. Jeg vil ikke sende fotos lige nu og jeg ved ikke mit budget endnu. "
                    "Kan I komme ud til en besigtigelse i morgen? Min mail er test@example.com "
                    "og mit CPR er 010180-1234."
                ),
            },
        ]
        result = build_structured_call_summary(turns, language="da", recorded=False)
        summary = result["summary_text"]
        scope = result["scope_patch"]
        refusals = result["refusals"]

        # Tagged as unrecorded structured note
        self.assertIn("Uden lydoptagelse/transskription", summary)
        # Latest corrected square meters (12 m2, not 8 m2)
        self.assertEqual(scope.get("job_type"), "bathroom")
        self.assertEqual(scope.get("square_meters"), 12.0)
        self.assertEqual(scope.get("postcode"), "2100")
        self.assertTrue(scope.get("inspection_requested"))
        self.assertIn("12 m²", summary)
        self.assertIn("2100", summary)
        # Refusals captured
        self.assertIn("photos", refusals)
        self.assertNotIn("budget", refusals)  # Unknown is not a refusal.
        # Zero verbatim prose or PII leaked
        self.assertNotIn("test@example.com", summary)
        self.assertNotIn("010180-1234", summary)
        self.assertNotIn("nej vent", summary.lower())

    def test_negated_keywords_are_not_recorded_as_emergency_or_visit(self) -> None:
        result = build_structured_call_summary(
            [{"role": "user", "content": "Det er ikke akut, men taget lækker lidt vand. Jeg kan ikke komme ud i dag."}],
            language="da",
            recorded=False,
        )
        # A real leak still counts as urgent, but the negated visit does not.
        self.assertEqual(result["scope_patch"].get("urgency"), "emergency")
        self.assertFalse(result["scope_patch"].get("inspection_requested"))

        calm = build_structured_call_summary(
            [{"role": "user", "content": "Det er ikke akut. Jeg har en lækker ny bil, vil I se den?"}],
            language="da",
            recorded=False,
        )
        self.assertNotEqual(calm["scope_patch"].get("urgency"), "emergency")

    def test_recorded_call_omits_unrecorded_tag_and_handles_english(self) -> None:
        turns = [
            {
                "role": "user",
                "content": "We have a burst pipe emergency in 2800, please call me back ASAP. I'd rather not share my address yet.",
            }
        ]
        result = build_structured_call_summary(turns, language="en", recorded=True)
        summary = result["summary_text"]
        self.assertNotIn("Unrecorded call", summary)
        self.assertEqual(result["scope_patch"].get("job_type"), "plumbing")
        self.assertEqual(result["scope_patch"].get("postcode"), "2800")
        self.assertEqual(result["scope_patch"].get("urgency"), "emergency")
        self.assertTrue(result["scope_patch"].get("callback_requested"))
        self.assertIn("exact_address", result["refusals"])

    def test_empty_or_assistant_only_turns_produce_empty_summary(self) -> None:
        result = build_structured_call_summary(
            [{"role": "assistant", "content": "Hej, du har ringet til Dansk Byg."}],
            language="da",
            recorded=False,
        )
        self.assertEqual(result["summary_text"], "")
        self.assertEqual(result["scope_patch"], {})
        self.assertEqual(result["refusals"], [])

    def test_scrub_pii_redacts_email_cpr_and_phone(self) -> None:
        cleaned = scrub_pii("Ring +45 20 30 40 50 eller mail a@b.dk CPR 120585-4321")
        self.assertNotIn("20 30 40 50", cleaned)
        self.assertNotIn("a@b.dk", cleaned)
        self.assertNotIn("120585-4321", cleaned)


class FinaliseCallAndTransferIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_finalise_call_unconsented_saves_structured_summary_without_audio_or_transcript(self) -> None:
        try:
            import main as worker_main  # noqa: E402
        except ImportError:
            self.skipTest("livekit agents SDK not installed in this Python interpreter")

        class FakeDb:
            def __init__(self) -> None:
                self.finalised: list[dict] = []
                self.transcript_calls: list[dict] = []
                self.summary_calls: list[dict] = []
                self.recording_calls: list[dict] = []

            async def finalise_call(self, **kwargs):
                self.finalised.append(kwargs)

            async def persist_transcript_messages(self, **kwargs):
                self.transcript_calls.append(kwargs)

            async def persist_call_enquiry_summary(self, **kwargs):
                self.summary_calls.append(kwargs)

            async def set_recording(self, **kwargs):
                self.recording_calls.append(kwargs)

        with tempfile.TemporaryDirectory() as tmpdir:
            session_dir = pathlib.Path(tmpdir)
            audio_file = session_dir / "audio.ogg"
            audio_file.write_bytes(b"OggS-fake-audio")

            fake_ctx = SimpleNamespace(
                room=SimpleNamespace(name="room-unconsented-memory"),
                session_directory=session_dir,
            )
            fake_session = SimpleNamespace(
                history=SimpleNamespace(
                    items=[
                        SimpleNamespace(role="assistant", content=["Hej"]),
                        SimpleNamespace(
                            role="user",
                            content=["Vi vil gerne have nyt køkken på 15 m2 i 2000 og vil ikke sende billeder."],
                        ),
                    ],
                )
            )
            db = FakeDb()
            await worker_main.finalise_call(
                ctx=fake_ctx,
                db=db,
                tenant={"id": "t-1", "slug": "dansk-byg", "default_language": "da-DK"},
                session=fake_session,
                started_at=0.0,
                should_record=False,
                should_persist_transcript=False,
            )

            # Audio deleted & recording marked skipped
            self.assertFalse(audio_file.exists())
            self.assertEqual(db.recording_calls[0]["status"], "skipped")
            # Verbatim transcript NOT persisted
            self.assertEqual(db.finalised[0]["status"], "completed")
            self.assertEqual(db.finalised[0]["turns"], [])
            self.assertEqual(db.transcript_calls, [])
            # Structured non-verbatim call-enquiry summary WAS persisted
            self.assertEqual(len(db.summary_calls), 1)
            saved = db.summary_calls[0]
            self.assertFalse(saved["recorded"])
            self.assertEqual(saved["scope_patch"].get("job_type"), "kitchen")
            self.assertEqual(saved["scope_patch"].get("square_meters"), 15.0)
            self.assertEqual(saved["scope_patch"].get("postcode"), "2000")
            self.assertIn("photos", saved["refusals"])
            self.assertIn("Uden lydoptagelse/transskription", saved["summary_text"])

    async def test_transfer_call_to_owner_passes_bounded_ringing_timeout(self) -> None:
        try:
            from agents.customer_agent import CustomerAgent  # noqa: E402
        except ImportError:
            self.skipTest("livekit agents SDK not installed in this Python interpreter")

        db = MagicMock()
        db.ensure_call_log = AsyncMock(return_value="11111111-1111-4111-8111-111111111111")
        db.update_contact_stage = AsyncMock()
        db.record_call_transfer = AsyncMock(return_value="22222222-2222-4222-8222-222222222222")
        db.update_call_status = AsyncMock()
        db.emit_event = AsyncMock()

        agent = CustomerAgent(
            tenant={
                "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                "name": "Dansk Byg",
                "slug": "dansk-byg",
                "default_language": "da-DK",
                "owner_phone": "+4530405060",
                "reception_mode": "hybrid",
                "transfer_enabled": True,
                "transfer_target_phone": "+4530405060",
            },
            contact={"id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "preferred_language": "da"},
            db=db,
            room_name="sip-room-timeout-test",
            knowledge="",
            channel="voice_inbound",
            participant_identity="sip_+4520304050",
            sip_call=True,
        )

        mock_forward = AsyncMock(return_value=(True, "SIP transfer confirmed."))
        with patch("agents.customer_agent.forward_sip_call", new=mock_forward):
            await agent.transfer_call_to_owner(MagicMock(), "human_requested", "Needs owner.")

        mock_forward.assert_awaited_once()
        timeout = mock_forward.await_args.kwargs.get("ringing_timeout_seconds")
        self.assertIsNotNone(timeout)
        self.assertGreaterEqual(timeout, 5)
        self.assertLessEqual(timeout, 45)


if __name__ == "__main__":
    unittest.main()
