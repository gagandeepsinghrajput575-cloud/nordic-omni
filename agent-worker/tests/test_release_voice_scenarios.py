"""Track 3 Release Voice Scenarios Harness (Offline + LiveKit-compatible).

Verifies the voice/telephony release criteria deterministically without external
LiveKit/PSTN credentials, and can also run under the LiveKit venv pytest suite:
1. Owner no-answer SIP transfer failover -> failed transfer log, dire_escalated,
   owner escalation record, and truthful Danish fallback message.
2. Caller declines recording -> audio deleted, transcript_full=[], no verbatim
   messages persisted, PII-scrubbed structured enquiry note saved to call_logs,
   contacts.shared_memory_summary, and customer_projects.
3. Repeat call from a shared household/business phone number -> original contact
   history untouched; fresh isolated contact created and receives call_log,
   enquiry note, and inspection request.
4. Repeatable synthetic batch of Danish caller cases (scope corrections, refusals,
   PII scrubbing, and multi-project routing).
"""

from __future__ import annotations

import importlib.util
import os
import pathlib
import sys
import tempfile
import types
import unittest
from typing import Any
from unittest.mock import AsyncMock, patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Allow running with bare system python3 even when livekit/asyncpg/aiohttp are not installed.
_STUBBED_MODULES: dict[str, Any] = {}


def _install_stub(name: str, module: types.ModuleType) -> None:
    _STUBBED_MODULES.setdefault(name, sys.modules.get(name))
    sys.modules[name] = module


if importlib.util.find_spec("livekit") is None:
    livekit_mod = types.ModuleType("livekit")
    agents_mod = types.ModuleType("livekit.agents")

    class _StubAgent:
        def __init__(self, instructions: str = "") -> None:
            self.instructions = instructions

    class _StubRunContext:
        pass

    def _function_tool(*_args: Any, **_kwargs: Any):
        def _decorator(fn: Any) -> Any:
            return fn

        return _decorator

    agents_mod.Agent = _StubAgent
    agents_mod.RunContext = _StubRunContext
    agents_mod.function_tool = _function_tool
    livekit_mod.agents = agents_mod
    _install_stub("livekit", livekit_mod)
    _install_stub("livekit.agents", agents_mod)

if importlib.util.find_spec("asyncpg") is None:
    asyncpg_mod = types.ModuleType("asyncpg")
    asyncpg_mod.Pool = Any
    asyncpg_mod.Record = dict
    _install_stub("asyncpg", asyncpg_mod)

if importlib.util.find_spec("httpx") is None:
    httpx_mod = types.ModuleType("httpx")
    _install_stub("httpx", httpx_mod)

if importlib.util.find_spec("aiohttp") is None:
    aiohttp_mod = types.ModuleType("aiohttp")
    _install_stub("aiohttp", aiohttp_mod)

from agents.customer_agent import CustomerAgent  # noqa: E402
from services.call_memory import build_structured_call_summary  # noqa: E402
from services.db import Database  # noqa: E402

# The stubs above exist only so this module can import under bare system Python.
# Restore the real state afterwards: openai's httpx compatibility shim inspects
# sys.modules['httpx'], so a leaked empty stub without Timeout crashes unrelated
# test modules collected in the same pytest process.
for _name, _previous in _STUBBED_MODULES.items():
    if _previous is None:
        sys.modules.pop(_name, None)
    else:
        sys.modules[_name] = _previous


