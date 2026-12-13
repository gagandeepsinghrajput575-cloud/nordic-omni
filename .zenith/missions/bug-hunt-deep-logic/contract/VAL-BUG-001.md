# VAL-BUG-001: TypeScript is clean

Surface: `web/` typecheck. Evidence floor: command exit code.
Oracle: `./node_modules/.bin/tsc --noEmit` exits 0.
Result: PASS (exit 0).

# VAL-BUG-002: source guardrails assert behavior where it lives

Surface: `web/test/bug-audit-regressions.test.ts`, `web/test/quote-legal-compliance.test.ts`.
The closed_won guard, OK25 recompute, DAWA lookup and public estimate sanitizing moved
into `web/src/lib/ai/receptionist-text-turn.ts` during the shared-handler refactor.
Evidence: both suites pass after retargeting the same assertions (including the
negative `acceptanceIntent` assertion).
Result: PASS.

# VAL-BUG-003: owner-pool invariants are explicit

Surface: `web/test/rls-contract.test.ts`.
`trusted-records.ts` has five tenant-scoped trusted-write transactions (records,
quote creation, publish, visitor merge) and two pre-identity demo files use the owner
pool. Both are now pinned with written justification instead of silently failing.
Result: PASS.

# VAL-BUG-004: media upload lineage test passes on the local database

Surface: `web/test/media-privacy-safety.test.ts` VAL-MEDIA-001.
Root cause of previous failure: a leftover contact from an earlier failed run
collided with `contacts_tenant_phone_uniq`. The fixture phone is now unique per run.
Result: PASS.

# VAL-BUG-005: worker database security suite passes

Surface: `agent-worker/tests/test_db_security.py`.
The inspection test now checks the real query order (project lookup, then the
tenant-guarded INSERT) instead of a pre-0042 assumption.
Result: PASS (11/11).

# VAL-BUG-006: full worker suite

Surface: `agent-worker` pytest. Result: PASS (120 passed, 5 skipped, 66 subtests).

# VAL-BUG-007: full web suite with open items named

Surface: `web/test/*.test.ts`. Result: 449 passed, 3 failed.
Open item 1: `design-system.test.ts` spring vocabulary. The working tree deliberately
changed AppShell to `initial={false}`, removing the route-entry animation. Needs a
product decision: keep and update the test, or restore `pageIn`.
Open item 2: VAL-PRIVACY-002 video test. The synthetic `upload.mp4` stub has no
decodable stream, so this machine's ffmpeg 6.0 fails. The app correctly failed closed.
Open item 3: release E2E needs a disposable database with migration 0042.
