# Nordic Omni Deep Release-Readiness Closeout

Date: 2026-12-12
Status: **Conditional Go** — All confirmed P0/P1 source blockers fixed and regression-tested offline; hold production launch until host `tsc --noEmit`, disposable `0041`/`0042` DB suites, live `localhost:3111` browser walkthrough, and real LiveKit SIP test-number call pass.

## Fixed Launch Blockers & Hardening (9 code files + 3 test suites)
1. **P0 — Cross-contact quote retry-key leak (`web/src/lib/db/trusted-records.ts`):** `createContractorQuoteRecord` now rejects cross-contact `idempotencyKey` reuse with HTTP `409` (`OfferTransitionError`) instead of returning Contact A's quote to Contact B, and wraps the `idempotency_key` lookup in `tx.savepoint(...)` with `42703` fallback for pre-`0042` schemas.
2. **P0 — Pre-`0042` schema crashes on site-visit requests (`web/src/lib/db/trusted-records.ts` & `agent-worker/services/db.py`):** Wrapped `project_id IS NULL` `0042` upserts and `customer_projects` lookups in nested PostgreSQL savepoints with `42703`/`42P10` fallback to `0041` (`WHERE status = 'requested'`).
3. **P0 — Browser `sessionStorage` lead-text leak (`web/src/lib/i18n/translation-cache.ts`, `LogoutButton.tsx`, `AppShell.tsx`):** Removed all `sessionStorage`/`localStorage` persistence; translation cache is now strictly volatile in-memory LRU (`MAX_CACHE_ENTRIES = 200`) and explicitly cleared on sign-out and workspace/account change.
4. **P1 — Stale lead Assistant state & a11y (`web/src/components/portal/CustomerAiWidgetButton.tsx`):** Resets open/loaded/messages/chatState/error and aborts in-flight fetch on `tenantId`/`contactId` change; added `key={`${tenantId}:${contactId}`}` and `role={loadError ? 'alert' : 'status'}` + `aria-busy`.
5. **P1 — Eager hidden-tab waterfall on Settings (`web/src/components/portal/SettingsPanels.tsx`):** Lazily mounts non-initial Settings tabs on first visit (`visited` Set), eliminating eager `/api/tenants/${tenantId}/cost-documents` fetches on initial `/portal/settings` load while preserving unsaved edits.
6. **P2 — EN ↔ DA reactivity & localization (`web/src/components/portal/CallerDirectory.tsx`, `ClientDirectChatPanel.tsx`):** Wired `useEffectiveDanish(isDanish)` and prop sync in `CallerDirectory`; localized offline/queued banner and fixed `pipelineCustomers` dependency in `ClientDirectChatPanel`.

## Offline Verification Completed
- `python3 -m py_compile agent-worker/services/db.py agent-worker/tests/test_release_voice_scenarios.py` → exit `0`.
- `PYTHONPATH=agent-worker python3 -m unittest discover -s agent-worker/tests -p 'test_release_voice_scenarios.py' -v` → **5 tests OK (0.025s)** including 5 Danish caller subtests and pre-`0042` savepoint fallback (`[MOCKED RUNTIME]`).
- Static contract & anti-slop verification across all 9 modified code files → passed (zero `sessionStorage`/`localStorage` in `translation-cache.ts`, `clearTranslationCache()` wired on logout + workspace switch, zero raw hex / zero `adminSql` in modified TSX).

## Open Host Checks Required Before Production Launch
1. `npx tsc --noEmit` in `web/`
2. Updated web regression suites (`portal-performance-regressions.test.ts`, `release-e2e-harness.test.ts` on both pre-`0042` (`0041`-only) and `0042` disposable DBs, plus `cross-channel-journey.test.ts`, `qa-fixes-regressions.test.ts`, `formal-offer-and-ui.test.ts`, `copilot-chat.test.ts`)
3. LiveKit-venv `pytest` on `agent-worker/tests/test_release_voice_scenarios.py` and `test_call_memory_and_telephony.py`
4. Live `http://localhost:3111` browser walkthrough (recovering/restarting unresponsive `3111` preview from a normal host terminal): performance baseline (HTTP vs click-to-interactive), EN ↔ DA switch with unsent drafts, and two-contractor end-to-end journey
5. Real LiveKit SIP test-number call (two-way Danish audio, interruption, owner no-answer failover, recording consent on/off)
6. Non-blocking ops follow-ups: align `web/.env.example` with `web/src/lib/env.ts`, close the 3 older `bug-audit-regressions.test.ts` assertions, and optionally extend `/api/health` with an active LiveKit reachability check.