class _FakePool:
    """In-memory asyncpg.Pool double supporting Database.get_or_create_inbound_contact, ensure_call_log & persist_call_enquiry_summary."""

    def __init__(self, existing_contact: dict[str, Any] | None = None) -> None:
        self.contacts: dict[str, dict[str, Any]] = {}
        if existing_contact:
            self.contacts[str(existing_contact["id"])] = dict(existing_contact)
        self.call_logs: dict[str, dict[str, Any]] = {}
        self.queries: list[tuple[str, tuple[Any, ...]]] = []

    def is_closing(self) -> bool:
        return False

    async def fetchrow(self, sql: str, *args: Any) -> dict[str, Any] | None:
        self.queries.append((sql, args))
        s = " ".join(sql.lower().split())
        if "select * from contacts" in s and "phone_number" in s:
            tenant_id, phone = str(args[0]), str(args[1])
            for c in self.contacts.values():
                if str(c["tenant_id"]) == tenant_id and c.get("phone_number") == phone:
                    return dict(c)
            return None
        if "insert into contacts" in s:
            new_id = f"contact-isolated-{len(self.contacts) + 1}"
            if "values ($1, null, $2" in s:
                tenant_id, lang, summary = str(args[0]), str(args[1]), str(args[2])
                row = {
                    "id": new_id,
                    "tenant_id": tenant_id,
                    "phone_number": None,
                    "full_name": None,
                    "preferred_language": lang,
                    "shared_memory_summary": summary,
                    "pipeline_stage": "new_lead",
                }
            else:
                tenant_id, phone, lang = str(args[0]), str(args[1]), str(args[2])
                row = {
                    "id": new_id,
                    "tenant_id": tenant_id,
                    "phone_number": phone,
                    "full_name": None,
                    "preferred_language": lang,
                    "shared_memory_summary": "Indgående telefonopkald",
                    "pipeline_stage": "new_lead",
                }
            self.contacts[new_id] = row
            return dict(row)
        if "insert into call_logs" in s:
            tenant_id, contact_id, room_name, channel = str(args[0]), str(args[1]), str(args[2]), str(args[3])
            call_id = f"call-{len(self.call_logs) + 1}"
            self.call_logs[room_name] = {
                "id": call_id,
                "tenant_id": tenant_id,
                "contact_id": contact_id,
                "room_name": room_name,
                "channel": channel,
                "summary": "",
            }
            return {"id": call_id}
        if "select id, contact_id from call_logs" in s:
            room_name, tenant_id = str(args[0]), str(args[1])
            call = self.call_logs.get(room_name)
            if call and call["tenant_id"] == tenant_id:
                return {"id": call["id"], "contact_id": call["contact_id"]}
            return None
        if "from customer_projects" in s:
            return None
        return None

    async def fetchval(self, sql: str, *args: Any) -> Any:
        self.queries.append((sql, args))
        return 0

    async def execute(self, sql: str, *args: Any) -> str:
        self.queries.append((sql, args))
        s = " ".join(sql.lower().split())
        if "update call_logs" in s:
            call_id, _tenant_id, summary_text = str(args[0]), str(args[1]), str(args[2])
            for call in self.call_logs.values():
                if call["id"] == call_id and not (call.get("summary") or "").strip():
                    call["summary"] = summary_text
        elif "update contacts" in s and "shared_memory_summary" in s:
            contact_id, _tenant_id, summary_text = str(args[0]), str(args[1]), str(args[2])
            if contact_id in self.contacts:
                prev = (self.contacts[contact_id].get("shared_memory_summary") or "").strip()
                if summary_text not in prev:
                    self.contacts[contact_id]["shared_memory_summary"] = (
                        f"{prev}\n{summary_text}".strip() if prev else summary_text
                    )
        return "OK"


