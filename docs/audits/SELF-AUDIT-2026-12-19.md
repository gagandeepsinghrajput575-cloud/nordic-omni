# Self-audit - 2026-12-19 (read-only, adversarial)

Auditor: Kilo (same owner as the work under audit - this is a self-audit, not an
independent validation).
Repo: `/Users/gaganrajput11/the final form`, branch `feature/check-2`.
Commits audited: `8a14442`, `f256597`, `d097d2f`, `b4e1c1e`, `018fa52`, plus the
uncommitted working tree.
Output: this file only. No code, test, migration or config was modified.

Method and limits:

- Full diffs were read for every source/test/migration/script file in those
  commits; evidence documents were cross-read against the claims that cite them.
- The deployed VM was checked read-only: `GET https://34.53.211.94.sslip.io/api/health`
  returned `{"status":"ok","checks":{"database":true,"livekit":true,"agent":true},"agent":"nordic-omni","at":"2026-12-19T18:58:39.970Z"}`.
- The sandbox only permits read-only shell commands, so the test suites could
  **not** be executed during this audit. All test claims are assessed statically
  (code + test source), and that limitation is repeated wherever it matters.
- Working tree at audit time: `.zenith-harness` submodule has modified content;
  `Final-Videos/`, `generated_images/`, `legal-client-one/`, `library-read-*/`,
  `loom-engine/fast-render-pilot/takes/`, `loom-engine/video/public/`,
  `loom-engine/windows-kit/masters/`, `loom-engine/windows-kit/takes/`,
  `qa-screenshots/`, `web/public/videos/` are untracked.

## Verdict at a glance

| # | Severity | Finding |
|---|---|---|
| 1 | BLOCKER | Below-floor detector is currency-blind: every EUR price and the receptionist-only price is treated as a lowball |
| 2 | SHOULD-FIX | Receptionist-only list price (250 EUR = 1,865 DKK) is below the 2,400 DKK hard floor and the DB CHECK |
| 3 | SHOULD-FIX | Life-safety classifier is too narrow (ild/rog/eksplosion/bare gas) and too broad ("fire" = four, "brand new") |
| 4 | SHOULD-FIX | Review SMS can be sent twice if the receipt write fails after a successful send |
| 5 | SHOULD-FIX | Owner-pool showcase portfolio reader is demo-guarded only by its caller |
| 6 | SHOULD-FIX | `build_package.py` writes absolute paths as zip entry names |
| 7 | SHOULD-FIX | Presenter default disagrees across board, worker, Render.cmd and benchmark |
| 8 | SHOULD-FIX | Migration 0052 production status is contradictory across docs and has no artifact |
| 9 | SHOULD-FIX | Continuity says VAL-FAIL-001 is 14/14; its evidence says 1 FAIL |
| 10 | SHOULD-FIX | The "3 contradictions" rate-card claim is contradicted by its own evidence report |
| 11 | SHOULD-FIX | `web/.ha-local.ts`, a privileged local scratch harness, was committed |
| 12 | SHOULD-FIX | Intro cache treats an empty/truncated file as a valid hit |
| 13-27 | NITPICK | See below (hygiene, dead constants, test shape, conflict false positives, ...) |

---

## BLOCKER

### 1. Below-floor detector parses bare numbers as DKK, so the whole EUR offer looks like a lowball

- **Location:** `web/src/lib/showcase/owner-assistant-engine.ts:347-356` (detector),
  `:369-378` (floor counter). Floor at `:39`.
