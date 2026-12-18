"""PostgreSQL access for the voice worker.

Replaces `services/supabase_service.py`. Two things are fixed here:

  * `updated_at` is a real datetime, not the literal string "now()" (which
    PostgREST silently rejected before).
  * The dire-escalation flow looks the call log up **by room_name** instead of
    inventing an id with `room_name.replace("call_", "")`.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone, timedelta
from typing import Any, Optional

from services.phone import normalize_phone
from services.retrieval import CUSTOMER_CATEGORIES, voice_facts

import asyncpg

logger = logging.getLogger("omni.db")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _normalized_phone_sql(column: str) -> str:
    """SQL equivalent of services.phone.normalize_phone for indexed columns."""
    digits = f"regexp_replace({column}, '[^0-9]', '', 'g')"
    return (
        f"(CASE WHEN {digits} LIKE '00%' "
        f"THEN '+' || substr({digits}, 3) ELSE '+' || {digits} END)"
    )


class Database:
    def __init__(self, dsn: str) -> None:
        self._dsn = dsn
        self._pool: Optional[asyncpg.Pool] = None
        self._lifecycle_lock = asyncio.Lock()

    async def connect(self) -> None:
        async with self._lifecycle_lock:
            if self._pool is not None:
                return
            try:
                self._pool = await asyncpg.create_pool(
                    self._dsn,
                    min_size=0,
                    max_size=2,
                    command_timeout=10,
                    timeout=10,
                    max_inactive_connection_lifetime=30,
                    server_settings={
                        "application_name": "nordic-omni-worker",
                        "statement_timeout": "10000",
                        "lock_timeout": "2000",
                        "idle_in_transaction_session_timeout": "10000",
                    },
                )
            except BaseException:
                self._pool = None
                raise

    @property
    def is_connected(self) -> bool:
        return self._pool is not None and not self._pool.is_closing()

    async def close(self) -> None:
        async with self._lifecycle_lock:
            pool, self._pool = self._pool, None
            if pool is not None:
                await pool.close()

    @property
    def pool(self) -> asyncpg.Pool:
        if self._pool is None:
            raise RuntimeError("Database.connect() was not awaited")
        return self._pool

    # --- Reads -----------------------------------------------------------------

    async def get_tenant(self, tenant_id: str) -> Optional[dict[str, Any]]:
        row = await self.pool.fetchrow(
            """
            SELECT t.*, c.customer_system_prompt, c.copilot_system_prompt,
                   c.greeting_script, c.escalation_policy, c.voice_id, c.stt_language,
                   c.sound_profile
            FROM tenants t
            LEFT JOIN tenant_agent_config c ON c.tenant_id = t.id
            WHERE t.id = $1
            """,
            tenant_id,
        )
        if not row:
            return None
        d = dict(row)
        for key in ("business_hours", "pricing_catalog", "escalation_policy", "transfer_conditions", "sound_profile"):
            val = d.get(key)
            if isinstance(val, str):
                try:
                    d[key] = json.loads(val)
                except Exception:
                    pass
        return d

    async def get_tenant_by_did(self, did: str) -> Optional[dict[str, Any]]:
        normalized = normalize_phone(did)
        if not normalized:
            return None
        rows = await self.pool.fetch(
            f"""
            SELECT DISTINCT ON (t.id)
                   t.*, c.customer_system_prompt, c.copilot_system_prompt,
                   c.greeting_script, c.escalation_policy, c.voice_id, c.stt_language,
                   c.sound_profile
            FROM tenants t
            LEFT JOIN tenant_agent_config c ON c.tenant_id = t.id
            WHERE (
                {_normalized_phone_sql("t.flynumber_did")} = $1
                OR EXISTS (
                    SELECT 1 FROM telephony_numbers tn
                    WHERE tn.tenant_id = t.id
                      AND tn.status = 'active'
                      AND {_normalized_phone_sql("tn.e164")} = $1
                )
            )
              AND t.status = 'active'
            ORDER BY t.id
            LIMIT 2
            """,
            normalized,
        )
        if not rows:
            return None
        if len(rows) > 1:
            # Two distinct tenants own the same inbound number. Routing to
            # either would put one client's call into another client's CRM, so
            # fail closed and make the misconfiguration visible.
            conflicting = ", ".join(sorted(str(r["id"]) for r in rows))
            logger.error(
                "Inbound DID maps to multiple active tenants (%s); refusing to route",
                conflicting,
            )
            raise RuntimeError(
                "Inbound DID maps to multiple tenants; refusing to route the call"
            )
        tenant = dict(rows[0])
        for key in ("business_hours", "pricing_catalog", "escalation_policy", "transfer_conditions", "sound_profile"):
            value = tenant.get(key)
            if isinstance(value, str):
                try:
                    tenant[key] = json.loads(value)
                except Exception:
                    pass
        return tenant

    async def get_contact(self, contact_id: str, tenant_id: str) -> Optional[dict[str, Any]]:
        row = await self.pool.fetchrow(
            "SELECT * FROM contacts WHERE id = $1 AND tenant_id = $2",
            contact_id,
            tenant_id,
        )
        return dict(row) if row else None

    async def get_contact_by_phone(self, tenant_id: str, phone: str) -> Optional[dict[str, Any]]:
        normalized = normalize_phone(phone)
        if not normalized:
            return None
        row = await self.pool.fetchrow(
            f"""
            SELECT * FROM contacts
            WHERE tenant_id = $1
              AND {_normalized_phone_sql("phone_number")} = $2
            LIMIT 1
            """,
            tenant_id,
            normalized,
        )
        return dict(row) if row else None

    async def get_or_create_inbound_contact(
        self,
        *,
        tenant_id: str,
        phone: str,
        language: str = "da",
        isolate_existing_history: bool = False,
    ) -> Optional[dict[str, Any]]:
        normalized = normalize_phone(phone)
        if not normalized:
            return None
        existing = await self.get_contact_by_phone(tenant_id, normalized)
        if existing:
            if not isolate_existing_history:
                return existing
            # Shared household/business numbers: if an existing contact already has
            # prior conversation history, messages, or a saved name, do NOT mix a new
            # unverified PSTN caller into that lead. Create an isolated unverified
            # inbound contact (phone_number=NULL) until identity is verified.
            prior_summary = str(existing.get("shared_memory_summary") or "").strip()
            has_prior_history = bool(
                (existing.get("full_name") or "").strip()
                or (prior_summary and prior_summary != "Indgående telefonopkald")
            )
            if not has_prior_history:
                msg_count = await self.pool.fetchval(
                    "SELECT count(*) FROM messages WHERE tenant_id = $1 AND contact_id = $2",
                    tenant_id,
                    existing["id"],
                )
                has_prior_history = bool(msg_count and int(msg_count) > 0)
            if not has_prior_history:
                return existing
            isolated = await self.pool.fetchrow(
                """
                INSERT INTO contacts (
                  tenant_id, phone_number, preferred_language, preferred_channel,
                  pipeline_stage, lead_score, shared_memory_summary
                ) VALUES ($1, NULL, $2, 'voice_inbound'::channel_type, 'new_lead', 50, $3)
                RETURNING *
                """,
                tenant_id,
                "da" if language.startswith("da") else "en",
                f"[unverified_caller_id:{normalized}] Indgående telefonopkald (delt/tidligere nummer — afventer verificering)",
            )
            if isolated:
                result = dict(isolated)
                result["_unverified_phone_caller"] = True
                return result
            return existing
        row = await self.pool.fetchrow(
            f"""
            INSERT INTO contacts (
              tenant_id, phone_number, preferred_language, preferred_channel,
              pipeline_stage, lead_score, shared_memory_summary
            ) VALUES ($1, $2, $3, 'voice_inbound'::channel_type, 'new_lead', 50,
                      'Indgående telefonopkald')
            ON CONFLICT (tenant_id, {_normalized_phone_sql("phone_number")})
              WHERE phone_number IS NOT NULL
              DO NOTHING
            RETURNING *
            """,
            tenant_id,
            normalized,
            "da" if language.startswith("da") else "en",
        )
        if row:
            return dict(row)
        # Another worker inserted the same caller between SELECT and INSERT.
        return await self.get_contact_by_phone(tenant_id, normalized)

    async def get_recent_messages(
        self, tenant_id: str, contact_id: str, limit: int = 12
    ) -> list[dict[str, Any]]:
        rows = await self.pool.fetch(
            """
            SELECT sender, channel::text AS channel, content, created_at
            FROM (
              SELECT sender, channel, content, created_at
              FROM messages
              WHERE tenant_id = $1 AND contact_id = $2
              ORDER BY created_at DESC
              LIMIT $3
            ) recent
            ORDER BY created_at ASC
            """,
            tenant_id,
            contact_id,
            max(1, min(30, limit)),
        )
        return [dict(row) for row in rows]

    async def persist_transcript_messages(
        self, *, tenant_id: str, room_name: str, turns: list[dict[str, Any]]
    ) -> None:
        if not turns:
            return
        call = await self.pool.fetchrow(
            """
            SELECT id, contact_id, channel::text AS channel
            FROM call_logs WHERE room_name = $1 AND tenant_id = $2 LIMIT 1
            """,
            room_name,
            tenant_id,
        )
        if not call or not call["contact_id"]:
            return
        channel = (
            "voice_inbound"
            if str(call["channel"]) == "voice_inbound"
            else "voice_instant_webrtc"
        )
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                for index, turn in enumerate(turns):
                    role = str(turn.get("role") or "")
                    if role not in ("assistant", "user"):
                        continue
                    content = str(turn.get("content") or "").strip()
                    if not content:
                        continue
                    sender = "ai" if role == "assistant" else "customer"
                    direction = "outbound" if role == "assistant" else "inbound"
                    await conn.execute(
                        """
                        INSERT INTO messages
                          (tenant_id, contact_id, channel, direction, sender,
                           content, external_id, metadata)
                        VALUES ($1,$2,$3::channel_type,$4,$5,$6,$7,$8::jsonb)
                        ON CONFLICT DO NOTHING
                        """,
                        tenant_id,
                        call["contact_id"],
                        channel,
                        direction,
                        sender,
                        content[:8000],
                        f"call:{call['id']}:{index}",
                        json.dumps({"callLogId": str(call["id"]), "source": "voice"}),
                    )

    async def record_escalation(
        self,
        *,
        tenant_id: str,
        contact_id: str,
        channel: str,
        reason: str,
        urgency: int,
        briefing: str,
        payload: dict[str, Any],
    ) -> str:
        row = await self.pool.fetchrow(
            """
            INSERT INTO conversation_escalations
              (tenant_id, contact_id, channel, reason, urgency, briefing, payload)
            SELECT $1,$2,$3,$4,$5,$6,$7::jsonb
            WHERE EXISTS (
              SELECT 1 FROM contacts WHERE id = $2 AND tenant_id = $1
            )
            RETURNING id
            """,
            tenant_id,
            contact_id,
            channel,
            reason,
            max(1, min(5, urgency)),
            briefing[:1200],
            json.dumps(payload),
        )
        if not row:
            raise RuntimeError("escalation contact is outside the worker tenant")
        return str(row["id"])

    async def set_escalation_notification(
        self, escalation_id: str, *, tenant_id: str, delivered: bool, error: Optional[str] = None
    ) -> None:
        await self.pool.execute(
            """
            UPDATE conversation_escalations
               SET n8n_status = $3,
                   n8n_error = $4,
                   status = CASE WHEN $3::text = 'delivered' THEN 'notified' ELSE status END
             WHERE id = $1 AND tenant_id = $2
            """,
            escalation_id,
            tenant_id,
            "delivered" if delivered else "failed",
            error[:500] if error else None,
        )

    async def get_knowledge(self, tenant_id: str, query: str = "") -> str:
        rows = await self.pool.fetch(
            """
            SELECT title, content, category FROM knowledge_items
            WHERE tenant_id = $1 AND is_active = true AND category = ANY($2::text[])
            ORDER BY priority DESC, category, title, id
            """,
            tenant_id, list(CUSTOMER_CATEGORIES),
        )
        facts = voice_facts(rows, query)
        labels = {"owner_preference": "[Owner Rule] ", "researched_resource": "[Researched Resource] "}
        return "\n".join(f"- {labels.get(r['category'], '')}{r['title']}: {r['content']}" for r in facts) or "No knowledge items configured."

    async def demo_seconds_remaining(self, tenant_id: str) -> int:
        used = await self.pool.fetchval(
            "SELECT COALESCE(SUM(duration_seconds), 0) FROM call_logs WHERE tenant_id = $1",
            tenant_id,
        )
        return max(0, 35 * 60 - int(used))

    async def ensure_call_log(
        self, *, tenant_id: str, contact_id: str, room_name: str, channel: str
    ) -> str:
        """Atomically claim a room without reviving a terminal call.

        The single upsert removes the SELECT/INSERT unique-key race with token
        creation and repeated tool calls. The conflict predicate also prevents
        a room-name collision from crossing tenant or contact boundaries.
        """
        row = await self.pool.fetchrow(
            """
            INSERT INTO call_logs (tenant_id, contact_id, room_name, channel, status)
            SELECT $1, $2, $3, $4, 'in_progress'
            WHERE EXISTS (
              SELECT 1 FROM contacts WHERE id = $2 AND tenant_id = $1
            )
            ON CONFLICT (room_name) DO UPDATE
               SET status = CASE
                     WHEN call_logs.status IN ('completed', 'missed')
                     THEN call_logs.status ELSE 'in_progress'::call_status END,
                   updated_at = CASE
                     WHEN call_logs.status IN ('completed', 'missed')
                     THEN call_logs.updated_at ELSE now() END
             WHERE call_logs.tenant_id = $1
               AND call_logs.contact_id = $2
            RETURNING id
            """,
            tenant_id,
            contact_id,
            room_name,
            channel,
        )
        if not row:
            raise RuntimeError("call room conflicts with another tenant or contact")
        return str(row["id"])

    # --- Writes ----------------------------------------------------------------

    async def update_contact_stage(
        self, contact_id: str, tenant_id: str, stage: str, lead_score: int, memory_update: str
    ) -> None:
        await self.pool.execute(
            """
            UPDATE contacts
               SET pipeline_stage = CASE
                     WHEN pipeline_stage IN ('closed_won', 'closed_lost') THEN pipeline_stage
                     WHEN $3::pipeline_stage = 'dire_escalated' THEN 'dire_escalated'::pipeline_stage
                     WHEN pipeline_stage IN ('booked', 'dire_escalated') THEN pipeline_stage
                     WHEN pipeline_stage = 'qualified'
                      AND $3::pipeline_stage IN ('new_lead', 'contacted') THEN pipeline_stage
                     WHEN pipeline_stage = 'contacted'
                      AND $3::pipeline_stage = 'new_lead' THEN pipeline_stage
                     ELSE $3::pipeline_stage
                   END,
                   lead_score = $4,
                   shared_memory_summary = CASE
                     WHEN nullif(trim($5), '') IS NULL THEN shared_memory_summary
                     ELSE right(concat_ws(E'\n', nullif(shared_memory_summary, ''), $5::text), 12000)
                   END,
                   updated_at = $6
             WHERE id = $1 AND tenant_id = $2
            """,
            contact_id,
            tenant_id,
            stage,
            lead_score,
            memory_update,
            _now(),
        )

    async def fetch_tenant_cost_ledger(self, tenant_id: str) -> dict[str, Any] | None:
        """Fetch normalized enterprise unit-economics ledger for a tenant, if configured."""
        async with self.pool.acquire() as conn:
            templates = await conn.fetch(
                """
                SELECT id, catalog_item_id, name, trade_type, pricing_unit,
                       default_scope_value::float8, min_scope_value::float8, max_scope_value::float8,
                       bom_material_rules, labor_rules, fleet_rules, subcontractor_rules,
                       curing_days_base, lead_time_days_base, inclusions_da, exclusions_da,
                       risk_adders, emergency_supported, min_charge_ex_vat_dkk::float8,
                       target_gross_margin_override::float8
                  FROM trade_job_templates
                 WHERE tenant_id = $1 AND is_active = true
                """,
                tenant_id,
            )
            if not templates:
                return None
            profile = await conn.fetchrow(
                """
                SELECT vat_rate::float8, default_target_gross_margin::float8,
                       default_material_markup_pct::float8, default_waste_factor_pct::float8,
                       default_subcontractor_markup_pct::float8, overhead_allocation_pct::float8,
                       default_contingency_pct::float8, uncertainty_band_pct::float8,
                       billable_hours_per_day::float8, emergency_overtime_multiplier::float8
                  FROM tenant_economic_profiles
                 WHERE tenant_id = $1 AND is_active = true
                 ORDER BY version DESC
                 LIMIT 1
                """,
                tenant_id,
            )
            materials = await conn.fetch(
                """
                SELECT supplier_name, supplier_sku, canonical_category, name, base_unit,
                       net_unit_cost_dkk::float8, default_waste_pct::float8
                  FROM supplier_materials
                 WHERE tenant_id = $1 AND is_active = true
                 ORDER BY effective_from DESC, created_at DESC
                """,
                tenant_id,
            )
            labor_roles = await conn.fetch(
                """
                SELECT role_code, role_name, base_hourly_wage_dkk::float8,
                       effective_billable_cost_per_hour_dkk::float8,
                       utilization_rate::float8,
                       overtime_multiplier::float8,
                       true AS prefer_ok25_decomposition
                  FROM labor_roles
                 WHERE tenant_id = $1 AND is_active = true
                """,
                tenant_id,
            )
            fleet_profiles = await conn.fetch(
                """
                SELECT vehicle_class, label, fixed_dispatch_fee_dkk::float8,
                       variable_dkk_per_km::float8, parking_toll_default_dkk::float8
                  FROM fleet_cost_profiles
                 WHERE tenant_id = $1 AND is_active = true
                """,
                tenant_id,
            )
            subcontractors = await conn.fetch(
                """
                SELECT rate_code, label, unit, unit_cost_ex_vat_dkk::float8,
                       markup_pct_override::float8
                  FROM subcontractor_rates
                 WHERE tenant_id = $1 AND is_active = true
                """,
                tenant_id,
            )
            try:
                lessons = await conn.fetch(
                    """
                    SELECT id::text, catalog_item_id, mistake_summary, correction_rule,
                           adjustment_pct::float8, fixed_adder_ex_vat_dkk::float8
                      FROM quote_pricing_lessons
                     WHERE tenant_id = $1 AND is_active = true
                     ORDER BY created_at DESC
                     LIMIT 25
                    """,
                    tenant_id,
                )
            except Exception:
                lessons = []
            return {
                "profile": dict(profile) if profile else {},
                "materials": [dict(r) for r in materials],
                "labor_roles": [dict(r) for r in labor_roles],
                "fleet_profiles": [dict(r) for r in fleet_profiles],
                "subcontractors": [dict(r) for r in subcontractors],
                "templates": [dict(r) for r in templates],
                "pricing_lessons": [dict(r) for r in lessons],
            }

    async def record_project_estimate(
        self, *, tenant_id: str, contact_id: str, call_log_id: str,
        project_type: str, scope_details: str, square_meters: Optional[float],
        estimated_min_dkk: float, estimated_max_dkk: float, estimated_value_dkk: float,
        scope_summary: str, followup_notes: str, lead_score: int = 85,
        estimated_hours_min: Optional[float] = None,
        estimated_hours_max: Optional[float] = None,
        calendar_days_min: Optional[int] = None,
        calendar_days_max: Optional[int] = None,
        contingency_min_dkk: Optional[float] = None,
        contingency_max_dkk: Optional[float] = None,
        risk_factors: Optional[list[dict[str, Any]]] = None,
    ) -> None:
        """Persist estimate history and the headline CRM value atomically."""
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                # Resolve the contact's active project inside a savepoint so a
                # pre-0042 schema (no customer_projects) never aborts the turn.
                project_id: Optional[str] = None
                try:
                    async with conn.transaction():
                        proj_row = await conn.fetchrow(
                            """
                            SELECT id::text AS id
                              FROM customer_projects
                             WHERE tenant_id = $1 AND contact_id = $2 AND status = 'active'
                             ORDER BY updated_at DESC, created_at DESC
                             LIMIT 1
                            """,
                            tenant_id,
                            contact_id,
                        )
                        if proj_row and proj_row["id"]:
                            project_id = str(proj_row["id"])
                except Exception:
                    project_id = None

                contact_update = await conn.execute(
                    """
                    UPDATE contacts
                       SET estimated_value_dkk = $3,
                           pipeline_stage = CASE
                             WHEN pipeline_stage IN ('new_lead', 'contacted', 'qualified')
                             THEN 'qualified'::pipeline_stage ELSE pipeline_stage END,
                           lead_score = GREATEST(lead_score, $4),
                           shared_memory_summary = right(
                             concat_ws(E'\n', nullif(shared_memory_summary, ''), $5::text), 12000),
                           updated_at = $6
                     WHERE id = $1 AND tenant_id = $2
                    """,
                    contact_id, tenant_id, estimated_value_dkk, lead_score, scope_summary, _now(),
                )
                if contact_update != "UPDATE 1":
                    raise RuntimeError("estimate contact is outside the worker tenant")

                if project_id:
                    estimate_insert = await conn.execute(
                        """
                        INSERT INTO project_estimates (
                          tenant_id, contact_id, project_id, call_log_id, project_type, scope_details,
                          square_meters, estimated_min_dkk, estimated_max_dkk,
                          estimated_value_dkk, followup_notes,
                          estimated_hours_min, estimated_hours_max,
                          calendar_days_min, calendar_days_max,
                          contingency_min_dkk, contingency_max_dkk, risk_factors_json
                        )
                        SELECT $1,$2,$18::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb
                        WHERE $3::uuid IS NULL OR EXISTS (
                          SELECT 1 FROM call_logs
                          WHERE id = $3 AND tenant_id = $1 AND contact_id = $2
                        )
                        """,
                        tenant_id, contact_id, call_log_id, project_type, scope_details,
                        square_meters, estimated_min_dkk, estimated_max_dkk,
                        estimated_value_dkk, followup_notes,
                        estimated_hours_min, estimated_hours_max,
                        calendar_days_min, calendar_days_max,
                        contingency_min_dkk, contingency_max_dkk,
                        json.dumps(risk_factors or []), project_id,
                    )
                else:
                    estimate_insert = await conn.execute(
                        """
                        INSERT INTO project_estimates (
                          tenant_id, contact_id, call_log_id, project_type, scope_details,
                          square_meters, estimated_min_dkk, estimated_max_dkk,
                          estimated_value_dkk, followup_notes,
                          estimated_hours_min, estimated_hours_max,
                          calendar_days_min, calendar_days_max,
                          contingency_min_dkk, contingency_max_dkk, risk_factors_json
                        )
                        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb
                        WHERE $3::uuid IS NULL OR EXISTS (
                          SELECT 1 FROM call_logs
                          WHERE id = $3 AND tenant_id = $1 AND contact_id = $2
                        )
                        """,
                        tenant_id, contact_id, call_log_id, project_type, scope_details,
                        square_meters, estimated_min_dkk, estimated_max_dkk,
                        estimated_value_dkk, followup_notes,
                        estimated_hours_min, estimated_hours_max,
                        calendar_days_min, calendar_days_max,
                        contingency_min_dkk, contingency_max_dkk,
                        json.dumps(risk_factors or []),
                    )
                if estimate_insert != "INSERT 0 1":
                    raise RuntimeError("estimate call log is outside the worker tenant/contact")

                if project_id:
                    # Keep the project's own estimate fields authoritative, the
                    # same way web recordChatEstimate does. Best-effort: a
                    # pre-0042 shape must not fail the estimate.
                    try:
                        async with conn.transaction():
                            await conn.execute(
                                """
                                UPDATE customer_projects
                                   SET project_type = COALESCE(NULLIF($4, ''), project_type),
                                       estimated_min_dkk = $5,
                                       estimated_max_dkk = $6,
                                       estimated_value_dkk = $7,
                                       pipeline_stage = CASE
                                         WHEN pipeline_stage IN ('new_lead', 'contacted', 'qualified')
                                         THEN 'qualified'::pipeline_stage ELSE pipeline_stage END,
                                       updated_at = now()
                                 WHERE id = $1::uuid AND tenant_id = $2 AND contact_id = $3
                                """,
                                project_id, tenant_id, contact_id, project_type,
                                estimated_min_dkk, estimated_max_dkk, estimated_value_dkk,
                            )
                    except Exception:
                        pass

                await conn.execute(
                    """
                    INSERT INTO ui_command_events (tenant_id, command_type, payload)
                    VALUES ($1, 'PROJECT_ESTIMATE_RECORDED', $2::jsonb)
                    """,
                    tenant_id,
                    json.dumps({"contactId": contact_id, "callLogId": call_log_id,
                                "projectId": project_id,
                                "estimatedValueDkk": estimated_value_dkk}),
                )
                # Fail-closed timed follow-up scheduling (+3.5h and +24h) via the single DB rule.
                # Persists the estimate with zero pending reminders unless an active same-tenant
                # SMS consent grant exists for the contact's current normalized phone endpoint.
                now_dt = _now()
                step1_dt = now_dt + timedelta(hours=3.5)
                step2_dt = now_dt + timedelta(hours=24)
                await conn.fetch(
                    """
                    SELECT id, step, status, consent_grant_id, scheduled_at
                      FROM public.schedule_quote_followups(
                        $1::uuid,
                        $2::uuid,
                        'sms'::varchar,
                        $3::timestamptz,
                        $5::jsonb,
                        $4::timestamptz,
                        $6::jsonb,
                        'quote_followup'::varchar
                      )
                    """,
                    tenant_id,
                    contact_id,
                    step1_dt,
                    step2_dt,
                    json.dumps({"projectType": project_type, "step": 1, "source": "voice_worker"}),
                    json.dumps({"projectType": project_type, "step": 2, "source": "voice_worker"}),
                )

    async def request_inspection(
        self, *, tenant_id: str, contact_id: str, call_log_id: str,
        requested_time_text: str, address: str, notes: str, status: str = "requested",
        project_id: Optional[str] = None,
    ) -> None:
        """Record or update a single pending inspection request per project without duplicating."""
        clean_time = (requested_time_text or "").strip()
        clean_address = (address or "").strip()
        clean_notes = (notes or "").strip()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                resolved_project_id = project_id
                if resolved_project_id is None:
                    # Prefer the contact's latest active project if migration 0042 is applied.
                    # Isolate in a nested savepoint so pre-0042 schemas (missing customer_projects)
                    # never put the outer transaction into an aborted state (25P02).
                    try:
                        async with conn.transaction():
                            proj_row = await conn.fetchrow(
                                """
                                SELECT id::text AS id
                                  FROM customer_projects
                                 WHERE tenant_id = $1 AND contact_id = $2 AND status = 'active'
                                 ORDER BY updated_at DESC, created_at DESC
                                 LIMIT 1
                                """,
                                tenant_id,
                                contact_id,
                            )
                            if proj_row and proj_row["id"]:
                                resolved_project_id = str(proj_row["id"])
                    except Exception:
                        resolved_project_id = None

                if resolved_project_id is not None:
                    row = await conn.fetchrow(
                        """
                        INSERT INTO inspection_requests (
                          tenant_id, contact_id, project_id, call_log_id, requested_time_text,
                          address, notes, status
                        )
                        SELECT $1, $2, $3::uuid, $4, $5, $6, $7, $8
                        WHERE EXISTS (
                          SELECT 1 FROM contacts WHERE id = $2 AND tenant_id = $1
                        )
                          AND ($4::uuid IS NULL OR EXISTS (
                            SELECT 1 FROM call_logs
                            WHERE id = $4 AND tenant_id = $1 AND contact_id = $2
                          ))
                        ON CONFLICT (tenant_id, contact_id, project_id)
                          WHERE status = 'requested' AND project_id IS NOT NULL
                        DO UPDATE SET
                          call_log_id = COALESCE(EXCLUDED.call_log_id, inspection_requests.call_log_id),
                          requested_time_text = COALESCE(NULLIF(EXCLUDED.requested_time_text, ''), inspection_requests.requested_time_text),
                          address = COALESCE(NULLIF(EXCLUDED.address, ''), inspection_requests.address),
                          notes = CASE
                            WHEN EXCLUDED.notes = '' THEN inspection_requests.notes
                            WHEN inspection_requests.notes = '' THEN EXCLUDED.notes
                            WHEN position(EXCLUDED.notes in inspection_requests.notes) > 0 THEN inspection_requests.notes
                            ELSE left(inspection_requests.notes || E'\\n' || EXCLUDED.notes, 2000)
                          END,
                          updated_at = now()
                        RETURNING id, (xmax = 0) AS inserted
                        """,
                        tenant_id, contact_id, resolved_project_id, call_log_id,
                        clean_time, clean_address, clean_notes, status,
                    )
                else:
                    try:
                        async with conn.transaction():
                            row = await conn.fetchrow(
                                """
                                INSERT INTO inspection_requests (
                                  tenant_id, contact_id, call_log_id, requested_time_text,
                                  address, notes, status
                                )
                                SELECT $1, $2, $3, $4, $5, $6, $7
                                WHERE EXISTS (
                                  SELECT 1 FROM contacts WHERE id = $2 AND tenant_id = $1
                                )
                                  AND ($3::uuid IS NULL OR EXISTS (
                                    SELECT 1 FROM call_logs
                                    WHERE id = $3 AND tenant_id = $1 AND contact_id = $2
                                  ))
                                ON CONFLICT (tenant_id, contact_id)
                                  WHERE status = 'requested' AND project_id IS NULL
                                DO UPDATE SET
                                  call_log_id = COALESCE(EXCLUDED.call_log_id, inspection_requests.call_log_id),
                                  requested_time_text = COALESCE(NULLIF(EXCLUDED.requested_time_text, ''), inspection_requests.requested_time_text),
                                  address = COALESCE(NULLIF(EXCLUDED.address, ''), inspection_requests.address),
                                  notes = CASE
                                    WHEN EXCLUDED.notes = '' THEN inspection_requests.notes
                                    WHEN inspection_requests.notes = '' THEN EXCLUDED.notes
                                    WHEN position(EXCLUDED.notes in inspection_requests.notes) > 0 THEN inspection_requests.notes
                                    ELSE left(inspection_requests.notes || E'\\n' || EXCLUDED.notes, 2000)
                                  END,
                                  updated_at = now()
                                RETURNING id, (xmax = 0) AS inserted
                                """,
                                tenant_id, contact_id, call_log_id,
                                clean_time, clean_address, clean_notes, status,
                            )
                    except Exception as exc:
                        sqlstate = getattr(exc, "sqlstate", None)
                        if sqlstate not in ("42703", "42P10"):
                            raise
                        # Pre-0042 schema fallback (0041 partial unique index without project_id).
                        row = await conn.fetchrow(
                            """
                            INSERT INTO inspection_requests (
                              tenant_id, contact_id, call_log_id, requested_time_text,
                              address, notes, status
                            )
                            SELECT $1, $2, $3, $4, $5, $6, $7
                            WHERE EXISTS (
                              SELECT 1 FROM contacts WHERE id = $2 AND tenant_id = $1
                            )
                              AND ($3::uuid IS NULL OR EXISTS (
                                SELECT 1 FROM call_logs
                                WHERE id = $3 AND tenant_id = $1 AND contact_id = $2
                              ))
                            ON CONFLICT (tenant_id, contact_id)
                              WHERE status = 'requested'
                            DO UPDATE SET
                              call_log_id = COALESCE(EXCLUDED.call_log_id, inspection_requests.call_log_id),
                              requested_time_text = COALESCE(NULLIF(EXCLUDED.requested_time_text, ''), inspection_requests.requested_time_text),
                              address = COALESCE(NULLIF(EXCLUDED.address, ''), inspection_requests.address),
                              notes = CASE
                                WHEN EXCLUDED.notes = '' THEN inspection_requests.notes
                                WHEN inspection_requests.notes = '' THEN EXCLUDED.notes
                                WHEN position(EXCLUDED.notes in inspection_requests.notes) > 0 THEN inspection_requests.notes
                                ELSE left(inspection_requests.notes || E'\\n' || EXCLUDED.notes, 2000)
                              END,
                              updated_at = now()
                            RETURNING id, (xmax = 0) AS inserted
                            """,
                            tenant_id, contact_id, call_log_id,
                            clean_time, clean_address, clean_notes, status,
                        )
                if not row:
                    raise RuntimeError("inspection contact/call is outside the worker tenant")
                await conn.execute(
                    """
                    INSERT INTO ui_command_events (tenant_id, command_type, payload)
                    VALUES ($1, 'INSPECTION_REQUESTED', $2::jsonb)
                    """,
                    tenant_id,
                    json.dumps({
                        "contactId": contact_id,
                        "projectId": resolved_project_id,
                        "callLogId": call_log_id,
                        "status": status,
                        "deduplicated": not bool(row["inserted"]),
                    }),
                )

    async def update_call_status(
        self,
        *,
        room_name: str,
        tenant_id: str,
        status: str,
        dire_reason: Optional[str] = None,
        briefing: Optional[str] = None,
    ) -> None:
        await self.pool.execute(
            """
            UPDATE call_logs
               SET status = $3::call_status,
                   dire_reason = COALESCE($4::dire_reason, dire_reason),
                   summary = COALESCE($5, summary),
                   updated_at = $6
             WHERE room_name = $1 AND tenant_id = $2
               AND status NOT IN ('completed', 'missed')
            """,
            room_name,
            tenant_id,
            status,
            dire_reason,
            briefing,
            _now(),
        )

    async def finalise_call(
        self,
        *,
        tenant_id: str,
        room_name: str,
        status: str,
        turns: list[dict[str, Any]],
        duration: int,
    ) -> None:
        await self.pool.execute(
            """
            UPDATE call_logs
                   SET status = CASE
                     WHEN status IN ('completed', 'missed') THEN status
                     WHEN status = 'merged_live_with_owner' THEN status
                     WHEN status = 'dire_hold_for_owner' THEN status
                     ELSE $3::call_status END,
                   transcript_full = CASE
                     WHEN jsonb_array_length(transcript_full) > 0
                      AND jsonb_array_length($4::jsonb) = 0
                     THEN transcript_full ELSE $4::jsonb END,
                   duration_seconds = GREATEST(duration_seconds, $5),
                   updated_at = now()
             WHERE room_name = $1 AND tenant_id = $2
            """,
            room_name,
            tenant_id,
            status,
            json.dumps(turns),
            max(0, duration),
        )

    async def persist_call_enquiry_summary(
        self,
        *,
        tenant_id: str,
        room_name: str,
        summary_text: str,
        scope_patch: dict[str, Any],
        refusals: list[str],
        recorded: bool = False,
    ) -> None:
        """Persist a concise, non-verbatim call enquiry note without storing transcript text.

        - Preserves any existing call_logs.summary (e.g. transfer/escalation briefing).
        - Appends the structured note to contacts.shared_memory_summary (deduplicated).
        - Merges structured scope/refusals into the latest active customer_projects row
          when migration 0042 is present (gracefully skipped on pre-0042 schemas).
        """
        clean_summary = (summary_text or "").strip()[:600]
        if not clean_summary:
            return
        call = await self.pool.fetchrow(
            """
            SELECT id, contact_id
              FROM call_logs
             WHERE room_name = $1 AND tenant_id = $2
             LIMIT 1
            """,
            room_name,
            tenant_id,
        )
        if not call:
            return

        await self.pool.execute(
            """
            UPDATE call_logs
               SET summary = COALESCE(NULLIF(trim(summary), ''), $3),
                   updated_at = now()
             WHERE id = $1 AND tenant_id = $2
            """,
            call["id"],
            tenant_id,
            clean_summary,
        )

        contact_id = call["contact_id"]
        if not contact_id:
            return

        await self.pool.execute(
            """
            UPDATE contacts
               SET shared_memory_summary = CASE
                     WHEN shared_memory_summary IS NULL OR trim(shared_memory_summary) = '' THEN $3
                     WHEN position($3 in shared_memory_summary) > 0 THEN shared_memory_summary
                     ELSE right(shared_memory_summary || E'\n' || $3, 12000)
                   END,
                   updated_at = now()
             WHERE id = $1 AND tenant_id = $2
            """,
            contact_id,
            tenant_id,
            clean_summary,
        )

        if scope_patch or refusals:
            try:
                proj = await self.pool.fetchrow(
                    """
                    SELECT id, current_scope_json, refusals_json
                      FROM customer_projects
                     WHERE tenant_id = $1 AND contact_id = $2 AND status = 'active'
                     ORDER BY updated_at DESC, created_at DESC
                     LIMIT 1
                    """,
                    tenant_id,
                    contact_id,
                )
                if proj:
                    existing_scope = proj["current_scope_json"]
                    if isinstance(existing_scope, str):
                        try:
                            existing_scope = json.loads(existing_scope)
                        except Exception:
                            existing_scope = {}
                    merged_scope = dict(existing_scope) if isinstance(existing_scope, dict) else {}
                    merged_scope.update(scope_patch or {})

                    existing_refusals = proj["refusals_json"]
                    if isinstance(existing_refusals, str):
                        try:
                            existing_refusals = json.loads(existing_refusals)
                        except Exception:
                            existing_refusals = []
                    merged_refusals = list(existing_refusals) if isinstance(existing_refusals, list) else []
                    for r in refusals or []:
                        if r and r not in merged_refusals:
                            merged_refusals.append(r)

                    await self.pool.execute(
                        """
                        UPDATE customer_projects
                           SET current_scope_json = $3::jsonb,
                               refusals_json = $4::jsonb,
                               updated_at = now()
                         WHERE id = $1 AND tenant_id = $2
                        """,
                        proj["id"],
                        tenant_id,
                        json.dumps(merged_scope),
                        json.dumps(merged_refusals),
                    )
            except Exception:
                # Gracefully skip on pre-0042 schemas without customer_projects.
                pass

    async def emit_event(self, tenant_id: str, command_type: str, payload: dict[str, Any]) -> None:
        await self.pool.execute(
            """
            INSERT INTO ui_command_events (tenant_id, command_type, payload)
            VALUES ($1, $2, $3::jsonb)
            """,
            tenant_id,
            command_type,
            json.dumps(payload),
        )

    async def record_call_transfer(
        self,
        *,
        tenant_id: str,
        call_log_id: Optional[str],
        contact_id: Optional[str],
        room_name: str,
        participant_identity: Optional[str],
        target_phone: str,
        initiated_by: str,
        reason: str,
        status: str,
        detail: str = "",
    ) -> Optional[str]:
        """Persist a call transfer attempt into call_transfers (gracefully skips if 0026 not yet applied)."""
        try:
            row = await self.pool.fetchrow(
                """
                INSERT INTO call_transfers (
                  tenant_id, call_log_id, contact_id, room_name,
                  participant_identity, target_phone, initiated_by,
                  reason, status, detail
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                RETURNING id
                """,
                tenant_id,
                call_log_id,
                contact_id,
                room_name,
                participant_identity,
                target_phone,
                initiated_by,
                reason[:80],
                status,
                detail[:1000],
            )
            return str(row["id"]) if row else None
        except Exception:
            return None

    async def set_recording(
        self,
        *,
        room_name: str,
        tenant_id: str,
        status: str,
        path: Optional[str] = None,
        recorded_bytes: Optional[int] = None,
        error: Optional[str] = None,
    ) -> None:
        """Record a complete, SQL-CHECK-compatible recording outcome."""
        if status not in {"ok", "failed", "skipped"}:
            raise ValueError(f"invalid recording status: {status}")
        if status == "ok" and (not path or not recorded_bytes or recorded_bytes <= 0):
            raise ValueError("an ok recording requires a path and positive byte count")
        if status == "failed" and not error:
            raise ValueError("a failed recording requires an error")
        await self.pool.execute(
            """
            UPDATE call_logs
               SET recording_path   = $3,
                   recording_bytes  = $4,
                   recording_status = $5::varchar(20),
                   recording_error  = $6,
                   recording_url    = CASE WHEN $5::varchar(20) = 'ok'
                                           THEN '/api/recordings/' || id::text
                                           ELSE NULL END,
                   updated_at       = now()
             WHERE room_name = $1 AND tenant_id = $2
            """,
            room_name,
            tenant_id,
            path,
            recorded_bytes,
            status,
            error,
        )

    async def set_transcript(
        self,
        *,
        room_name: str,
        tenant_id: str,
        turns: list[dict[str, Any]],
        duration: int = 0,
    ) -> None:
        """Persist the conversation locally so it can be reviewed and shown.

        This is what fills the "Samtale" panel and what you paste into a
        reviewer to check whether the Danish was correct.
        """
        await self.pool.execute(
            """
            UPDATE call_logs
               SET transcript_full  = $3::jsonb,
                   duration_seconds = GREATEST(duration_seconds, $4),
                   updated_at       = now()
             WHERE room_name = $1 AND tenant_id = $2
            """,
            room_name,
            tenant_id,
            json.dumps(turns),
            max(0, duration),
        )

    async def load_prospect_receptionist_memory(
        self, *, session_id: str, tenant_id: str, tester_lead_id: str | None = None
    ) -> dict[str, Any]:
        if tester_lead_id:
            value = await self.pool.fetchval(
                """
                SELECT lead.memory FROM public.receptionist_tester_leads lead
                JOIN public.prospect_sessions session ON session.id = lead.session_id
                WHERE session.id = $1::uuid AND session.tenant_id = $2::uuid
                  AND lead.id = $3::uuid AND session.expires_at > now()
                """, session_id, tenant_id, tester_lead_id,
            )
            return json.loads(value) if isinstance(value, str) else (value or {})
        row = await self.pool.fetchrow(
            """
            SELECT receptionist_test_memory FROM public.prospect_sessions
             WHERE id = $1::uuid AND tenant_id = $2::uuid AND expires_at > now()
            """,
            session_id,
            tenant_id,
        )
        if not row:
            return {}
        value = row["receptionist_test_memory"]
        return json.loads(value) if isinstance(value, str) else (value or {})

    async def save_prospect_receptionist_memory(
        self, *, session_id: str, tenant_id: str, scope: dict[str, Any], refusals: list[str],
        tester_lead_id: str | None = None,
        text_turn: dict[str, str] | None = None,
    ) -> None:
        if tester_lead_id:
            await self.pool.execute(
                """
                UPDATE public.receptionist_tester_leads lead
                   SET memory = jsonb_build_object(
                         'scope', coalesce(lead.memory->'scope', '{}'::jsonb) || $4::jsonb,
                         'refusals', (
                           SELECT coalesce(jsonb_agg(DISTINCT topic), '[]'::jsonb)
                           FROM jsonb_array_elements_text(
                             coalesce(lead.memory->'refusals', '[]'::jsonb) || $5::jsonb
                           ) AS topics(topic)
                         )
                       ),
                       text_history = (
                         SELECT coalesce(jsonb_agg(turn ORDER BY seq), '[]'::jsonb)
                           FROM (
                             SELECT turn, seq
                               FROM jsonb_array_elements(lead.text_history || $6::jsonb)
                                 WITH ORDINALITY AS turns(turn, seq)
                              ORDER BY seq DESC LIMIT 60
                           ) recent
                       )
                  FROM public.prospect_sessions session
                 WHERE lead.session_id = session.id AND session.id = $1::uuid
                   AND session.tenant_id = $2::uuid AND lead.id = $3::uuid
                   AND session.expires_at > now()
                """,
                session_id, tenant_id, tester_lead_id,
                json.dumps(scope), json.dumps(refusals), json.dumps([text_turn] if text_turn else []),
            )
            return
        await self.pool.execute(
            """
            UPDATE public.prospect_sessions
               SET receptionist_test_memory = jsonb_build_object(
                     'scope', coalesce(receptionist_test_memory->'scope', '{}'::jsonb) || $3::jsonb,
                     'refusals', (
                       SELECT coalesce(jsonb_agg(DISTINCT topic), '[]'::jsonb)
                         FROM jsonb_array_elements_text(
                           coalesce(receptionist_test_memory->'refusals', '[]'::jsonb) || $4::jsonb
                         ) AS topics(topic)
                     )
                   ),
                   updated_at = now()
             WHERE id = $1::uuid AND tenant_id = $2::uuid AND expires_at > now()
            """,
            session_id, tenant_id, json.dumps(scope), json.dumps(refusals),
        )

    async def save_tester_lead_voice_summary(
        self, *, session_id: str, tenant_id: str, tester_lead_id: str, summary: dict[str, Any],
    ) -> None:
        await self.pool.execute(
            """
            UPDATE public.receptionist_tester_leads lead
               SET voice_summary = $4::jsonb
              FROM public.prospect_sessions session
             WHERE lead.session_id = session.id AND session.id = $1::uuid
               AND session.tenant_id = $2::uuid AND lead.id = $3::uuid
               AND session.expires_at > now()
            """,
            session_id, tenant_id, tester_lead_id, json.dumps(summary, ensure_ascii=False),
        )

    async def save_prospect_test_summary(
        self,
        *,
        session_id: str,
        tenant_id: str,
        summary: dict[str, Any],
    ) -> None:
        """Persist only 3 sanitized observed intake facts for a demo test call (no raw audio/transcript)."""
        await self.pool.execute(
            """
            UPDATE public.prospect_sessions
               SET test_call_summary_json = $3::jsonb,
                   last_action = 'test_call_completed',
                   updated_at = now()
             WHERE id = $1::uuid
               AND tenant_id = $2::uuid
               AND expires_at > now()
            """,
            session_id,
            tenant_id,
            json.dumps(summary, ensure_ascii=False),
        )
