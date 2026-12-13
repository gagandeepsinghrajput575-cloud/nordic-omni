"""Regressions for the worker-side fixes in remediation lane V1.

Covers: consent prompt gating and live decline (E#1/E#5), recorder attach
failure recovery (E#6), pre-session failure redaction (E#7), preview pool
ownership (E#14), dire_reason preservation (A#14), refusal vocabulary parity
(B#9) and project-linked voice estimates (B#15).
"""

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

import main as worker_main  # noqa: E402
from agents.customer_agent import CustomerAgent  # noqa: E402
from services.call_memory import build_structured_call_summary  # noqa: E402
from services.db import Database  # noqa: E402
from services.phone import redact_phone_numbers  # noqa: E402
from services.recordings import RecordingConsentController  # noqa: E402

TENANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
CONTACT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
PROJECT_ID = "44444444-4444-4444-4444-444444444444"


def _tenant(**overrides):
    value = {
        "id": TENANT_ID,
        "name": "Dansk Byg",
        "slug": "dansk-byg",
        "default_language": "da-DK",
        "owner_phone": "+4530405060",
        "reception_mode": "voice_ai",
        "transfer_enabled": True,
        "transfer_target_phone": "+4530405060",
    }
    value.update(overrides)
    return value


def _contact():
    return {"id": CONTACT_ID, "preferred_language": "da", "full_name": "Test Caller"}


class _AsyncCM:
    def __init__(self, value):
        self._value = value

    async def __aenter__(self):
        return self._value

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        return None


class ConsentPromptGateTests(unittest.IsolatedAsyncioTestCase):
    async def test_dtmf_during_prompt_is_buffered_until_prompt_finishes(self):
        ctrl = RecordingConsentController()
        ctrl.handle_dtmf("1")
        self.assertFalse(ctrl.should_record)
        self.assertEqual(ctrl.outcome, "pending")

        ctrl.mark_prompt_finished()
        self.assertTrue(ctrl.should_record)
        self.assertEqual(ctrl.outcome, "accepted_quote_only")

    async def test_early_digits_replay_in_order(self):
        ctrl = RecordingConsentController()
        ctrl.handle_dtmf("0")
        ctrl.handle_dtmf("1")
        ctrl.mark_prompt_finished()
        self.assertFalse(ctrl.should_record)
        self.assertEqual(ctrl.outcome, "declined")


class LiveDeclineTests(unittest.IsolatedAsyncioTestCase):
    async def test_decline_after_consent_revokes_state_and_signals_watcher(self):
        ctrl = RecordingConsentController()
        ctrl.mark_prompt_finished()
        ctrl.handle_dtmf("1")
        self.assertTrue(ctrl.should_record)

        ctrl.handle_dtmf("0")
        self.assertFalse(ctrl.should_record)
        self.assertFalse(ctrl.should_persist_transcript)
        self.assertTrue(ctrl.revocation_event.is_set())

    async def test_finalise_rereads_live_decline_and_discards_audio(self):
        class FakeDb:
            def __init__(self):
                self.finalised = []
                self.transcripts = []
                self.recordings = []

            async def finalise_call(self, **kwargs):
                self.finalised.append(kwargs)

            async def persist_transcript_messages(self, **kwargs):
                self.transcripts.append(kwargs)

            async def set_recording(self, **kwargs):
                self.recordings.append(kwargs)

            async def persist_call_enquiry_summary(self, **kwargs):
                pass

        ctrl = RecordingConsentController()
        ctrl.mark_prompt_finished()
        ctrl.handle_dtmf("1")
        ctrl.handle_dtmf("0")

        with tempfile.TemporaryDirectory() as tmp:
            session_dir = pathlib.Path(tmp)
            audio = session_dir / "audio.ogg"
            audio.write_bytes(b"OggS" + b"\x00" * 4096)
            ctx = SimpleNamespace(
                room=SimpleNamespace(name="room-declined"),
                session_directory=session_dir,
            )
            session = SimpleNamespace(
                history=SimpleNamespace(
                    items=[SimpleNamespace(role="user", content=["Hej, jeg vil have en pris"])]
                )
            )
            db = FakeDb()
            await worker_main.finalise_call(
                ctx=ctx,
                db=db,
                tenant={"id": TENANT_ID, "slug": "dansk-byg"},
                session=session,
                started_at=0.0,
                should_record=True,
                should_persist_transcript=True,
                consent_ctrl=ctrl,
            )

            self.assertFalse(audio.exists())
            self.assertEqual(db.recordings[0]["status"], "skipped")
            self.assertEqual(db.transcripts, [])
            self.assertEqual(db.finalised[0]["turns"], [])