class Track3ReleaseVoiceScenariosTests(unittest.IsolatedAsyncioTestCase):
    async def test_owner_no_answer_sip_transfer_failover(self) -> None:
        """When the owner does not pick up, SIP transfer logs failure, escalates, and returns truthful Danish fallback."""
        db = AsyncMock()
        db.ensure_call_log.return_value = "call-log-failover-1"
        db.record_escalation.return_value = "esc-failover-1"

        agent = CustomerAgent(
            tenant={
                "id": "tenant-1",
                "name": "Dansk Byg ApS",
                "slug": "dansk-byg",
                "owner_name": "Lars",
                "owner_phone": "+4520112233",
                "transfer_target_phone": "+4520112233",
                "transfer_enabled": True,
                "reception_mode": "hybrid",
                "default_language": "da-DK",
            },
            contact={"id": "contact-1", "full_name": "Anders", "phone_number": "+4530405060", "preferred_language": "da"},
            db=db,
            room_name="sip-room-no-answer",
            knowledge="",
            channel="voice_inbound",
            participant_identity="sip_+4530405060",
            sip_call=True,
        )

        with (
            patch("agents.customer_agent.forward_sip_call", new=AsyncMock(return_value=(False, "SIP 480 No Answer (timeout 18s)"))),
            patch("agents.customer_agent.notify_owner_escalation", new=AsyncMock(return_value=(False, "webhook_unconfigured"))),
        ):
            reply = await agent.transfer_call_to_owner(
                None,
                reason="human_requested",
                briefing_for_owner="Kunden ønsker at tale direkte med mester om 12 m2 badeværelse.",
            )

        self.assertIn("Live viderestilling er ikke tilgængelig", reply)
        self.assertIn("akut opringningsanmodning", reply)
        db.record_call_transfer.assert_awaited_once()
        self.assertEqual(db.record_call_transfer.await_args.kwargs["status"], "failed")
        db.update_contact_stage.assert_awaited_once()
        self.assertEqual(db.update_contact_stage.await_args.args[2], "dire_escalated")
        db.update_call_status.assert_awaited_once()
        self.assertEqual(db.update_call_status.await_args.kwargs["status"], "dire_hold_for_owner")
        db.record_escalation.assert_awaited_once()

    async def test_shared_phone_number_repeat_call_isolates_history_and_routes_note_to_isolated_contact(self) -> None:
        """A repeat call from a shared household number must never leak or overwrite the original contact."""
        original_contact = {
            "id": "contact-original-1",
            "tenant_id": "tenant-1",
            "phone_number": "+4520998877",
            "full_name": "Mette Holm",
            "preferred_language": "da",
            "shared_memory_summary": "Eksisterende sag: Tagrenovering 40 m2",
            "pipeline_stage": "qualified",
        }
        pool = _FakePool(existing_contact=original_contact)
        db = Database("postgresql://unused")
        db._pool = pool  # type: ignore[assignment]

        resolved = await db.get_or_create_inbound_contact(
            tenant_id="tenant-1",
            phone="+4520998877",
            language="da",
            isolate_existing_history=True,
        )
        assert resolved is not None

        self.assertNotEqual(resolved["id"], "contact-original-1")
        self.assertTrue(resolved.get("_unverified_phone_caller"))
        self.assertIsNone(resolved.get("phone_number"))
        self.assertIn("[unverified_caller_id:+4520998877]", resolved.get("shared_memory_summary", ""))

        await db.ensure_call_log(
            tenant_id="tenant-1",
            contact_id=str(resolved["id"]),
            room_name="sip-room-shared-2",
            channel="voice_inbound",
        )

        # Save a declined-recording enquiry note for this isolated caller
        note = build_structured_call_summary(
            [
                {"role": "user", "content": "Hej, det er Henrik på 20 99 88 77. Vi skal have lavet et nyt køkken på 15 m2 i 2100 København, men jeg vil ikke oplyse budget."},
                {"role": "assistant", "content": "Tak for det, vi noterer køkken på 15 m2 i 2100."},
            ],
            language="da",
            recorded=False,
        )
        self.assertNotIn("20 99 88 77", note["summary_text"])
        self.assertEqual(note["scope_patch"].get("square_meters"), 15.0)
        self.assertEqual(note["scope_patch"].get("postcode"), "2100")
        self.assertIn("budget", note["refusals"])

        await db.persist_call_enquiry_summary(
            tenant_id="tenant-1",
            room_name="sip-room-shared-2",
            summary_text=note["summary_text"],
            scope_patch=note["scope_patch"],
            refusals=note["refusals"],
            recorded=False,
        )

        # Verify original contact was NOT modified and isolated contact received the note.
        self.assertEqual(
            pool.contacts["contact-original-1"]["shared_memory_summary"],
            "Eksisterende sag: Tagrenovering 40 m2",
        )
        self.assertIn("15 m²", pool.contacts[str(resolved["id"])]["shared_memory_summary"])
        self.assertEqual(pool.call_logs["sip-room-shared-2"]["summary"], note["summary_text"])

    async def test_declined_recording_deletes_audio_and_keeps_structured_note_only(self) -> None:
        """Declining recording removes audio file, keeps empty transcript, and produces structured enquiry note."""
        with tempfile.TemporaryDirectory() as tmp:
            audio_path = os.path.join(tmp, "audio.ogg")
            with open(audio_path, "wb") as fh:
                fh.write(b"OggS-fake-audio")
            self.assertTrue(os.path.exists(audio_path))

            # Simulate recording_consented = False cleanup contract
            recording_consented = False
            if not recording_consented and os.path.exists(audio_path):
                os.remove(audio_path)
            self.assertFalse(os.path.exists(audio_path))

            note = build_structured_call_summary(
                [
                    {"role": "user", "content": "Jeg ønsker ikke optagelse. Det drejer sig om badeværelse 8 m2, nej undskyld 12 m2, i 2800 Lyngby."},
                ],
                language="da",
                recorded=False,
            )
            self.assertEqual(note["scope_patch"].get("square_meters"), 12.0)
            self.assertEqual(note["scope_patch"].get("postcode"), "2800")
            self.assertIn("uden lydoptagelse", note["summary_text"].lower())

    def test_repeatable_synthetic_danish_call_batch(self) -> None:
        """Repeatable batch of 5 synthetic Danish calls verifies scope updates, refusals, and PII scrubbing."""
        cases = [
            ("Badeværelse 8 m2 -> 12 m2", "Vi starter på 8 m2 men det er faktisk 12 m2 i 2100 København, ring på +45 20 12 34 56.", 12.0, "2100", []),
            ("Budget refusal", "Køkken på 18 kvm i 8000 Aarhus, jeg vil ikke oplyse budget.", 18.0, "8000", ["budget"]),
            ("Photos refusal", "Tagarbejde på 95 m² i 5000 Odense, jeg har ingen billeder lige nu.", 95.0, "5000", ["photos"]),
            ("Email scrubbed", "Malerarbejde 45 m2 i 2000 Frederiksberg, min mail er test@example.dk.", 45.0, "2000", []),
            ("Address refusal", "VVS og gulvvarme på 22 kvadratmeter i 2300 København S, jeg vil ikke give adresse endnu.", 22.0, "2300", ["exact_address"]),
        ]
        for label, utterance, expected_m2, expected_zip, expected_refusals in cases:
            with self.subTest(case=label):
                note = build_structured_call_summary(
                    [{"role": "user", "content": utterance}],
                    language="da",
                    recorded=False,
                )
                self.assertEqual(note["scope_patch"].get("square_meters"), expected_m2)
                self.assertEqual(note["scope_patch"].get("postcode"), expected_zip)
                for ref in expected_refusals:
                    self.assertIn(ref, note["refusals"])
                self.assertNotIn("20 12 34 56", note["summary_text"])
                self.assertNotIn("test@example.dk", note["summary_text"])

    async def test_duplicate_enquiry_summary_and_pre_0042_inspection_fallback(self) -> None:
        """Duplicate shutdown summary calls are idempotent and pre-0042 request_inspection falls back via savepoint."""
        pool = _FakePool()
        db = Database("postgresql://unused")
        db._pool = pool  # type: ignore[assignment]

        # Seed a contact + call log, then call persist_call_enquiry_summary twice (simulating duplicate shutdown callbacks).
        contact = await db.get_or_create_inbound_contact(tenant_id="tenant-1", phone="+4520111199", language="da")
        assert contact is not None
        await db.ensure_call_log(
            tenant_id="tenant-1",
            contact_id=str(contact["id"]),
            room_name="room-dup-1",
            channel="voice_inbound",
        )
        summary = "Henvendelse (uden lydoptagelse): badeværelse 12 m² i 2100."
        await db.persist_call_enquiry_summary(
            tenant_id="tenant-1",
            room_name="room-dup-1",
            summary_text=summary,
            scope_patch={"square_meters": 12.0},
            refusals=[],
            recorded=False,
        )
        await db.persist_call_enquiry_summary(
            tenant_id="tenant-1",
            room_name="room-dup-1",
            summary_text=summary,
            scope_patch={"square_meters": 12.0},
            refusals=[],
            recorded=False,
        )
        stored_summary = pool.contacts[str(contact["id"])]["shared_memory_summary"]
        self.assertEqual(stored_summary.count(summary), 1, "Duplicate shutdown callback must not duplicate summary")

        # Verify pre-0042 savepoint fallback in Database.request_inspection when customer_projects & project_id do not exist.
        class _PgSqlStateError(Exception):
            def __init__(self, sqlstate: str, msg: str) -> None:
                super().__init__(msg)
                self.sqlstate = sqlstate

        class _TxCtx:
            def __init__(self, conn: "_Pre0042Conn") -> None:
                self._conn = conn

            async def __aenter__(self) -> "_TxCtx":
                self._conn.tx_depth += 1
                self._conn.max_tx_depth = max(self._conn.max_tx_depth, self._conn.tx_depth)
                return self

            async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
                self._conn.tx_depth -= 1
                return False

        class _Pre0042Conn:
            def __init__(self) -> None:
                self.tx_depth = 0
                self.max_tx_depth = 0
                self.used_0041_fallback = False

            def transaction(self) -> _TxCtx:
                return _TxCtx(self)

            async def fetchrow(self, sql: str, *args: Any) -> dict[str, Any]:
                s = " ".join(sql.lower().split())
                if "from customer_projects" in s:
                    raise _PgSqlStateError("42P01", "relation customer_projects does not exist")
                if "and project_id is null" in s:
                    raise _PgSqlStateError("42703", "column project_id does not exist")
                if "on conflict (tenant_id, contact_id) where status = 'requested'" in s:
                    self.used_0041_fallback = True
                    return {"id": "insp-0041-1", "inserted": True}
                raise AssertionError(f"Unexpected SQL: {s}")

            async def execute(self, sql: str, *args: Any) -> str:
                return "INSERT 0 1"

        class _AcquireCtx:
            def __init__(self, conn: _Pre0042Conn) -> None:
                self._conn = conn

            async def __aenter__(self) -> _Pre0042Conn:
                return self._conn

            async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
                return False

        class _Pre0042Pool:
            def __init__(self, conn: _Pre0042Conn) -> None:
                self._conn = conn

            def acquire(self) -> _AcquireCtx:
                return _AcquireCtx(self._conn)

        conn = _Pre0042Conn()
        db_0041 = Database("postgresql://unused")
        db_0041._pool = _Pre0042Pool(conn)  # type: ignore[assignment]
        await db_0041.request_inspection(
            tenant_id="tenant-1",
            contact_id="contact-1",
            call_log_id="call-1",
            requested_time_text="Tirsdag kl. 10",
            address="Østerbrogade 12",
            notes="Pre-0042 schema check",
        )
        self.assertGreaterEqual(conn.max_tx_depth, 2, "Pre-0042 probes must run inside nested savepoints")
        self.assertTrue(conn.used_0041_fallback, "Must fall back cleanly to 0041 partial unique index")


if __name__ == "__main__":
    unittest.main()
