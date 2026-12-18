"""Regressions for the human_forward SIP handoff fast path in main.py.

The fast path used to mute the AI, try one SIP transfer, and then silently
resume the AI on failure without telling the caller or recording a callback.
It also ignored after-hours policy, gated on the in-conversation
transfer_enabled flag, and muted the caller for an unusable owner number.
"""

from __future__ import annotations

import pathlib
import sys
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import main as worker_main  # noqa: E402

TENANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
CONTACT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
CALL_LOG_ID = "11111111-1111-4111-8111-111111111111"

_DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def _closed_hours():
    return {day: {"closed": True} for day in _DAYS}


def _tenant(**overrides):
    value = {
        "id": TENANT_ID,
        "name": "Dansk Byg & Renovering ApS",
        "slug": "dansk-byg",
        "default_language": "da-DK",
        "owner_name": "Morten Bondo",
        "owner_phone": "+4530405060",
        "owner_email": "morten@danskbyg.dk",
        "reception_mode": "human_forward",
        "transfer_enabled": True,
        "transfer_target_phone": "+4530405060",
    }
    value.update(overrides)
    return value


def _contact():
    return {"id": CONTACT_ID, "full_name": "Anders Jensen", "phone_number": "+4520304050"}


def _make_db():
    db = MagicMock()
    db.record_call_transfer = AsyncMock()
    db.emit_event = AsyncMock()
    db.update_call_status = AsyncMock()
    db.update_contact_stage = AsyncMock()
    db.record_escalation = AsyncMock(return_value="33333333-3333-4333-8333-333333333333")
    db.set_escalation_notification = AsyncMock()
    return db


def _make_session():
    session = MagicMock()
    session.generate_reply = AsyncMock()
    session.input.set_audio_enabled = MagicMock()
    return session


def _make_ctx():
    ctx = MagicMock()
    ctx.room.name = "dansk-byg-sip-123"
    ctx.shutdown = MagicMock()
    return ctx


async def _run_handoff(db, session, ctx, *, tenant=None, participant_identity="sip_+4520304050"):
    return await worker_main.attempt_human_forward_handoff(
        ctx=ctx,
        session=session,
        db=db,
        tenant=tenant or _tenant(),
        contact=_contact(),
        participant_identity=participant_identity,
        channel="voice_inbound",
        call_log_id=CALL_LOG_ID,
    )


class HumanForwardEligibilityTests(unittest.TestCase):
    def test_human_forward_mode_hands_off_even_when_transfer_tool_is_disabled(self):
        # web/src/lib/db/telephony.ts: human_forward forwards regardless of
        # transfer_enabled; that flag only arms the in-conversation tool.
        self.assertTrue(worker_main.human_forward_ready(_tenant(transfer_enabled=False), sip_call=True))

    def test_invalid_owner_number_is_not_eligible(self):
        tenant = _tenant(owner_phone="abc", transfer_target_phone="abc")
        self.assertFalse(worker_main.human_forward_ready(tenant, sip_call=True))

    def test_no_owner_phone_is_not_eligible(self):
        tenant = _tenant(owner_phone="", transfer_target_phone="")
        self.assertFalse(worker_main.human_forward_ready(tenant, sip_call=True))

    def test_browser_webrtc_calls_are_never_forwarded(self):
        self.assertFalse(worker_main.human_forward_ready(_tenant(), sip_call=False))

    def test_enabled_sip_human_forward_call_is_eligible(self):
        self.assertTrue(worker_main.human_forward_ready(_tenant(), sip_call=True))

    def test_after_hours_transfer_is_skipped_when_on_after_hours_is_off(self):
        tenant = _tenant(business_hours=_closed_hours(), transfer_conditions={"on_after_hours": False})
        self.assertFalse(worker_main.human_forward_ready(tenant, sip_call=True))

    def test_after_hours_transfer_is_allowed_when_on_after_hours_is_on(self):
        tenant = _tenant(business_hours=_closed_hours(), transfer_conditions={"on_after_hours": True})
        self.assertTrue(worker_main.human_forward_ready(tenant, sip_call=True))

    def test_unconfigured_hours_do_not_block_the_handoff(self):
        self.assertTrue(worker_main.human_forward_ready(_tenant(business_hours={}), sip_call=True))


