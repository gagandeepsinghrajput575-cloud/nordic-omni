# Closeout: client-experience-deep-bug-hunt

Mode: **B (inline)**. The Zenith runtime is not installed on this machine (no ACP host agent, no model credentials), so independence was session-internal: six sub-agent lanes plus orchestrator probes, not runtime-dispatched validators. A Mode A run would add isolated worker contexts and runtime-enforced per-assertion evidence.

## Assertion verdicts

| Assertion | Verdict | Why |
|---|---|---|
| VAL-CE-01 chat decision layer | ✖ fail | Fixed false 112 on brand-new/fire pit and English emergency language; emergency check still bypassed on human takeover. |
| VAL-CE-02 scope memory | ✖ fail | Voice/web scope-key mismatch, second-job misattachment, read-modify-write races remain. |
| VAL-CE-03 estimate integrity | ✖ fail | VAT inference disagrees ×3; hours stored as m²; prose guard off when a Template-A card exists. |
| VAL-CE-04 public isolation & identity | ✖ fail | Fixed unauthenticated /api/calls write and phone overwrite; visitor race, magic-link replay, invite expiry remain. |
| VAL-CE-05 portal UX | ✖ fail | Fixed quote-preference 403 and pricing-form metadata loss; offline queue, session revocation, UUID 500 remain. |
| VAL-CE-06 quote lifecycle | ✖ fail | Withdrawal capped at 14 days, total not reconciled, § 8 address fallback, self-certified review. |
| VAL-CE-07 voice memory & consent | ✖ fail | Pre-prompt DTMF consent, ignored mid-call decline, recorder-attach deafness, purge gap remain. |
| VAL-CE-08 redundancy | ✖ fail | VAT ×3, scope parser ×2, four language detectors, 3,148 dead client-facing lines. |

Gate: **closed** (8/8 not proven). This is the honest state: the product has real client-facing defects that are documented, not resolved.

## Evidence

- Consolidated report with every finding, file:line and fix status: `BUG_REPORT.md`.
- Per-assertion verdict files: `evidence/VAL-CE-0*.md`.
- New regression suite for the eight fixes: `web/test/client-experience-deep-fixes-2026-12-13.test.ts` (8/8).
- Suites after fixes: web 489 tests / 487 pass / 2 environment-only fails; worker 120 pass / 5 skip; root 30/30; `tsc --noEmit` exit 0.

## Decisions

- The agency console was excluded from deep analysis per the user's direction; only client-data-affecting paths were inspected.
- Fixes were limited to defects that were certain, client-facing and locally verifiable. Larger design changes (VAT inference unification, cross-channel scope schema, consent state machine, identity races) are documented for a follow-up mission rather than half-fixed.
- No commits, resets, production DB changes or real messages were made. The working tree was preserved.

## Incomplete (must not be read as "clean")

All P2/P3 items in `BUG_REPORT.md` sections C and D, the live SIP/browser checks in section F, and the cross-channel schema/consent/identity redesigns. The three newest migrations (0041–0044) are not applied to the shared local DB, so the disposable-DB release harness still fails there by environment.

## Remediation addendum (2026-12-13, after the fix waves)

Executed in waves: 8 first-pass fixes, VAT unification, newest-fact memory truncation, three visible local sessions (identity/races, portal/auth, public routes), then three visible worktree sessions (worker consent/parity, web chat turn, quoting/legal) audited and merged by the orchestrator.

- **Merged and verified:** `19ebefc` (web chat), `f7d59d6` (worker merge), `7d3164b` (quoting), `6342a17` (TS/Python parity repair after the quoting lane broke VAL-VERIFY-002).
- **Final suites:** web 551 tests / 549 pass / 2 known environment-only failures; worker 143 pass / 5 skip / 74 subtests; root 30/30; `tsc` 0.
- **Verdicts after remediation:** VAL-CE-01, VAL-CE-02, VAL-CE-03, VAL-CE-04, VAL-CE-05 and VAL-CE-07 now **pass** (04/05 verified in a live browser pass on localhost:3111 on 2026-12-13). VAL-CE-06 and VAL-CE-08 remain **fail**: the review-marketing consent grant needs a consent-schema migration (purpose/channel CHECKs plus the guarded contract tests), and the prompt duplication / two-chat-client redundancy is documented debt, not removed.
- **Still open (highest value next):** hours stored as m² for hourly templates; TS/Python area/postcode parser divergence; unbacked-prose guard when a Template-A card exists; publish review is a single-user step; full live browser click-through; dead-code/redundancy removal; prompt duplication merge.
- One Agent Manager session (quoting) was created from a stale base; its work was cherry-picked onto the current tree and the resulting parity break repaired by the orchestrator.
