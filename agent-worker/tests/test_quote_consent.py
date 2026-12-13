"""Focused Python regressions for VAL-CONSENT-004 (voice quote consent parity).

Runnable with standard library python3 unittest (mocks asyncpg so no live DB
credentials or external network calls are required here; pair with
db/tests/quote_consent_probe.sql on a disposable PostgreSQL DB for full SQL
execution).
"""

from __future__ import annotations

import os
import sys
import types
import unittest
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock

# Allow running under system python3 even when asyncpg is not installed in system site-packages.
if "asyncpg" not in sys.modules:
    fake_asyncpg = types.ModuleType("asyncpg")
    fake_asyncpg.Pool = object
    sys.modules["asyncpg"] = fake_asyncpg

AGENT_WORKER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if AGENT_WORKER_DIR not in sys.path:
    sys.path.insert(0, AGENT_WORKER_DIR)

from services.db import Database  # noqa: E402
from services.phone import normalize_phone  # noqa: E402


class _AsyncCM:
    def __init__(self, value):
        self._value = value

    async def __aenter__(self):
        return self._value

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        return None


class TestVoiceQuoteConsentParity(unittest.IsolatedAsyncioTestCase):
    def _make_db(self, scheduled_rows: list[dict]):
        db = Database(dsn="postgresql://localhost:5432/disposable_test")
        mock_pool = MagicMock()
        mock_conn = AsyncMock()
        mock_pool.acquire = MagicMock(return_value=_AsyncCM(mock_conn))
        mock_conn.transaction = MagicMock(return_value=_AsyncCM(mock_conn))
        mock_conn.execute = AsyncMock(
            side_effect=[
                "UPDATE 1",  # contacts update
                "INSERT 0 1",  # project_estimates insert
                "INSERT 0 1",  # ui_command_events insert
            ]
        )
        mock_conn.fetch = AsyncMock(return_value=scheduled_rows)
        mock_conn.fetchrow = AsyncMock(return_value=None)  # no active project
        db._pool = mock_pool
        return db, mock_conn

    async def test_estimate_persists_with_zero_reminders_when_unconsented(self):
        db, mock_conn = self._make_db(scheduled_rows=[])

        await db.record_project_estimate(
            tenant_id="11111111-1111-1111-1111-111111111111",
            contact_id="22222222-2222-2222-2222-222222222222",
            call_log_id="33333333-3333-3333-3333-333333333333",
            project_type="Tagrenovering",
            scope_details="120 m2 tegltag",
            square_meters=120.0,
            estimated_min_dkk=180000,
            estimated_max_dkk=240000,
            estimated_value_dkk=210000,
            scope_summary="Vejledende overslag",
            followup_notes="Ingen samtykke til SMS",
        )

        # Estimate + contact + UI event all persisted without error
        self.assertEqual(mock_conn.execute.await_count, 3)
        executed_sql = "\n".join(call.args[0] for call in mock_conn.execute.call_args_list)
        self.assertNotIn("INSERT INTO followup_sequences", executed_sql)

        # Single fail-closed DB scheduler RPC was called with +3.5h and +24h offsets
        self.assertEqual(mock_conn.fetch.await_count, 1)
        fetch_args = mock_conn.fetch.call_args.args
        self.assertIn("public.schedule_quote_followups", fetch_args[0])
        self.assertEqual(fetch_args[1], "11111111-1111-1111-1111-111111111111")
        self.assertEqual(fetch_args[2], "22222222-2222-2222-2222-222222222222")
        step1_dt, step2_dt = fetch_args[3], fetch_args[4]
        self.assertAlmostEqual(
            (step2_dt - step1_dt).total_seconds(),
            timedelta(hours=20.5).total_seconds(),
            delta=2.0,
        )

    async def test_estimate_persists_and_returns_two_offsets_when_consented(self):
        db, mock_conn = self._make_db(
            scheduled_rows=[
                {"id": "f1", "step": 1, "status": "pending", "consent_grant_id": "g1"},
                {"id": "f2", "step": 2, "status": "pending", "consent_grant_id": "g1"},
            ]
        )

        await db.record_project_estimate(
            tenant_id="11111111-1111-1111-1111-111111111111",
            contact_id="22222222-2222-2222-2222-222222222222",
            call_log_id="33333333-3333-3333-3333-333333333333",
            project_type="Badeværelse",
            scope_details="10 m2",
            square_meters=10.0,
            estimated_min_dkk=100000,
            estimated_max_dkk=160000,
            estimated_value_dkk=130000,
            scope_summary="Vejledende overslag",
            followup_notes="Samtykke givet",
        )

        self.assertEqual(mock_conn.execute.await_count, 3)
        self.assertEqual(mock_conn.fetch.await_count, 1)
        self.assertIn("public.schedule_quote_followups", mock_conn.fetch.call_args.args[0])

    def test_phone_normalization_matches_sql_and_ts_parity(self):
        self.assertEqual(normalize_phone("+45 31 22 33 44"), "+4531223344")
        self.assertEqual(normalize_phone("0045 31-22-33-44"), "+4531223344")
        self.assertIsNone(normalize_phone("12345"))
        self.assertIsNone(normalize_phone(""))


if __name__ == "__main__":
    unittest.main()
