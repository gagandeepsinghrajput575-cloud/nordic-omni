# Cline handoff - Nordic Omni

Catch-up file for the Cline agent returning to this repo (also useful to any agent).
Last updated: 2026-12-13. Written by Cline before the user moved to Kilo Code.

## 1. Start here (5-minute catch-up)
1. `AGENTS.md` and this file.
2. Latest entries of `CODEX_GEMINI_LOG.md` (the shared chronological record; newest wins).
3. `READMEFIRST.md` for architecture truth, and `docs/ui-layout-1.md` for the current UI.
4. `docs/multi-client-isolation.md` for tenancy boundaries.
5. The Seventh Handoff if available (it lives outside the repo at `/tmp/seventh-handoff.md`).

## 2. Where things stand
- Branch `feature/check-2`, HEAD `2f996e1`, with a large **uncommitted** working tree.
- Preserve that work. No commit, reset, checkout --, clean or push without explicit user authorization.
- One shared preview only: `http://localhost:3111`. PostgreSQL on `127.0.0.1:54330`.
- Web is Next.js 15 + TypeScript; worker is Python (LiveKit); database is PostgreSQL with 44+ migrations.

## 3. What the Cline session did (2026-12-13)
- **Bug hunt (stress harness):** fixed 7 behavioral bugs - `brand new` false emergency, English "fire" ignored, Danish definite forms breaking roof parsing (web + Python), English callers getting Danish replies, "kroner" price leak, over-long AI reply crashing parsing, "book it at that price" acceptance missed. Plus 2 truthfulness defects: Auto-Review overclaim, and stale guard tests pointing at the old chat route.
- **New tests:** `web/test/receptionist-stress-2026-12-13.test.ts` (17 invariant tests + 300-case fuzz), `web/test/simulator.test.ts`, `web/test/owner-actions-2026-12-13.test.ts`, `web/test/agency-tenant-isolation-2026-12-13.test.ts`.
- **Owner simulator:** `/portal/simulator` + `web/src/lib/portal/simulator.ts` + `/api/portal/simulator` (read-only sandbox: heard / saved / would do / why).
- **Owner AI chat:** quick voice notes and a prebuilt "Help me get better" action in `ClientDirectChatPanel.tsx`.
- **Review flow:** message now includes the company page link (`google_review_url` added to `getTenantFacts`); no automatic-send claim.
- **Locale consistency:** showcase and portal subtrees pinned to their server locale (fixes Danish/English mixing).
- **Agency isolation:** public AI chat requires a workspace slug (no first-tenant fallback), agency SMS requires an explicit workspace, booking SMS metrics scoped per tenant.
- **Harness:** `scripts/zenith-inline.mjs` (zero-dependency mission harness: init/validate/status/record/gate) with a self-test mission, plus `scripts/qa-shot.mjs` (CDP screenshots with a session cookie and true 390 px viewport).
- **Dependencies slimmed:** removed unused `wavesurfer.js`, `zustand`, and the root `express`/`cors`/`ws`/`better-sqlite3` stack (root node_modules 83 MB -> 52 MB).

## 4. Verification baselines (re-run after any change)
- `cd web && ./node_modules/.bin/tsc --noEmit` -> exit 0.
- `cd web && node --env-file=.env.local --import tsx --test test/*.test.ts` -> 481 tests, 479 passed, 2 failed, both environment-only: local ffmpeg cannot decode the stub video fixture; the release E2E needs a disposable database with migration 0042.
- `cd agent-worker && .venv/bin/python -m pytest -q tests` -> 120 passed, 5 skipped, 66 subtests.
- Root: `./node_modules/.bin/tsx --test test/*.test.ts` -> 30/30.
- Zenith framework: `.zenith-harness/zenith/.venv/bin/python -m pytest -q` -> 254 passed, 7 skipped.

## 5. Open items and decisions pending
- Zenith runtime mission `mission-001` is paused: ACP workers return "Authentication required" (no Claude login, no API key). The inline harness works without credentials.
- Queued product plan: Behavior/Activity view, notification surfacing, Channels setup page.
- Known limits: agency preview is one cookie per browser; worker call capacity is one global pool.
- Redundancy priorities: pin the `guard_tenant_agency_columns` function with a test, share language/keyword/legal constants between TS and Python, remove the dead telephony demo store in `data.ts` (~450 lines) and the unused `TelephonyHub`.

## 6. Environment facts
- macOS. `uv` in `~/.local/bin`, Node v24 via nvm, Chrome installed, Playwright not installed.
- `claude-agent-acp` installed; the `claude` CLI is installed but **not logged in**, and no `ANTHROPIC_API_KEY` is set.
- Zenith checkout: `.zenith-harness/zenith` (commit `a8d9b57`).
- Cline MCP settings registered in both `.../saoudrizwan.claude-dev/settings/cline_mcp_settings.json` and `~/.cline/data/settings/cline_mcp_settings.json`.

## 7. Rules to keep
- No commits, resets, cleans or pushes without explicit user authorization.
- No production or remote database mutations; use disposable databases for destructive tests.
- One preview on 3111.
- Preserve Danish customer-facing wording, legal text and privacy boundaries.
- Never claim a test passed unless it was run and observed.
- Keep secrets out of files, logs, prompts and commits.
- The user is a "vibe coder": answer in plain language, no jargon, and always be honest about what is unverified.

## 8. Skills worth loading first
- UI work: `design-inspiration`, then `unslop`.
- Bug work: `systematic-debugging` or `diagnosing-bugs`.
- Implementation: `test-driven-development`, `verification-before-completion`.
- Long missions: `zenith` with `engineering-mission-playbook`.
- Database: `postgres`. Browser QA: `agent-browser`.
