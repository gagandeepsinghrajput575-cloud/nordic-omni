# Mission: deep bug hunt after Seventh Handoff

Mode: Zenith Mode B (inline). The harness runtime is not installed on this machine
(zenith-doctor: not-installed), so independence is session-internal and stated as such.

## Accepted scope
- Web app (`web/`), voice worker (`agent-worker/`), and their test suites.
- Verify the known QA defects against the current working tree before reporting them.
- Fix stale guardrails and small real drifts. Do not revert active uncommitted work.

## Environment
- macOS, repo `/Users/gaganrajput11/the final form`, branch `feature/check-2`, HEAD `2f996e1`.
- 73 modified files + 85 untracked entries in the working tree at start.
- Local web through node/tsx with `web/.env.local`; local PostgreSQL for DB-backed tests.

## Strategy
1. Run typecheck and every test suite to get a live baseline.
2. Compare failures against the Seventh Handoff and QA notes.
3. Classify each failure: real product bug, stale guardrail, or environment block.
4. Fix in place; re-run the same suite for after-evidence.

## Accepted non-goals
- No production or remote database changes.
- No commit, reset, or clean (not authorized).
- No UI redesign.