class RecorderAttachTests(unittest.IsolatedAsyncioTestCase):
    async def test_failed_recorder_start_restores_audio_io_and_forwarding(self):
        class FailingRecorder:
            instances = []

            def __init__(self, agent_session):
                self.closed = False
                FailingRecorder.instances.append(self)

            def record_input(self, audio_input):
                return ("wrapped-in", audio_input)

            def record_output(self, audio_output):
                return ("wrapped-out", audio_output)

            async def start(self, *, output_path):
                raise RuntimeError("encoder failed")

            async def aclose(self):
                self.closed = True

        forward_calls = []

        def forward_fn():
            forward_calls.append(True)
            return asyncio.sleep(60)

        session = SimpleNamespace(
            input=SimpleNamespace(audio="original-in"),
            output=SimpleNamespace(audio="original-out"),
            _forward_audio_task=forward_fn,
        )
        session._forward_audio_atask = asyncio.create_task(asyncio.sleep(60))

        with patch("livekit.agents.voice.recorder_io.RecorderIO", FailingRecorder):
            ok = await worker_main.start_post_consent_recording(
                session, pathlib.Path("/tmp/unused.ogg")
            )

        self.assertFalse(ok)
        self.assertEqual(session.input.audio, "original-in")
        self.assertEqual(session.output.audio, "original-out")
        self.assertIsNone(session._recorder_io)
        self.assertTrue(FailingRecorder.instances[0].closed)
        self.assertFalse(session._forward_audio_atask.done())
        self.assertTrue(forward_calls)
        session._forward_audio_atask.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await session._forward_audio_atask


class PreSessionFailureTests(unittest.IsolatedAsyncioTestCase):
    def test_redaction_keeps_tenant_uuid_and_removes_phone(self):
        # Numeric UUIDs are the dangerous case: they look like long digit runs.
        numeric_uuid = "11111111-1111-1111-1111-111111111111"
        message = f"phone='+45 22 33 44 55' tenant={numeric_uuid}"
        cleaned = redact_phone_numbers(message)
        self.assertNotIn("22 33 44 55", cleaned)
        self.assertIn("[redacted-phone]", cleaned)
        self.assertIn(numeric_uuid, cleaned)

    async def test_no_session_means_no_apology(self):
        error = await worker_main.pre_session_failure(None, "phone=+4522334455")
        self.assertNotIn("4522334455", str(error))
        self.assertIn("[redacted-phone]", str(error))

    async def test_existing_session_gets_best_effort_apology(self):
        session = SimpleNamespace(say=AsyncMock())
        error = await worker_main.pre_session_failure(session, "phone=+4522334455")
        session.say.assert_awaited_once()
        self.assertNotIn("4522334455", str(error))


class PreviewCloseOwnershipTests(unittest.IsolatedAsyncioTestCase):
    async def test_preview_cleanup_runs_before_pool_close(self):
        events = []

        async def cleanup():
            events.append("cleanup")

        async def close():
            events.append("close")

        await worker_main.close_call_resources(preview_cleanup=cleanup, close=close)
        self.assertEqual(events, ["cleanup", "close"])

    async def test_pool_closes_even_when_preview_cleanup_raises(self):
        events = []

        async def cleanup():
            events.append("cleanup")
            raise RuntimeError("summary failed")

        async def close():
            events.append("close")

        await worker_main.close_call_resources(preview_cleanup=cleanup, close=close)
        self.assertEqual(events, ["cleanup", "close"])

    async def test_pool_closes_when_there_is_no_preview_cleanup(self):
        events = []

        async def close():
            events.append("close")

        await worker_main.close_call_resources(close=close)
        self.assertEqual(events, ["close"])


