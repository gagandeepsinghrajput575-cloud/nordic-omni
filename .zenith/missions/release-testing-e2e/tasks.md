# Release Testing E2E — Tasks

- [x] Check local CLI & network sandbox boundaries
- [x] Initialize Zenith Harness mission & validation contract (VAL-01..VAL-06)
- [x] Audit cross-module interaction seams across Tracks 1, 2, and 3 for hidden release blockers
- [x] Fix all 3 discovered release blockers surgically (`publishContractorQuoteRecord` project-scoped superseding, `createContractorQuoteRecord` tenant idempotency lock, widget/chat authoritative scope & area override)
- [x] Build repeatable synthetic baseline + batch test harnesses for Tracks 1–3 (`web/test/release-e2e-harness.test.ts`, `agent-worker/tests/test_release_voice_scenarios.py`)
- [x] Run offline Python voice release scenarios & static TS contract checks
- [ ] Run live Chrome browser walkthrough on `http://localhost:3111` (blocked in sandbox: GUI typing denied & loopback TCP blocked; handed to Codex/host)
- [ ] Run live disposable PostgreSQL `0042` execution of `web/test/release-e2e-harness.test.ts` + `npx tsc --noEmit` (blocked in sandbox: `node`/`psql` absent; handed to Codex/host)
- [ ] Run real LiveKit SIP test call with live Danish audio & PSTN failover (requires live SIP trunk & audio device; handed to host)
