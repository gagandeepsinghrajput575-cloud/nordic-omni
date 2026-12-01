"""Tests for live owner SIP transfer tool and truthful fallback behavior."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from agents.customer_agent import CustomerAgent


def _make_db() -> MagicMock:
    db = MagicMock()
    db.ensure_call_log = AsyncMock(return_value="11111111-1111-4111-8111-111111111111")
    db.update_contact_stage = AsyncMock()
    db.record_call_transfer = AsyncMock(return_value="22222222-2222-4222-8222-222222222222")
    db.update_call_status = AsyncMock()
    db.emit_event = AsyncMock()
    db.record_escalation = AsyncMock(return_value="33333333-3333-4333-8333-333333333333")
    db.set_escalation_notification = AsyncMock()
    return db


def _tenant(reception_mode: str = "hybrid", transfer_enabled: bool = True) -> dict:
    return {
        "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "name": "Dansk Byg & Renovering ApS",
        "slug": "dansk-byg",
        "default_language": "da-DK",
        "owner_name": "Morten Bondo",
        "owner_phone": "+4530405060",
        "owner_email": "morten@danskbyg.dk",
        "reception_mode": reception_mode,
        "transfer_enabled": transfer_enabled,
        "transfer_target_phone": "+4530405060",
    }


def _contact() -> dict:
    return {
        "id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "full_name": "Anders Jensen",
        "phone_number": "+4520304050",
        "preferred_language": "da",
    }


def test_sip_live_transfer_confirmed() -> None:
    db = _make_db()
    agent = CustomerAgent(
        tenant=_tenant("hybrid", True),
        contact=_contact(),
        db=db,
        room_name="dansk-byg-sip-123",
        knowledge="",
        channel="voice_inbound",
        participant_identity="sip_+4520304050",
        sip_call=True,
    )

    with patch("agents.customer_agent.forward_sip_call", new=AsyncMock(return_value=(True, "SIP transfer confirmed."))):
        result = asyncio.run(
            agent.transfer_call_to_owner(MagicMock(), "human_requested", "Caller wants to speak with Morten.")
        )

    assert "bekræftet" in result
    db.record_call_transfer.assert_awaited_once()
    assert db.record_call_transfer.await_args.kwargs["status"] == "confirmed"
    assert db.update_call_status.await_args.kwargs["status"] == "merged_live_with_owner"


def test_webrtc_call_falls_back_truthfully_to_owner_callback() -> None:
    db = _make_db()
    agent = CustomerAgent(
        tenant=_tenant("hybrid", True),
        contact=_contact(),
        db=db,
        room_name="dansk-byg_call_123",
        knowledge="",
        channel="voice_instant_webrtc",
        participant_identity="customer_123",
        sip_call=False,
    )

    with patch("agents.customer_agent.notify_owner_escalation", new=AsyncMock(return_value=(False, None))):
        result = asyncio.run(
            agent.transfer_call_to_owner(MagicMock(), "high_value_emergency", "Vandskade i kælder.")
        )

    assert "ikke tilgængelig" in result
    db.record_call_transfer.assert_awaited_once()
    assert db.record_call_transfer.await_args.kwargs["status"] == "fallback_callback"
    db.record_escalation.assert_awaited_once()


def test_failed_sip_transfer_records_single_failure_row_and_escalates() -> None:
    db = _make_db()
    agent = CustomerAgent(
        tenant=_tenant("hybrid", True),
        contact=_contact(),
        db=db,
        room_name="dansk-byg-sip-456",
        knowledge="",
        channel="voice_inbound",
        participant_identity="sip_+4520304050",
        sip_call=True,
    )

    with (
        patch("agents.customer_agent.forward_sip_call", new=AsyncMock(return_value=(False, "Carrier busy"))),
        patch("agents.customer_agent.notify_owner_escalation", new=AsyncMock(return_value=(False, None))),
    ):
        result = asyncio.run(
            agent.transfer_call_to_owner(MagicMock(), "human_requested", "Caller asked for Morten.")
        )

    assert "ikke tilgængelig" in result
    db.record_call_transfer.assert_awaited_once()
    assert db.record_call_transfer.await_args.kwargs["status"] == "failed"
    assert db.update_call_status.await_args.kwargs["status"] == "dire_hold_for_owner"
    db.record_escalation.assert_awaited_once()
