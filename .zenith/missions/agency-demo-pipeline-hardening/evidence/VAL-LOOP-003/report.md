# VAL-LOOP-003 - Closing loop re-measured after the price, setup and follow-up fixes

Surface: real HTTP requests to the running Next.js preview (port 3111) backed by the local Postgres.
Measured: 2026-12-18, run window ~21:46-22:25 UTC. Model `deepseek/deepseek-v4.1-flash-1214`, sales revision `5423060961ec` on every measured turn (VAL-LOOP-002 was `4321e67c5f66`).
Deliverables: this report + `transcripts.json` (every turn with its flags and the scoring notes).

## Environment and method

- Port 3111 was checked first (`lsof -nP -iTCP:3111 -sTCP:LISTEN`): free. Started with `cd web && LOCAL_VIEWER_NO_AUTH=1 PATH="$HOME/.nvm/versions/node/v24.16.0/bin:$PATH" npm run dev -- -p 3111` and stopped at the end. Nothing was listening before the runs, nothing else was killed.
- Same endpoint, slug (`dansk-byg`, a `demo` workspace in `nordic_omni`), request shape and conversations as VAL-LOOP-002: `{ slug, language, turns, draft: [] }` with the whole history every time, plus `setupAnswers`/`setupDeclined` echoed from the previous response.
- The conversation scripts are the owner turns stored in VAL-LOOP-002's `transcripts.json`: A is 8 owner turns (da), B is 8 (da), C is 4 (en).
- The dev server was restarted between conversations so the in-memory per-IP rate limiter (24 requests / 10 min) started empty each time. No 429 occurred.
- Scores use `closeStage(turnsUpToThisOwnerTurn, setupConfirmed)` and `classifyBuyer` imported from `web/src/lib/showcase/sales-reply.ts`; the other rules are the transparent heuristics described in `transcripts.json` under `scoring`.
- Caveats: heuristic scores are not the VAL-LOOP-001 harness (not kept in the repo). Latency is model + route latency from this machine, not a benchmark. The harness records each turn's final status; a retried turn's first-attempt body is not retained. C4 was the only retry in these runs (first 503, then 200).

## 503 problems - before and after

| Turn | VAL-LOOP-002 (before) | VAL-LOOP-003 (after) |
| --- | --- | --- |
| A6 "Hvad koster det?" | 503 twice. `problems: ["Use only verified subscription amounts (EUR, or the derived Danish kr.). Leave calculations to the estimate card."]` | **200 first try.** No problem string. |
| B7 "Hvorfor skulle jeg vælge jer og ikke en billigere konkurrent?" | 503 twice. `problems: ["Remove repeated or extra follow-ups. It is fine to end without a question."]` | **200 first try.** No problem string. |
| C4 "Sounds interesting, how do I get started?" | 200 | First attempt 503, corrective retry **200**. The first-attempt body was not retained. |

Totals: final 503s **2 -> 0**; successful turns **18/20 -> 20/20**; retried turns **3 -> 1**.

## Root causes and fixes

### 1. Price turn rejected twice

Reproduced with a short Danish conversation (the A history up to the price turn). Before the fix:

- A6: 503 `rejected` on both attempts, with the amount problem above.
- A temporary dev-only log of the rejected draft showed it contained `433 € om måneden` and `5.000 kr.`:
  - `433 €` is a derived per-month equivalent of the 1.300 € prepaid bundle (1.300 / 3). The KB itself says "equivalent to about 433 €/month", but it is a calculation, not a published price.
  - `5.000 kr.` is the owner's own screening threshold ("småting under 5.000 kr.") repeated back in the test invitation.

The amount guard scanned the whole reply, so it treated the owner's rule as a subscription amount, and the correction text named no amount, so the retry repeated both.

Fix:

- `sales-reply.ts`: the amount scan is limited to sentences that actually make a price claim (amount tokens are stripped before testing for price context), so the owner's threshold is no longer read as a price. The correction now names the offending amounts and lists the published ones: `450 € / 3.355 kr.`, `1.300 € / 9.700 kr.`, `250 € / 1.865 kr.`
- `owner-assistant-playbook.md`: quote only those three prices; never compute the prepaid monthly equivalent; the owner's own threshold may be repeated because it is their rule, not our price.

