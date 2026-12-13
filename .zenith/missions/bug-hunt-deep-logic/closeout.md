# Closeout

Mode used: B (inline). Independence was session-internal; a runtime validator would
independently re-run the suites and inspect the diffs.

## Done
- Verified the old P0/P1 QA defects against current code: the `sur` false escalation,
  low-confidence photo gate, roof-vs-footprint parsing, refusal and bare postcode
  parsing are fixed and covered by `web/test/qa-browser-fixes-2026-12-12.test.ts` (8/8).
- Retargeted stale source guardrails to `receptionist-text-turn.ts`; behavior was
  preserved, not lost.
- Pinned owner-pool invariants with justification.
- Fixed a real clipboard drift (`feedback.trim()`).
- Fixed the media test data collision and the worker inspection test.
- Evidence: typecheck 0; web 449/452; worker 120 passed / 5 skipped.

## Open (needs a decision or another environment)
1. AppShell route-entry animation is disabled in the working tree (`initial={false}`)
   while the design test expects `pageIn(reduceMotion)`.
2. Video privacy test needs a decodable fixture or a different local ffmpeg.
3. Release E2E needs a disposable database with migration 0042 applied.
4. Real LiveKit/PSTN round trip, authenticated owner draft view and live multipart
   upload remain launch gates from the handoff.