class HumanForwardHandoffTests(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_number_early_return_unmutes_without_forwarding(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        tenant = _tenant(owner_phone="abc", transfer_target_phone="abc")
        with patch.object(worker_main, "forward_sip_call", new=AsyncMock()) as forward:
            handed_off, callback_pending = await _run_handoff(db, session, ctx, tenant=tenant)

        self.assertFalse(handed_off)
        self.assertFalse(callback_pending)
        forward.assert_not_awaited()
        session.input.set_audio_enabled.assert_called_with(True)

    async def test_after_hours_skip_unmutes_without_forwarding(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        tenant = _tenant(business_hours=_closed_hours(), transfer_conditions={"on_after_hours": False})
        with patch.object(worker_main, "forward_sip_call", new=AsyncMock()) as forward:
            handed_off, callback_pending = await _run_handoff(db, session, ctx, tenant=tenant)

        self.assertFalse(handed_off)
        self.assertFalse(callback_pending)
        forward.assert_not_awaited()
        session.input.set_audio_enabled.assert_called_with(True)

    async def test_transfer_disabled_still_hands_off_in_human_forward_mode(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        tenant = _tenant(transfer_enabled=False)
        with patch.object(
            worker_main, "forward_sip_call", new=AsyncMock(return_value=(True, "SIP transfer confirmed."))
        ) as forward:
            handed_off, callback_pending = await _run_handoff(db, session, ctx, tenant=tenant)

        self.assertTrue(handed_off)
        self.assertFalse(callback_pending)
        forward.assert_awaited_once()
        ctx.shutdown.assert_called_once_with("human forwarding finished")

    async def test_sip_success_shuts_down_without_escalation(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        with (
            patch.object(
                worker_main, "forward_sip_call", new=AsyncMock(return_value=(True, "SIP transfer confirmed."))
            ) as forward,
            patch.object(worker_main, "notify_owner_escalation", new=AsyncMock(return_value=(True, None))),
        ):
            handed_off, callback_pending = await _run_handoff(db, session, ctx)

        self.assertTrue(handed_off)
        self.assertFalse(callback_pending)
        forward.assert_awaited_once_with(
            "dansk-byg-sip-123", "sip_+4520304050", "+4530405060", ringing_timeout_seconds=12
        )
        db.record_call_transfer.assert_awaited_once()
        self.assertEqual(db.record_call_transfer.await_args.kwargs["status"], "confirmed")
        self.assertEqual(db.update_call_status.await_args.kwargs["status"], "merged_live_with_owner")
        db.record_escalation.assert_not_awaited()
        session.generate_reply.assert_not_awaited()
        session.input.set_audio_enabled.assert_not_called()
        ctx.shutdown.assert_called_once_with("human forwarding finished")

    async def test_sip_failure_records_callback_without_speaking_before_opening(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        with (
            patch.object(
                worker_main, "forward_sip_call", new=AsyncMock(return_value=(False, "Carrier busy"))
            ),
            patch.object(worker_main, "notify_owner_escalation", new=AsyncMock(return_value=(True, None))),
        ):
            handed_off, callback_pending = await _run_handoff(db, session, ctx)

        self.assertFalse(handed_off)
        self.assertTrue(callback_pending)
        ctx.shutdown.assert_not_called()
        db.record_call_transfer.assert_awaited_once()
        self.assertEqual(db.record_call_transfer.await_args.kwargs["status"], "failed")
        db.record_escalation.assert_awaited_once()
        escalation = db.record_escalation.await_args.kwargs
        self.assertEqual(escalation["reason"], "human_requested")
        self.assertEqual(escalation["urgency"], 4)
        self.assertIn("Carrier busy", escalation["briefing"])
        db.set_escalation_notification.assert_awaited_once()
        self.assertEqual(db.update_call_status.await_args.kwargs["status"], "dire_hold_for_owner")
        # The opening has not played yet: the helper must not make the model speak.
        session.generate_reply.assert_not_awaited()
        session.input.set_audio_enabled.assert_called_with(True)

    async def test_sip_failure_still_pends_announcement_when_notification_is_unavailable(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        with (
            patch.object(
                worker_main, "forward_sip_call", new=AsyncMock(return_value=(False, "No route"))
            ),
            patch.object(worker_main, "notify_owner_escalation", new=AsyncMock(return_value=(False, None))),
        ):
            handed_off, callback_pending = await _run_handoff(db, session, ctx)

        self.assertFalse(handed_off)
        self.assertTrue(callback_pending)
        db.record_escalation.assert_awaited_once()
        db.set_escalation_notification.assert_not_awaited()
        session.generate_reply.assert_not_awaited()

    async def test_sip_provider_exception_is_treated_as_failure(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        with (
            patch.object(worker_main, "forward_sip_call", new=AsyncMock(side_effect=RuntimeError("boom"))),
            patch.object(worker_main, "notify_owner_escalation", new=AsyncMock(return_value=(False, None))),
        ):
            handed_off, callback_pending = await _run_handoff(db, session, ctx)

        self.assertFalse(handed_off)
        self.assertTrue(callback_pending)
        db.record_call_transfer.assert_awaited_once()
        self.assertEqual(db.record_call_transfer.await_args.kwargs["status"], "failed")
        db.record_escalation.assert_awaited_once()

    async def test_fallback_briefing_states_after_hours_policy(self):
        db = _make_db()
        session = _make_session()
        ctx = _make_ctx()
        tenant = _tenant(business_hours=_closed_hours(), transfer_conditions={"on_after_hours": True})
        with (
            patch.object(worker_main, "forward_sip_call", new=AsyncMock(return_value=(False, "Carrier busy"))),
            patch.object(worker_main, "notify_owner_escalation", new=AsyncMock(return_value=(False, None))),
        ):
            handed_off, callback_pending = await _run_handoff(db, session, ctx, tenant=tenant)

        self.assertFalse(handed_off)
        self.assertTrue(callback_pending)
        briefing = db.record_escalation.await_args.kwargs["briefing"]
        self.assertIn("After hours", briefing)
        self.assertIn("on_after_hours=allows", briefing)


class HumanForwardAnnouncementTests(unittest.IsolatedAsyncioTestCase):
    async def test_announcement_speaks_once_and_does_not_regreet(self):
        session = _make_session()
        await worker_main.announce_human_forward_failure(session)

        session.generate_reply.assert_awaited_once()
        instructions = session.generate_reply.await_args.kwargs["instructions"]
        self.assertIn("callback", instructions)
        self.assertIn("Do not greet again", instructions)
        self.assertIn("continue helping", instructions)

    def test_announcement_runs_after_the_single_opening(self):
        source = (ROOT / "main.py").read_text()
        entrypoint = source.split("async def entrypoint(", 1)[1]
        self.assertLess(
            entrypoint.index("await play_opening("),
            entrypoint.index("await announce_human_forward_failure("),
        )


if __name__ == "__main__":
    unittest.main()
