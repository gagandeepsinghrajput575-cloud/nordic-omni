# Validation Contract (`VAL-01` to `VAL-06`)

## VAL-01 — Browser Widget & Two-Contractor Isolation (`Track 1`)
- `/embed/<slug-1>` and `/embed/<slug-2>` load cleanly with HTTP 200, zero fake SMS/Messenger buttons, private upload link after first turn, and three estimate exits.
- Anonymous chat starts cleanly, stores `[visitor:<key>]` strictly under the widget's tenant, and never leaks leads or quotes across contractors.

## VAL-02 — Owner-Verified Reconnect & Shared-Browser Protection (`Track 1`)
- Authenticated owner can mint `/embed/<slug>?verify=<token>` via `POST /api/tenants/[tenantId]/contacts/[contactId]/verify-link` (read-only local viewer and cross-tenant callers rejected with 401/403).
- Opening the link strips `?verify=` from the URL, merges an anonymous stub cleanly, or switches context from established Customer A to Customer B without moving Customer A's history.

## VAL-03 — Scope Correction, Site Visit & Owner-Approved Quote (`Track 1`)
- Correcting `8 m²` -> `12 m²` preserves raw chat history while updating `customer_projects.current_scope_json.squareMeters = 12`.
- Visit request creates/updates one pending visit for the active project.
- Owner creates/edits/publishes formal offer; `/offer/[token]` renders the exact owner-approved scope, VAT, and total.

## VAL-04 — Disposable-DB `0042` Concurrency & Multi-Job Stress (`Track 2`)
- Simultaneous `createContractorQuoteRecord` calls with the same `idempotencyKey` produce 1 draft (`201` + `200` replay).
- Simultaneous `createContractorQuoteRecord` calls with distinct keys serialize via `pg_advisory_xact_lock` and receive distinct sequential `version_number`s.
- Double-click / retry on `requestChatInspection` + voice `request_inspection` for Project A keeps 1 pending visit; Project B holds its own independent pending visit.
- Mixed per-project + legacy visit merge on `0042` never aborts the reconnect transaction.

## VAL-05 — LiveKit Voice Consent, Failover & Shared-Number Isolation (`Track 3`)
- Unanswered owner transfer times out cleanly (`ringing_timeout_seconds`) and falls back to urgent callback without hanging.
- Declining recording deletes audio, skips transcript/messages, and saves a PII-scrubbed structured enquiry note to `call_logs.summary`, `contacts.shared_memory_summary`, and `customer_projects`.
- Repeat call from a shared phone number with prior history isolates the unverified caller into a separate contact and never leaks prior history.

## VAL-06 — Repeatable Synthetic Batch Harness & Clean Handoff
- Repeatable synthetic batch test suites exist for Tracks 1–3, offline checks pass, any discovered release blockers are fixed and re-verified, and `CODEX_GEMINI_LOG.md` records exact host verification commands and honest pass/blocked verdicts.