- **What is wrong:** the detector is
  `/\b(\d{1,3}(?:[.,]\d{3})+|\d{3,5})\b/g` and compares the result with
  `HARD_FLOOR_PRICE_DKK` (2,400) without any currency or price context. The
  advertised prices are `450 EUR`, `1.300 EUR`, `250 EUR` and the derived
  `1.865 DKK` (`web/src/lib/showcase/offer-pricing.ts:14-27`). Every one of them
  is `< 2400`, so:
  - "Yes, 450 EUR is fine" is not treated as acceptance (`:353-356`) and instead
    answers "2,400 DKK/month is the lowest we can run a custom setup at"
    (`:375`), which is *below* the full plan (3,355 DKK) and *above* the
    receptionist-only price (1,865 DKK);
  - any unrelated 3-digit number ("we have 120 jobs a year", "500 m2", "112")
    triggers the same counter.
- **Evidence:** the constants above, plus the commit's own test change
  (`test/showcase-checklist.test.ts`) which had to change its "lowball" input
  from 5,000 to 1,000 because 5,000 is no longer below the floor - the test was
  adapted to the detector, but no test covers EUR or non-price numbers.
- **Minimal fix:** parse amounts with currency, convert to one unit
  (`parseDanishAmount` already exists in `rate-card.ts`), and only treat an
  amount as a price when it carries `kr/dkk/€/eur` or a price word. Compare
  against the matched SKU's list price, not one global floor. Add cases for
  "450 €", "1.300 €", "250 €", "120 opgaver".

---

## SHOULD-FIX

### 2. The negotiation floor is above the receptionist-only list price

- **Location:** `web/src/lib/showcase/owner-assistant-engine.ts:39`
  (`HARD_FLOOR_PRICE_DKK = 2400`), `web/src/lib/showcase/offer-pricing.ts:27`
  (`OFFER_RECEPTIONIST_ONLY_DKK` = 1,865), `db/migrations/0049_lower_pricing_review_floor.sql:11`
  (`CHECK (proposed_price_dkk >= 2400)`).
- **What is wrong:** the offer moved to 250 EUR (~1,865 DKK) but the floor and
  the database CHECK stayed at 2,400. The cheapest advertised plan is now below
  the floor: the assistant will refuse its own list price, and a persisted
  receptionist-only review at its advertised price violates the CHECK.
  `APPROVED_DKK_AMOUNTS` (`offer-pricing.ts:45-50`) accepts 1,865 while the
  floor logic rejects it - two guards disagree.