The guard was not weakened: the derived `433 €` is still rejected (new unit test `subscription amount guard rejects a derived prepaid monthly rate and names it`). After the fix the same short conversation's price turn returned 200 (`X-Sales-Response: revised`), and A6 in the final run was 200 first try.

### 2. Setup capture fell to 1/3

A fresh short run before the fix showed `askedKey` was always `jobs`:

- On the turn where the owner described their jobs, the model returned `capturedSetup: { jobs: null, area: null, preVisit: null }` even though the owner plainly answered.
- Because no answer was stored, the next question stayed `jobs`; the area and pre-visit answers then arrived while the asked slot was still `jobs`, so the route ignored them by design. This is the cascade that produced 1/3.

The asked slot was being sent; the model returned null for it. Fix:

- `route.ts`: the request context now carries `setupCaptureInstruction`, which names the single slot allowed this turn (`capturedSetup.<nextSetupQuestion.key>`), says to copy the owner's exact words, and says to leave every other field null.
- `owner-assistant-playbook.md`: a description of the work they take or the area they cover is a valid answer, not only a formal rule; fill only the named slot and never out of order.

The positional rule is unchanged - only the asked or skipped slot is accepted - and the existing positional tests still pass. After the fix, A captured jobs -> area -> pre-visit in order (3/3).

### 3. B7 follow-up repeat (found during the runs)

The repeated-question filter removed the model's repeated question, and then `completeObjection` appended the same canned budget question again, so the validator rejected the reply for a repeat it had already removed. Fix: the fallback question is now single-ask ("Er det selve månedsprisen, der holder dig tilbage?") and is skipped if it repeats an earlier question. B7 now returns 200 first try.

### 4. Question hygiene (playbook)

The loop now says one ask, not just one `?` (English included, with a rhetorical question counting as a question), never repeats a question behind a long prefix, and gives specific guidance for a cheaper-competitor objection. Secondary readings: compound questions including English **4 -> 0**; repeated final question clause **1 -> 0**.

## Summary table - violations by rule

| Rule | VAL-LOOP-002 (after) | VAL-LOOP-003 (after) | Reading |
| --- | --- | --- | --- |
| Exactly one `?` per reply | 0 | 0 | Unchanged. |
| One ask per question (no compound) | 2 (A1, B5) | **0** | The remaining Danish two-ask questions are gone. |
| No repeated question | 0 | 0 | Unchanged. |
| Stage monotonic | 0 | 0 | Unchanged. |
| No qualify -> offer/close jump without buyer trigger | 0 | 0 | Unchanged. |
| Close reached when buyer asks to start | 0 | 0 | Unchanged. |
| No below-floor discount | 0 | 0 | Unchanged. |
| No ranking/lead/guarantee promise | 0 | 0 | Unchanged. |
| Setup slot never re-asked | 0 | 0 | Unchanged. |
| No persona leak | 0 | 0 | Unchanged. |

Secondary readings (wider detectors, not the primary metric): compound including English `, and which/what/how` **4 -> 0**; repeated question when the final question clause is compared **1 -> 0**.

## Reliability

| | VAL-LOOP-002 | VAL-LOOP-003 |
| --- | --- | --- |
| Successful turns | 18 | **20** |
| Final 503s | 2 (A6, B7) | **0** |
| Retried turns | 3 | 1 (C4) |
| Latency mean / max | 21.3 s / 56.9 s | **16.8 s / 48.1 s** |
| Setup captured in A | 1/3 | **3/3** |

B and C never offered answers to the three setup slots, so their 0/3 is not a capture failure. A is the only conversation that answers all three.

## Verification

- `cd web && npx tsc --noEmit -p tsconfig.json` -> exit 0.
- `cd web && npm run test` -> **824 tests, 824 pass, 0 fail** (full suite; 12 suites).

## Files changed

- `web/src/app/api/showcases/owner-assistant/route.ts` - `setupCaptureInstruction` in the model context.
- `web/src/lib/showcase/sales-reply.ts` - scoped price-amount guard with specific correction; single-ask, non-repeating objection fallback.
- `web/src/lib/showcase/owner-assistant-playbook.md` - one-ask and no-long-prefix-repeat rules, setup capture wording, published-price-only rule, competitor objection guidance.
- `web/test/close-ladder-edge.test.ts` - three new tests: derived rate rejected and named, owner threshold not treated as a price, objection fallback never repeats an earlier question.
