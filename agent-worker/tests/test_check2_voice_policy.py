import asyncio
import json
import os
import pathlib
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import main as worker_main
from agents.customer_agent import (
    AI_DISCLOSURE_VOICE_DA,
    AI_DISCLOSURE_VOICE_EN,
    SKABELON_A_HEADING_DA,
    SKABELON_A_HEADING_EN,
    CustomerAgent,
    apply_danish_vat_once,
    build_prompt,
    greeting_for,
    load_brand_safety_policy,
)
from services.db import Database
from services.recordings import (
    RecordingConsentController,
    history_to_turns,
    preserve,
    validate_no_emotion_recognition,
)


class TestCheck2VoicePolicy(unittest.IsolatedAsyncioTestCase):
    def test_load_brand_safety_policy(self):
        policy = load_brand_safety_policy()
        self.assertIn("Brand-Safety & Customer Interaction Policy", policy)
        self.assertIn("Calm, Polite & Neutral Posture", policy)
        self.assertIn("Zero Reciprocation of Hostility", policy)
        self.assertIn("Straight-to-Owner Escape Hatch", policy)
        self.assertIn("Competitive Neutrality", policy)
        self.assertIn("Remodeler Hidden Conditions & Budget Alignment", policy)

    def test_customer_agent_prompt_includes_brand_safety(self):
        tenant = {
            "id": "11111111-1111-1111-1111-111111111111",
            "name": "København Tømrer ApS",
            "business_name": "København Tømrer ApS",
            "services": ["Tagarbejde", "Vinduer"],
            "service_areas": ["København"],
            "pricing_catalog": [
                {
                    "id": "item-tag",
                    "service": "Nyt tag",
                    "unit": "m2 (typisk 1.200 - 1.800 kr./m²)",
                    "price_dkk": 1500,
                }
            ],
        }
        contact = {
            "id": "22222222-2222-2222-2222-222222222222",
            "name": "Mette Frederiksen",
            "phone": "+4512345678",
        }

        prompt = build_prompt(tenant=tenant, contact=contact, knowledge="Test knowledge")
        self.assertIn("BRAND-SAFETY & CUSTOMER INTERACTION POLICY", prompt)
        self.assertIn("Zero Reciprocation of Hostility", prompt)
        self.assertIn("Straight-to-Owner Escape Hatch", prompt)

    async def test_record_project_estimate_remodeler_guidance(self):
        tenant = {
            "id": "11111111-1111-1111-1111-111111111111",
            "name": "København Tømrer ApS",
            "business_name": "København Tømrer ApS",
            "pricing_catalog": [
                {
                    "id": "item-bad",
                    "service": "Nyt badeværelse",
                    "unit": "vejledende overslag (typisk 95.000 - 165.000 kr.)",
                    "price_dkk": 115000,
                }
            ],
        }
        contact = {
            "id": "22222222-2222-2222-2222-222222222222",
            "name": "Jens Hansen",
            "phone": "+4587654321",
        }
        db = MagicMock(spec=Database)
        db.ensure_call_log = AsyncMock(return_value="call-log-123")
        db.record_project_estimate = AsyncMock(return_value="est-123")

        agent = CustomerAgent(
            tenant=tenant,
            contact=contact,
            db=db,
            room_name="test-room",
            knowledge="Test knowledge",
            channel="voice_inbound",
        )

        ctx = MagicMock()
        response = await agent.record_project_estimate(
            context=ctx,
            catalog_item_id="item-bad",
            project_type="Badeværelse",
            scope_details="10 m2 flisearbejde",
            square_meters=10.0,
            followup_notes="Ring efter kl 16",
        )

        # Check Skabelon A non-binding AI indication, § 9 waiver, VAT, and hidden conditions/budget alignment
        self.assertIn(SKABELON_A_HEADING_DA, response)
        self.assertIn("ikke et bindende tilbud", response)
        self.assertIn("aftalelovens § 9, 2. og 3. pkt.", response)
        self.assertIn("inkl. 25 % moms", response)
        self.assertIn("skjulte forhold", response)
        self.assertIn("fugtskader under gulv", response)
        self.assertIn("fysisk besigtigelse", response)
        self.assertIn(
            "Passer det vejledende prisspænd nogenlunde med det budget, du havde i tankerne?",
            response,
        )

    async def test_record_project_estimate_single_vat_and_english_template_a(self):
        self.assertEqual(apply_danish_vat_once(10000, already_includes_vat=False), 12500)
        self.assertEqual(apply_danish_vat_once(12500, already_includes_vat=True), 12500)

        tenant = {
            "id": "11111111-1111-1111-1111-111111111111",
            "name": "Copenhagen Crafts ApS",
            "default_language": "en-US",
            "pricing_catalog": [
                {
                    "id": "item-roof",
                    "service": "New roof",
                    "unit": "fixed (ekskl. moms)",
                    "price_dkk": 80000,
                    "estimate_model": "fixed",
                    "estimate_min_dkk": 80000,
                    "estimate_max_dkk": 100000,
                    "vat_included": False,
                }
            ],
        }
        contact = {"id": "22222222-2222-2222-2222-222222222222", "preferred_language": "en"}
        db = MagicMock(spec=Database)
        db.ensure_call_log = AsyncMock(return_value="call-log-en")
        db.record_project_estimate = AsyncMock(return_value="est-en")

        agent = CustomerAgent(
            tenant=tenant,
            contact=contact,
            db=db,
            room_name="test-room-en",
            knowledge="Test",
            channel="voice_inbound",
        )
        response = await agent.record_project_estimate(
            context=MagicMock(),
            catalog_item_id="item-roof",
            project_type="Roofing",
            scope_details="Tile roof",
            square_meters=None,
            followup_notes="",
        )
        # 80.000 - 100.000 ex-VAT becomes 100.000 - 125.000 incl. 25% VAT once
        self.assertEqual(db.record_project_estimate.await_args.kwargs["estimated_min_dkk"], 100000)
        self.assertEqual(db.record_project_estimate.await_args.kwargs["estimated_max_dkk"], 125000)
        self.assertIn(SKABELON_A_HEADING_EN, response)
        self.assertIn("aftalelovens § 9", response)
        self.assertIn("100.000 to 125.000", response)

    def test_eu_ai_act_disclosure_and_dtmf_consent_greeting(self):
        tenant = {
            "id": "11111111-1111-1111-1111-111111111111",
            "name": "Dansk Byg ApS",
            "default_language": "da-DK",
            "record_calls": True,
        }
        contact = {"full_name": "Søren Hansen", "preferred_language": "da"}

        da_greeting = greeting_for(tenant, contact)
        self.assertIn(AI_DISCLOSURE_VOICE_DA, da_greeting)
        self.assertIn("Tryk 1", da_greeting)
        self.assertIn("Tryk 2", da_greeting)
        self.assertIn("uden at trykke", da_greeting)
        self.assertNotIn("Dette opkald bliver optaget", da_greeting)

        en_greeting = greeting_for(
            {**tenant, "default_language": "en-US"},
            {**contact, "preferred_language": "en"},
        )
        self.assertIn(AI_DISCLOSURE_VOICE_EN, en_greeting)
        self.assertIn("Press 1", en_greeting)
        self.assertIn("Press 2", en_greeting)
        self.assertNotIn("This call is being recorded", en_greeting)

        # Prompt must never tell the assistant to conceal its AI identity
        prompt = build_prompt(tenant, contact, "Test knowledge")
        self.assertNotIn("Never say you are an AI", prompt)
        self.assertIn("EU AI ACT ART. 50", prompt)
        self.assertIn(SKABELON_A_HEADING_DA, prompt)

    async def test_dtmf_consent_controller_accept_decline_timeout_and_disconnect(self):
        # 1. Press '1' only -> quote_only
        ctrl_quote = RecordingConsentController()
        ctrl_quote.mark_ai_disclosed()
        ctrl_quote.handle_dtmf("1")
        ctrl_quote.mark_prompt_finished()
        snap = await ctrl_quote.wait_for_consent(timeout_seconds=0.05, secondary_grace_seconds=0.01)
        self.assertTrue(snap["should_record"])
        self.assertTrue(snap["should_persist_transcript"])
        self.assertEqual(snap["recording_consent_scope"], "quote_only")
        self.assertEqual(snap["recording_consent_dtmf"], "1")

        # 2. Press '1' and separate '2' -> quote_and_qa
        ctrl_both = RecordingConsentController()
        ctrl_both.mark_ai_disclosed()
        ctrl_both.handle_dtmf("1")
        ctrl_both.handle_dtmf("2")
        ctrl_both.mark_prompt_finished()
        snap_both = await ctrl_both.wait_for_consent(timeout_seconds=0.05, secondary_grace_seconds=0.01)
        self.assertTrue(snap_both["should_record"])
        self.assertEqual(snap_both["recording_consent_scope"], "quote_and_qa")
        self.assertEqual(snap_both["recording_consent_dtmf"], "1,2")

        # 3. Explicit decline ('0' or '#') -> recording AND persistent transcription OFF
        ctrl_decline = RecordingConsentController()
        ctrl_decline.handle_dtmf("0")
        ctrl_decline.mark_prompt_finished()
        snap_decline = await ctrl_decline.wait_for_consent(timeout_seconds=0.05, secondary_grace_seconds=0.01)
        self.assertFalse(snap_decline["should_record"])
        self.assertFalse(snap_decline["should_persist_transcript"])
        self.assertEqual(snap_decline["recording_consent_scope"], "none")
        self.assertEqual(snap_decline["outcome"], "declined")

        # 4. Timeout (no keypress) -> recording AND persistent transcription OFF
        ctrl_timeout = RecordingConsentController()
        snap_timeout = await ctrl_timeout.wait_for_consent(timeout_seconds=0.01, secondary_grace_seconds=0.01)
        self.assertFalse(snap_timeout["should_record"])
        self.assertFalse(snap_timeout["should_persist_transcript"])
        self.assertEqual(snap_timeout["outcome"], "timeout")

        # 5. Disconnect before consent -> recording OFF
        ctrl_disc = RecordingConsentController()
        ctrl_disc.handle_disconnect()
        snap_disc = await ctrl_disc.wait_for_consent(timeout_seconds=0.05, secondary_grace_seconds=0.01)
        self.assertFalse(snap_disc["should_record"])
        self.assertEqual(snap_disc["outcome"], "disconnected")

    async def test_declined_call_leaves_recording_and_persistent_transcript_off_while_completing(self):
        class FakeHistory:
            class Item:
                def __init__(self, role, content):
                    self.role = role
                    self.content = content

            items = [Item("assistant", "Hej"), Item("user", "Jeg vil have en pris")]

        class FakeDb:
            def __init__(self):
                self.finalised = None
                self.persisted_messages = False
                self.recording_writes = []

            async def finalise_call(self, **kwargs):
                self.finalised = kwargs

            async def persist_transcript_messages(self, **kwargs):
                self.persisted_messages = True

            async def set_recording(self, **kwargs):
                self.recording_writes.append(kwargs)

        with tempfile.TemporaryDirectory() as tmp:
            session_dir = pathlib.Path(tmp)
            # Even if an accidental file existed, unconsented calls discard it
            (session_dir / "audio.ogg").write_bytes(b"OggS" + b"\x00" * 3000)

            db = FakeDb()
            ctx = SimpleNamespace(room=SimpleNamespace(name="room-declined"), session_directory=session_dir)
            session = SimpleNamespace(history=FakeHistory())

            await worker_main.finalise_call(
                ctx=ctx,
                db=db,
                tenant={"id": "tenant-1", "slug": "dansk-byg"},
                session=session,
                started_at=0,
                should_record=False,
                should_persist_transcript=False,
            )

            self.assertEqual(db.finalised["status"], "completed")
            self.assertEqual(db.finalised["turns"], [])
            self.assertFalse(db.persisted_messages)
            self.assertEqual(db.recording_writes[0]["status"], "skipped")
            self.assertFalse((session_dir / "audio.ogg").exists())

            # preserve(..., consent_granted=False) and history_to_turns(..., allow_persistent_transcript=False) fail closed
            self.assertEqual(history_to_turns(FakeHistory(), allow_persistent_transcript=False), [])
            res = preserve(
                source_dir=session_dir,
                tenant_slug="dansk-byg",
                room_name="room-declined",
                consent_granted=False,
            )
            self.assertEqual(res["status"], "skipped")

    def test_emotion_recognition_strictly_excluded_from_voice_config(self):
        with self.assertRaises(ValueError):
            validate_no_emotion_recognition({"emotion_recognition": True})
        with self.assertRaises(ValueError):
            validate_no_emotion_recognition({"expressive": True})
        with self.assertRaises(ValueError):
            worker_main.get_voice_privacy_config({"sentiment_analysis": True})

        safe = worker_main.get_voice_privacy_config({"vadThreshold": 65})
        self.assertFalse(safe["emotion_analysis_enabled"])
        self.assertFalse(safe["expressive"])

        main_source = (pathlib.Path(worker_main.__file__).resolve()).read_text(encoding="utf-8")
        self.assertIn("expressive=False", main_source)
        self.assertIn("record=False", main_source)

    async def test_db_service_record_project_estimate_schedules_followups(self):
        db = Database(dsn="postgresql://localhost:5432/mock")
        mock_pool = MagicMock()
        mock_conn = AsyncMock()

        class AsyncContextManager:
            async def __aenter__(self):
                return mock_conn

            async def __aexit__(self, exc_type, exc_val, exc_tb):
                return None

        mock_pool.acquire = MagicMock(return_value=AsyncContextManager())
        mock_conn.transaction = MagicMock(return_value=AsyncContextManager())
        mock_conn.fetchrow = AsyncMock(return_value=None)  # no active project

        mock_conn.execute = AsyncMock(
            side_effect=[
                "UPDATE 1",  # contacts update
                "INSERT 0 1",  # project_estimates insert
                "INSERT 0 1",  # ui_command_events insert
            ]
        )
        mock_conn.fetch = AsyncMock(
            return_value=[
                {"id": "f1", "step": 1, "status": "pending", "consent_grant_id": "g1"},
                {"id": "f2", "step": 2, "status": "pending", "consent_grant_id": "g1"},
            ]
        )

        db._pool = mock_pool

        await db.record_project_estimate(
            tenant_id="11111111-1111-1111-1111-111111111111",
            contact_id="22222222-2222-2222-2222-222222222222",
            call_log_id="call-123",
            project_type="Badeværelse",
            scope_details="10 m2",
            square_meters=10.0,
            estimated_min_dkk=100000,
            estimated_max_dkk=200000,
            estimated_value_dkk=150000,
            scope_summary="Overslag summary",
            followup_notes="Ingen",
            lead_score=85,
        )

        # Verify SQL delegated to the single fail-closed consent scheduler RPC
        fetched_sqls = [call.args[0] for call in mock_conn.fetch.call_args_list]
        self.assertTrue(
            any("public.schedule_quote_followups" in sql for sql in fetched_sqls),
            "Must delegate follow-up scheduling to public.schedule_quote_followups",
        )


    async def test_update_pipeline_stage_blocks_closed_won(self):
        tenant = {
            "id": "11111111-1111-1111-1111-111111111111",
            "name": "Dansk Byg ApS",
            "default_language": "da-DK",
        }
        contact = {"id": "22222222-2222-2222-2222-222222222222", "preferred_language": "da"}
        db = MagicMock(spec=Database)
        db.update_contact_stage = AsyncMock()
        db.emit_event = AsyncMock()

        agent = CustomerAgent(
            tenant=tenant,
            contact=contact,
            db=db,
            room_name="test-room-closed-won",
            knowledge="Test",
            channel="voice_inbound",
        )
        res = await agent.update_pipeline_stage(
            context=MagicMock(),
            stage="closed_won",
            lead_score=95,
            memory_update="Customer said yes",
        )
        self.assertIn("closed_won", res)
        db.update_contact_stage.assert_not_awaited()
        db.emit_event.assert_not_awaited()

    def test_multilingual_stt_understands_danish_and_english_interruptions(self):
        from config import Config

        cfg = Config(
            livekit_url="wss://example.invalid",
            livekit_api_key="key",
            livekit_api_secret="secret",
            database_url="postgres://user@localhost:5432/db",
            stt_model="deepgram/nova-3",
            llm_model="google/gemini-2.5-flash",
            tts_model="google/chirp3-hd",
            tts_voice="google:da-DK-Chirp3-HD-Leda",
            session_secret="secret",
        )
        proc = SimpleNamespace(userdata={worker_main.VAD_KEY: object()})
        with patch.dict(
            os.environ,
            {
                "AZURE_SPEECH_KEY": "",
                "AZURE_SPEECH_REGION": "",
                "AZURE_SPEECH_ENDPOINT": "",
                "GOOGLE_APPLICATION_CREDENTIALS": "",
                "GOOGLE_CLOUD_TTS_CREDENTIALS": "",
                "GOOGLE_CLOUD_PROJECT": "",
            },
        ):
            session = worker_main.build_session(cfg, "da", proc)

            browser = worker_main.build_session(cfg, "da", proc, browser_customer=True)

        self.assertEqual(browser.options.aec_warmup_duration, 0)
        self.assertFalse(browser.options.interruption["discard_audio_if_uninterruptible"])
        self.assertTrue(session.options.interruption["discard_audio_if_uninterruptible"])
        self.assertEqual(session.stt._opts.language, "multi")
        self.assertEqual(session.stt._opts.extra_kwargs.get("language_hint"), ["da", "en"])

    def test_gemini_tts_model_is_forwarded_to_the_google_plugin(self):
        from config import Config

        cfg = Config(
            livekit_url="wss://example.invalid",
            livekit_api_key="key",
            livekit_api_secret="secret",
            database_url="postgres://user@localhost:5432/db",
            stt_model="deepgram/nova-3",
            llm_model="google/gemini-2.5-flash",
            tts_model="google/gemini-2.5-flash-tts",
            tts_voice="google:Kore",
            session_secret="secret",
        )
        proc = SimpleNamespace(userdata={worker_main.VAD_KEY: object()})
        with patch.dict(
            os.environ,
            {
                "GOOGLE_APPLICATION_CREDENTIALS": "/tmp/not-read-at-construction.json",
                "AZURE_SPEECH_KEY": "",
                "AZURE_SPEECH_REGION": "",
                "AZURE_SPEECH_ENDPOINT": "",
            },
        ):
            session = worker_main.build_session(cfg, "da", proc)

        self.assertEqual(session.tts._opts.voice.name, "Kore")
        self.assertEqual(session.tts._opts.voice.model_name, "gemini-2.5-flash-tts")

    async def test_start_post_consent_recording_fails_safely_without_private_task(self):
        fake_session = SimpleNamespace(
            input=SimpleNamespace(audio=object()),
            output=SimpleNamespace(audio=object()),
        )
        with tempfile.TemporaryDirectory() as tmp:
            ok = await worker_main.start_post_consent_recording(
                fake_session, pathlib.Path(tmp) / "audio.ogg"
            )
            self.assertFalse(ok)

        main_source = (pathlib.Path(worker_main.__file__).resolve()).read_text(encoding="utf-8")
        self.assertIn("allow_interruptions=False", main_source)


if __name__ == "__main__":
    unittest.main()