- **Minimal fix:** make the floor SKU-aware (full plan floor vs receptionist
  floor) or lower both the constant and the CHECK to at most the cheapest SKU.
  Update `docs/handoffs/SESSION-CONTINUITY-2026-12-19.md:34` ("2.400 kr.
  negotiation floor") in the same change.

### 3. The 112 life-safety classifier is both too narrow and too broad

- **Location:** `web/src/lib/ai/customer-chat.ts:230-238`
  (`LIFE_SAFETY_EMERGENCY_RE`), used for fee suppression at
  `web/src/lib/ai/receptionist-text-turn.ts:432`.
- **What is wrong:**
  - Too narrow: `ild`, `røg`, `eksplosion`, `kulilte` and a bare `gas` are not
    matched. A house-fire report phrased "der er ild i køkkenet" is therefore
    not life-safety, and the call-out fee is appended to the emergency reply.
    The 112 sentence usually survives (the fee is appended, not replacing), but
    the stated invariant "life-safety emergencies never hear a fee" is false.
  - Too broad: `\bfire\b` matches Danish *fire* ("four") and `\bbrand\b`
    matches English "brand new". The same regex drives the 112 wording at
    `customer-chat.ts:326-330`, so a false positive can tell a customer to
    leave the building.
- **Minimal fix:** separate Danish and English patterns, add
  `ild|røg|eksplosion|kulilte` and require fire/emergency context for `brand`,
  and remove `fire` from the Danish side. Add negative tests ("fire badeværelser",
  "brand new bathroom") and positive tests ("ild i huset", "røg i kælderen").

### 4. A successful review SMS can be released and sent again

- **Location:** `web/src/app/(client)/portal/review-actions.ts:101-124`.
- **What is wrong:** one `try` wraps both `submitGatewaySms` and
  `completeReviewInvitationSendRecord`. If the provider accepts the SMS but the
  receipt update throws (DB hiccup), the `catch` calls
  `releaseReviewInvitationRecord`, putting the row back to `queued`. The owner
  can then click send again and the customer receives a second SMS.
- **Minimal fix:** only release when the send itself failed. On a receipt-write
  failure keep the row in `sending` (or mark `failed` with
  `provider_message_id` recorded) and surface "sent, receipt not saved".

### 5. The owner-pool showcase portfolio reader is guarded only by its caller

- **Location:** `web/src/lib/showcase/showcase-portfolio.ts:11-43`, allowlisted
  at `web/test/rls-contract.test.ts` (portfolio entry), called from
  `web/src/app/showcase/[slug]/page.tsx:107-114`.
- **What is wrong:** the module uses `adminSql` with an arbitrary
  `workspaceId` and selects contact phone, e-mail and memory summary. The only
  "demo only" check is `if (workspace.kind !== 'demo') redirect(loginHref)` in
  the page (`page.tsx:60`). The exported function itself will happily read any
  tenant, so the reviewed boundary is not self-guarding - exactly the
  "allowlist grew to fit the code" pattern.
- **Minimal fix:** resolve the workspace inside the function with
  `workspace_type = 'demo'` (or take the slug and enforce it there), returning
  empty on a non-demo tenant. Keep the page redirect as a second layer.

### 6. `build_package.py` uses an absolute path as the zip entry name

- **Location:** `loom-engine/windows-kit/build_package.py:53` and `:61-63`.
- **What is wrong:** `public = VIDEO / "public"` is absolute (`VIDEO` derives
  from `Path(__file__).resolve()`), and the three individual files are archived
  with `put(archive, public / name, public / name)`. `put` does
  `Path("Windows_Render_Master") / name`; because `name` is absolute, pathlib
  discards the prefix, so `english.json`, `english.srt` and `timeline_words.json`
  land at an absolute path in the zip instead of
  `Windows_Render_Master/loom-engine/video/public/...`. Every neighbouring call
  uses a relative arcname.
- **Minimal fix:** `put(archive, public / name, Path("loom-engine/video/public") / name)`.

### 7. Presenter default disagrees across the four entry points

- **Location:** `loom-engine/windows-kit/lead_pipeline.py:65` (`tanishka`),
  `loom-engine/windows-kit/worker.py:91` (`request.get('presenter','gagan')`),
  `loom-engine/windows-kit/Render.cmd:12` (`--intro takes\intro-gagan.mov`),
  `loom-engine/windows-kit/benchmark_render.py:65,94`
  (`takes/intro-gagan.mov`).
- **What is wrong:** the board defaults to Tanishka, the worker defaults to
  Gagan, and the two manual scripts hardcode the Gagan take. If
  `takes/intro-gagan.mov` is absent (the package only ships what exists), the
  manual render and benchmark fail even though the board would work. The
  presenter selector is bypassed by three of the four paths.
- **Minimal fix:** one default (`tanishka`) and route every path through
  `presenter_take(config, ...)`; pass `--caller` in `Render.cmd` and
  `benchmark_render.py` instead of hardcoding the take.

### 8. Migration 0052 production status contradicts itself and has no artifact

- **Location:** `docs/handoffs/SESSION-CONTINUITY-2026-12-19.md:14,37` (says
  applied to production), `db/migrations/0052_review_invitations.sql` commit
  message `018fa52` ("local DB only"), `.zenith/missions/agency-demo-pipeline-hardening/mission.md:39`
  ("Applying migration 0052 to production (not part of this mission)"),
  `.zenith/.../evidence/VAL-TEARDOWN-001/summary.md:20` ("absent on the VM ...
  0052 local only").
- **What is wrong:** three documents say not applied, one says applied; the
  only support for "applied" is a self-written line in
  `docs/logs/2026-12-18.md:99` ("Deploy #2 at 19:32 UTC ... migration 0052
  applied to production"). No migration ledger or schema dump is committed.
- **Minimal fix:** capture the production ledger/schema (`select * from
  schema_migrations` or `\d review_invitations`) as evidence, then correct
  mission.md, the teardown summary and the commit-message wording. Do not claim
  it in the continuity doc until the artifact exists.

### 9. VAL-FAIL-001 is claimed 14/14 while its evidence records a FAIL

- **Location:** `docs/handoffs/SESSION-CONTINUITY-2026-12-19.md:25` vs
  `.zenith/.../evidence/VAL-FAIL-001/failure-modes.md:30,235-263`.
- **What is wrong:** the evidence summary says "12 PASS, 1 PASS with caveat and
  1 FAIL (#14, publish does not dry-run)". The continuity table says
  "14/14 after fixing the publish dry-run". The fix is real in code
  (`loom-engine/windows-kit/lead_pipeline.py:804-816`) and has a test, but the
  evidence file was never updated, so the "14/14" claim has no matching
  artifact.
- **Minimal fix:** re-run #14 against the fixed board and update
  `failure-modes.md`, or change the continuity line to "13/14 evidenced; #14
  fixed in code with a unit test, not re-measured".

### 10. The "3 contradictions" rate-card claim is contradicted by its evidence

- **Location:** `CODEX_GEMINI_LOG.md` entry added by `f256597` ("The conflict
  check reports 3 distinct contradictions ...") vs
  `.zenith/.../evidence/VAL-RATE-001/report.md:158-181,191-202`.
- **What is wrong:** the report states that `rate-card.ts` did not exist when it
  was written, that `findRateCardConflicts` **could not be executed**, and its
  manual analysis found **one** conflict (725 vs 795) plus one "needs
  clarification" (free inspection). The report is also stale about the copilot
  context ("still only carries catalog", `:199`), which the same commit
  changed. The log claim of 3 distinct contradictions is not backed by any
  artifact.
- **Minimal fix:** re-run `seed-demo-rate-card.ts` now that the module exists,
  record the real conflict list, update the report, and correct the log line.

### 11. A privileged local scratch harness was committed

- **Location:** `web/.ha-local.ts:1-17` (added by `8a14442`).
- **What is wrong:** it is a one-off local script that imports `adminSql`
  directly (the owner-pool allowlist test only scans `web/src`, so this path is
  not reviewed), shells out to `/tmp/ha.py`, and assumes a local `127.0.0.1`
  database. It contains no secret, but it is dead weight and an unreviewed
  privileged access path in the shipped tree.
- **Minimal fix:** delete it. If it is needed, move it to a documented script
  that uses `withDemoWorkspaceLock` (demo + agency re-check) and a real CLI.

### 12. An empty or truncated intro cache is treated as valid

- **Location:** `loom-engine/video/scripts/render_prospect.py:81-84`
  (`intro_cache_hit` only checks `is_file()`), enshrined by
  `loom-engine/video/scripts/test_intro_cache.py:83`
  (`test_empty_cache_entry_still_counts_as_present`).
- **What is wrong:** a zero-byte or corrupt cached opening is reused and the
  final concat fails late, after the body render. The test asserts the unsafe
  behaviour.
- **Minimal fix:** require `stat().st_size > 0` (ideally an ffprobe of one
  video stream) and change the test to expect a miss.

---

## NITPICK

1. **Generated media is untracked and unignored.** `.gitignore` has no entry
   for `Final-Videos/`, `generated_images/`, `takes/`, `masters/`,
   `web/public/videos/`, `qa-screenshots/`, `library-read-*/`; all are currently
   `??` (see working-tree list). One `git add -A` would commit gigabytes.
   Add ignore rules (keep the tracked fast-render assets as explicit
   exceptions).
2. **Large binaries committed.** `8a14442` adds
   `.../fast-render-pilot/public/prospect/toemrer-.../website_home.png` (4.3 MB),
   `site_hero.png` (4.0 MB) and `.../public/audio/calm_documentary_bed.wav`
   (2.1 MB). The WAV is a runtime input for `loom_intro.py`, so it must exist,
   but consider a compressed format and/or Git LFS.
3. **A signed demo capability is committed.** `.zenith/.../VAL-SEC-001/demo-link-headers.txt:8`
   contains the full `omni_demo_tenant` token (expired 2026-12-18 23:08 UTC), and
   the cookie jars contain more. Expired, demo-only, but still a credential
   artifact; redact the values in evidence.
4. **Dead, arbitrary USD constants.**
   `web/src/lib/showcase/prospect-offer.ts:25-27` defines
   `STANDARD_OFFER_USD = 490` and `RECEPTIONIST_ONLY_USD = 270` (unused), under a
   comment that says the numbers come from `offer-pricing.ts` - they do not, and
   no USD offer exists. Delete or derive them.
5. **The derived prepaid monthly rate is not an approved amount.**
   `web/src/lib/showcase/offer-pricing.ts:30` (`433`) is shown in
   `web/src/components/showcase/DownsellFeatureCards.tsx:74` ("Svarer til 433
   €/md") but is absent from `APPROVED_EUR_AMOUNTS` (`:38-43`), so the reply
   guard would flag the app's own copy if the assistant repeated it. Also
   `433 x 3 = 1,299 != 1,300`. Add it to the approved set or show "1.300 € / 3
   mdr.".
6. **Rate-card conflict detection over-attributes amounts.**
   `web/src/lib/pricing/rate-card.ts:224-240` flags every amount on a line that
   mentions an hourly rate or call-out (including other services' amounts), and
   `:242-259` checks every amount on a line that merely contains a service name.
   These are warnings fed to the model, so noise teaches it to ignore the card.
   Attribute amounts to the nearest concept, or compare sets.
7. **One global VAT flag.** `web/src/lib/pricing/rate-card.ts:100` takes VAT
   from the first item that states it, even when the catalog mixes incl./excl.
   items.
8. **Several tests verify source text, not behaviour.**
   - `web/test/review-invitations.test.ts` is entirely regex over source files.
   - `web/test/demo-seed.test.ts:24-58` is source regex; the real DB test at
     `:60` is skipped unless a local `DATABASE_URL` is set, so "836/836" does
     not say whether it ran.
   - `web/test/qa-fixes-regressions.test.ts:52-82` asserts source ordering via
     `indexOf` and the exact `if (emergency && !isLifeSafetyEmergency(text))`
     string; it never reproduces the original bug (fee appended *before* the
     guard), so it would not have caught it.
   - `web/test/demo-seed.test.ts:303-321` disables the append-only trigger in
     cleanup; rollback protects it, but it is a sharp tool on a shared table.
9. **Wrong error mapping.** `web/src/lib/db/mutations.ts:845` maps
   `not_agency` to "Only demo workspaces can be seeded" (409) instead of an
   access error.
10. **"Owner-only" is not what the code enforces.**
    `web/src/app/(client)/portal/review-actions.ts:25-43` uses
    `authorizeAuthenticatedMutation`, which also allows agency staff; and the
    claim always records `channel: 'copy'` (`:71-72`) even when the SMS path
    runs.
11. **Contact PII on a public page.** `showcase-portfolio.ts:19-24` feeds
    phone, e-mail and memory summary to an unauthenticated showcase. Fine for
    synthetic demo data, but there is no guard against a demo tenant that has
    real inbound leads.
12. **Unverifiable assurance copy.** "nightly backups" and "at-rest
    encryption" in the welcome/enterprise sections have no artifact in the
    repo; the test only checks that banned claims are absent.
13. **Unused imports.** `web/src/lib/showcase/sales-reply.ts:2` still imports
    `RECEPTIONIST_ONLY_DKK` and `STANDARD_OFFER_DKK`; neither is used
    (`noUnusedLocals` is off, so tsc stays green).
14. **Test counts are self-reported.** "836/836", "831/831", "824/824",
    "821/821" appear in logs and commit messages with no committed run output.
15. **VAL-SEC-001 labelled 4/4.** Case 2 is code-only with no non-demo tenant on
    the VM (`VAL-SEC-001/summary.md:39-51`); the summary is honest, the
    continuity table's "PASS 4/4" compresses that away.

---

## What checked out (no finding)

- **Demo reset trigger (safety):** `web/src/lib/db/mutations.ts:650-668` runs
  inside `withDemoWorkspaceLock` (`web/src/lib/db/demo-workspace-reset.ts:19-30`),
  which re-checks `workspace_type='demo'` under `FOR UPDATE` and agency
  membership. The trigger is disabled and re-enabled in the same transaction,
  so any failure rolls both back. The caller also refuses non-demo workspaces
  (`mutations.ts:721-723`). This is demo-only and re-enabled, as claimed.
- **Tenant isolation:** no actual isolation break was found in these commits.
  The owner-pool additions are tenant-scoped with UUID validation; migration
  0052 has RLS plus a tenant-reassignment trigger; the review claim is atomic
  and tenant-scoped; the teardown script refuses anything non-demo and
  re-checks under a row lock.
- **112 ordering:** the fee is now appended after `ensureChatComplianceReply`
  and no later code reassigns `result.reply`
  (`receptionist-text-turn.ts:415-437`, checked to `:521`). The structural fix
  is correct; only the classifier coverage (#3) is weak.
- **Free-claim grounding:** `correctFreeClaimReply`
  (`customer-chat.ts:478-517`) is catalog-backed, does not treat "ikke gratis"
  as a claim, and its correction deliberately bypasses the numeric stripper.
  The five tests are meaningful (though the targeted test suite was not run).
- **Scraper fix:** word-boundary matching plus "prefer a real page" is correct,
  and `test_contact_link_prefers_page_over_skip_anchor` is a real browser test.
- **Teardown script safety:** dry-run default, explicit selector, non-demo
  refusal, shared-user/agency-address refusals, re-check under lock.
- **Deployed VM:** health endpoint green at 2026-12-19T18:58:39Z.

## "Done / PASS / fixed" claims from today, checked

| Claim | Source | Status |
|---|---|---|
| Scraper PASS after fix, suite 6/6 | 19 Dec log | Code + real test present; suite not runnable here |
| Captures 11/11 in 39.2 s | 19 Dec log | Backed by `VAL-LIVE-001/report.md:29,63` |
| Knowledge compile failed 3x, 4/5 receptionist answers degraded | 19 Dec log | Backed by `VAL-LIVE-001/report.md:28-30,49-53,65-77` |
| Grounding fix, web 836/836 | 19 Dec log | Code + 5 tests present; count not independently verified |
| Three-scene pilot: Heide 30.52 s, Kirkegaard 34.86 s | 19 Dec log | Self-reported benchmark; no committed run output |
| Video baseline 27 MATCHES | 19 Dec log | Self-reported; no machine artifact |
| VAL-FAIL-001 14/14 | Continuity doc | Contradicted by its evidence (#9) |
| VAL-MIG-001 / 0052 production | Continuity doc | Contradictory docs, no artifact (#8) |
| VAL-RATE-001 3 contradictions | Commit log | Contradicted by its report (#10) |
| VAL-QUIZ-001 still failing | Continuity doc | Matches `VAL-QUIZ-001/score.md` (honest) |
| VAL-BOARD-001 blocked | Continuity doc | Honest, no Windows host |
| VAL-REP-001 3/3 (484/478/483 s) | Continuity doc | Matches `VAL-REP-001/runs.md:15-17` |
| VAL-TEARDOWN-001 PASS | Continuity doc | Dry-run only, as annotated (`summary.md:37-59`) |
