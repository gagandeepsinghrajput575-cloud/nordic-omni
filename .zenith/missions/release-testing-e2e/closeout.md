# Release Testing E2E — Closeout Report

Date: 2026-12-11
Mission: `.zenith/missions/release-testing-e2e/`

## Release Blockers Found & Fixed

1. **Two jobs for one customer — cross-job formal offer superseding (`web/src/lib/db/trusted-records.ts`, `publishContractorQuoteRecord`)**
   - **Shortest repro:** Customer has Job A with a published formal offer. Owner creates and publishes a formal offer for Job B under the same customer.
   - **Actual saved state before fix:** The `supersede` CTE matched `(tenant_id, contact_id, quote_kind)` without `project_id`, silently marking Job A's published offer `status = 'superseded'` and breaking Job A's public offer link with HTTP 409.
   - **Fix:** Wrapped `publishContractorQuoteRecord` in a transaction with a savepoint-guarded `0042` path adding `q.project_id is not distinct from t.project_id`, plus a safe `42703` fallback for pre-`0042` schemas.

2. **Corrected scope (`8 m² -> 12 m²`) and durable refusals not fed into AI turns or quote math (`web/src/lib/identity/customer-linking.ts`, `web/src/app/api/widget/[slug]/route.ts`, `web/src/app/api/chat/[contactId]/route.ts`)**
   - **Shortest repro:** Homeowner states `8 m²`, later corrects to `12 m²` and declines sharing budget; LLM echoes `8 m²` in `result.estimate.square_meters`.
   - **Actual saved state before fix:** `customer_projects` saved `12 m²` and `["budget"]`, but `generateChatTurn` never saw `activeProject`, and estimate calculation used stale `result.estimate.square_meters` (`8`).
   - **Fix:** Added `resolveEffectiveSquareMeters` and `buildAuthoritativeProjectMemoryNote`, ephemerally injected the active project's current scope/refusals into `generateChatTurn`, and deterministically resolved `effectiveSquareMeters` for both unit-economics and legacy catalog estimates.

3. **Concurrent `idempotencyKey` race across contacts (`web/src/lib/db/trusted-records.ts`, `createContractorQuoteRecord`)**
   - **Shortest repro:** Two simultaneous quote creates under the same tenant share an `idempotencyKey` on different contacts.
   - **Actual saved state before fix:** Advisory lock only serialized `(tenantId, contactId)`, allowing a `23505` unique-constraint error on `idx_contractor_quotes_tenant_idempotency`.
   - **Fix:** Acquired `pg_advisory_xact_lock(hashtext(tenantId:idem:cleanIdemKey))` before the per-contact lock whenever `cleanIdemKey` is present.

## Validation Contract Verdicts

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| VAL-01 | Track 1 two-contractor isolation, shared-browser reconnect, `8 m² -> 12 m²` scope fix | PARTIAL (code fixed + harness built; live browser/DB pending host) | Fixed in `customer-linking.ts`, `widget/[slug]/route.ts`, `chat/[contactId]/route.ts`; full baseline + batch test in `web/test/release-e2e-harness.test.ts`. Live Chrome/DB blocked by sandbox. |
| VAL-02 | Track 2 concurrent quote creates, retry idempotency, draft edit, two jobs per customer | PARTIAL (2 blockers fixed + 0042 stress harness built; live DB pending host) | Fixed `publishContractorQuoteRecord` & `createContractorQuoteRecord`; full `Promise.all` + 5-case batch in `web/test/release-e2e-harness.test.ts`. Needs host `node`/`psql` run. |
| VAL-03 | Track 3 owner no-answer failover, recording declined enquiry note, shared-number isolation | PASS (offline harness) / PENDING (live PSTN audio) | `agent-worker/tests/test_release_voice_scenarios.py` passed 4/4 (including 5-case Danish batch) offline. Real LiveKit SIP call with live audio still requires host test number. |
| VAL-04 | Static TS contract & Python compile checks | PASS | `python3 -m py_compile`, `unittest`, and static TS contract assertions all passed (exit 0). |
| VAL-05 | Host `npx tsc --noEmit` & disposable `0042` DB run | BLOCKED IN SANDBOX | `node`, `npx`, `psql` not installed in sandbox; exact commands handed to Codex in `CODEX_GEMINI_LOG.md`. |
| VAL-06 | Zero production/git/secret side effects | PASS | Local repo edits only; no commits, no remote DB writes, no external notifications. |

## Follow-Up Fixes After Codex Host Run (2026-12-12)

4. **Area parser missed ordinary `m²` followed by space, punctuation, or end-of-string (`web/src/lib/identity/customer-linking.ts` & `agent-worker/services/call_memory.py`):**
   - **Root cause:** `²` (`U+00B2`) is not a `\w` word character in JavaScript RegExp, so trailing `\b` after `m²` failed whenever followed by whitespace (`"8 m² i 2100"`), punctuation (`"12 m²."`), or end-of-string (`"12 m²"`).
   - **Fix:** Replaced trailing `\b` in `extractScopeAndRefusalsFromMessage` with Unicode negative lookahead `(?![\p{L}\p{N}_])` under `/giu`, hardened `_AREA_RE` in `agent-worker/services/call_memory.py` with `(?!\w)`, and added regression assertions for `"8 m² i 2100"`, `"12 m²."`, `"12 m²"`, `"12,5 m² fliser"`, and non-matching `"8 m20"` / `"8 m2x"`.

5. **Disposable DB test fixture used `'da'` instead of `'da-DK'` (`web/test/release-e2e-harness.test.ts`):**
   - **Root cause:** `public.tenants.default_language` expects `'da-DK'` or `'en-US'`, so inserting `'da'` aborted the disposable `0042` test before reaching concurrent quote creation and two-job publishing.
   - **Fix:** Updated both seeded contractor rows in `web/test/release-e2e-harness.test.ts` from `'da'` to `'da-DK'`. Ready for Codex host rerun.