class DireReasonTests(unittest.IsolatedAsyncioTestCase):
    def _agent(self, db):
        return CustomerAgent(
            tenant=_tenant(),
            contact=_contact(),
            db=db,
            room_name="room-dire",
            knowledge="",
            channel="voice_inbound",
            sip_call=False,
        )

    def _db(self):
        db = MagicMock()
        db.ensure_call_log = AsyncMock(return_value="call-log-1")
        db.update_contact_stage = AsyncMock()
        db.update_call_status = AsyncMock()
        db.emit_event = AsyncMock()
        db.record_escalation = AsyncMock(return_value="esc-1")
        db.set_escalation_notification = AsyncMock()
        db.record_call_transfer = AsyncMock()
        return db

    async def test_unknown_reason_defaults_to_unanswered_question_like_web(self):
        db = self._db()
        with patch("agents.customer_agent.notify_owner_escalation", AsyncMock(return_value=(True, None))):
            await self._agent(db).trigger_dire_escalation(MagicMock(), "made_up_reason", "brief")
        self.assertEqual(
            db.update_call_status.await_args.kwargs["dire_reason"], "ai_unanswered_question"
        )
        self.assertEqual(db.record_escalation.await_args.kwargs["reason"], "ai_unanswered_question")

    async def test_representable_reason_is_preserved(self):
        db = self._db()
        with patch("agents.customer_agent.notify_owner_escalation", AsyncMock(return_value=(True, None))):
            await self._agent(db).trigger_dire_escalation(MagicMock(), "angry_customer", "brief")
        self.assertEqual(db.update_call_status.await_args.kwargs["dire_reason"], "angry_customer")

    async def test_real_reason_survives_where_the_enum_cannot(self):
        db = self._db()
        with patch("agents.customer_agent.notify_owner_escalation", AsyncMock(return_value=(True, None))):
            await self._agent(db).trigger_dire_escalation(MagicMock(), "human_requested", "brief")
        # call_logs.dire_reason cannot store human_requested; the escalation row keeps it.
        self.assertEqual(
            db.update_call_status.await_args.kwargs["dire_reason"], "ai_unanswered_question"
        )
        self.assertEqual(db.record_escalation.await_args.kwargs["reason"], "human_requested")

    async def test_transfer_fallback_keeps_representable_reason(self):
        db = self._db()
        with patch("agents.customer_agent.notify_owner_escalation", AsyncMock(return_value=(True, None))):
            await self._agent(db).transfer_call_to_owner(
                MagicMock(), "high_value_emergency", "brief"
            )
        self.assertEqual(
            db.update_call_status.await_args.kwargs["dire_reason"], "high_value_emergency"
        )


class RefusalVocabularyParityTests(unittest.TestCase):
    FIXTURES = {
        "da": [
            ("jeg vil ikke oplyse budget", "budget"),
            ("jeg vil ikke give adresse", "exact_address"),
            ("jeg har ingen billeder", "photos"),
        ],
        "en": [
            ("I'd rather not share my budget", "budget"),
            ("I'd rather not share my address", "exact_address"),
            ("I don't have any photos", "photos"),
        ],
    }

    def test_identical_da_and_en_fixtures_emit_the_web_keys(self):
        for language, fixtures in self.FIXTURES.items():
            for text, expected in fixtures:
                with self.subTest(language=language, text=text):
                    result = build_structured_call_summary(
                        [{"role": "user", "content": text}],
                        language=language,
                        recorded=False,
                    )
                    self.assertIn(expected, result["refusals"])

    def test_email_refusal_is_never_emitted(self):
        for text in ("jeg vil ikke oplyse min e-mail", "no email please"):
            with self.subTest(text=text):
                result = build_structured_call_summary(
                    [{"role": "user", "content": text}],
                    language="da",
                    recorded=False,
                )
                self.assertNotIn("email", result["refusals"])
                self.assertTrue(
                    set(result["refusals"]) <= {"budget", "exact_address", "photos"}
                )


class ProjectEstimateLinkingTests(unittest.IsolatedAsyncioTestCase):
    async def test_estimate_links_and_updates_the_active_project(self):
        db = Database("postgres://unused")
        pool = MagicMock()
        conn = AsyncMock()
        pool.acquire = MagicMock(return_value=_AsyncCM(conn))
        conn.transaction = MagicMock(return_value=_AsyncCM(conn))
        conn.fetchrow = AsyncMock(return_value={"id": PROJECT_ID})
        conn.execute = AsyncMock(
            side_effect=["UPDATE 1", "INSERT 0 1", "UPDATE 1", "INSERT 0 1"]
        )
        conn.fetch = AsyncMock(return_value=[])
        db._pool = pool

        await db.record_project_estimate(
            tenant_id=TENANT_ID,
            contact_id=CONTACT_ID,
            call_log_id="33333333-3333-4333-8333-333333333333",
            project_type="Tagrenovering",
            scope_details="120 m2 tegltag",
            square_meters=120.0,
            estimated_min_dkk=180000,
            estimated_max_dkk=240000,
            estimated_value_dkk=210000,
            scope_summary="Vejledende overslag",
            followup_notes="Ingen",
        )

        estimate_insert = conn.execute.call_args_list[1]
        self.assertIn("project_id", estimate_insert.args[0])
        self.assertIn(PROJECT_ID, estimate_insert.args)

        project_update = conn.execute.call_args_list[2]
        self.assertIn("UPDATE customer_projects", project_update.args[0])
        self.assertEqual(project_update.args[1], PROJECT_ID)
        self.assertIn("estimated_min_dkk", project_update.args[0])


if __name__ == "__main__":
    unittest.main()
