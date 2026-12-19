# VAL-FAIL-001 - Agency demo pipeline failure modes

- Mission: agency-demo-pipeline-hardening (lane W2, VAL-FAIL-001)
- Repo: /Users/gaganrajput11/the final form
- Date: 2026-12-18
- Mode: Zenith Mode B (inline). No Zenith runtime/ACP adapter was used; independence is
  session-internal. Every verdict below is labelled by evidence strength.
- Constraints honoured: read-only on the VM, no data mutation, no disk filling, no secrets
  printed. Runtime probes redirected all writes to a temp dir or used `--dry-run`/temp files.
- Method legend: VM-read-only | runtime (local probe of the real code path) | unit (function
  or existing test) | code-review (weakest) | simulated.

## Verdict table

| # | Failure mode | Method | Verdict | Half-created demo possible? |
|---|---|---|---|---|
| 1 | VM unreachable / TLS error | runtime + code-review | PASS | No (fails before any write) |
| 2 | Expired agency login | code-review | PASS | No |
| 3 | Compile timeout | runtime + code-review | PASS | Yes (workspace can exist, knowledge unapproved) |
| 4 | Fallback compiler | code-review | PASS (explicitly rejected by default) | Yes if fallback is approved |
| 5 | Knowledge rules failing | runtime (unit of validator) + code-review | PASS | Yes (draft exists, not approved) |
| 6 | Fewer than 3 photos | runtime + code-review | PASS with caveat (default allows fallback) | No |
| 7 | Missing offer/review tokens | runtime (board guard) + code-review (routes) | PASS | Yes (demo exists, capture never runs) |
| 8 | Expired tokens | unit (existing tests) | PASS | Links dead, demo may exist |
| 9 | Duplicate workspace name/slug | VM-read-only (schema) + code-review | PASS (slug only; name not unique) | No new demo |
| 10 | Seed re-run | unit/integration test (existing) | PASS | No (idempotent repair) |
| 11 | Partial capture | code-review | PASS for pipeline; WEAK for capture_app_ui.py | Yes (demo without full captures) |
| 12 | Disk full | simulated (df) + code-review | PASS with caveat (generic board-store error) | Yes (non-transactional seed) |
| 13 | Two concurrent jobs | runtime (submit merge) + code-review + VM schema | PASS with caveat (service_jobs has no unique key) | Partial rows possible, not duplicate contacts/quotes |
| 14 | Missing YouTube credentials | runtime + code-review | FAIL (publish does not dry-run) | N/A (no YouTube URL; demo/video already exist) |

---

## Detail and strongest evidence

### 1. VM unreachable / TLS error - PASS
Method: runtime probe of the real code path (`seed_demo`) + code-review.

Observed (runtime, local, no network mutation):
- connection refused (`https://127.0.0.1:1`):
  `SeedUnavailable: Demo seeding could not reach the app (URLError); using the manual demo flow.`
- bad host / DNS (`https://no-such-host.invalid`): same readable `URLError` message.
- TLS handshake failure (spoke HTTPS to a plain-HTTP listener): same readable message.

Code: `loom-engine/windows-kit/lead_pipeline.py:230-239` catches `HTTPError`, `URLError`,
`OSError`, `ValueError` and raises `SeedUnavailable` with a human message; `_stage_demo`
(564-578) logs it and falls back to the manual flow. `system_checks` uses `_port_open`
(753-762) which swallows `OSError`. `customize_prospect_ui.py:160-170` raises a readable
`RuntimeError('Demo entry failed ... landed on <url>')` and `:174` `Blocked: <name>`.

Half-created demo: no. The seed/login POST fails before any row is written; the manual
demo flow then fails at login (`outreach_checks.py:167 require(res.ok,'Agency login failed.')`).

### 2. Expired agency login - PASS
Method: code-review (no runtime DB/session available in this lane).

- `web/src/lib/auth/session.ts:194-197`: if `expires_at < now`, the session row is deleted
  and `readSession` returns `null`.
- `web/src/lib/auth/guard.ts:12-18`: `requireUser` calls `redirect('/login')` when there is
  no session (also `/account/password` and `/no-access` branches).
- `web/src/middleware.ts:9-11,38-50`: the edge gate only checks that a cookie exists, so a
  stale/expired cookie falls through to the server-side redirect instead of bouncing
  forever (`/login` is not a protected prefix).
- Demo capability expiry is unit-tested: `web/test/demo-access.test.ts:40-46`.

Half-created demo: no; the user is redirected to /login.

### 3. Compile timeout - PASS
Method: runtime probe + code-review.

Observed (runtime): calling the real `Runner._command` with a 1s timeout on a sleeping
subprocess raised `StageError: Timed out after 1 seconds.`

Code: `lead_pipeline.py:510-531` starts a `threading.Timer(timeout, stop)`; `stop()` kills
the process; after `wait()` it raises `StageError(f'Timed out after {timeout} seconds.')`.
The compile-draft step runs inside `_stage_demo` with `demoTimeoutSeconds` (default 900,
`lead_pipeline.py:600`); the in-browser draft wait is `draft.wait_for(timeout=100000)` in
`outreach_checks.py:203`.

Half-created demo: yes. The workspace can already exist when compile times out; the stage
is marked failed and knowledge stays unapproved (re-runnable, idempotent).

### 4. Fallback compiler - PASS (detected and rejected by default)
Method: code-review.

- `outreach_checks.py:116-123` `DEFAULT_KNOWLEDGE_RULES` sets `forbid_fallback: True`.
- `outreach_checks.py:150-151`: if the review badge contains "fallback", it appends
  `AI compilation fell back`; `:210` then raises
  `ValueError('Knowledge review failed: ...; AI compilation fell back')`.
- The badge is read from the page in `KNOWLEDGE_REVIEW` (`outreach_checks.py:112`).

When it triggers: the app's AI knowledge compiler fell back to a non-AI/heuristic draft; the
board refuses to auto-approve it. A separate photo fallback exists
(`customize_prospect_ui.py:31-43,129-136`, config `allowPhotoFallback`) and is a different
mechanism.

Half-created demo: yes if an operator approves the fallback draft manually; by default the
run stops before approval.

### 5. Knowledge rules failing - PASS
Method: runtime exercise of the pure validator + code-review (no test file exists for it).

Observed (runtime, imported `outreach_checks.knowledge_problems`, no DB/API):
- clean review -> `[]`
- bad review -> `['Services: 0 < 1', 'FAQs: 0 < 1', 'Rules: 0 < 1', 'Questions: 0 < 1',
  'missing section: Services', 'missing section: Guardrails', 'missing section: Qualification',
  'forbidden text: lorem ipsum', '2 review warnings', 'AI compilation fell back']`

Code: `outreach_checks.py:126-152`. The API POST was intentionally NOT performed (it would
mutate). No unit test covers `knowledge_problems` (searched `loom-engine` and `web/test`).

Half-created demo: yes - a draft can exist while validation fails; approval is blocked.

### 6. Fewer than 3 photos - PASS with caveat
Method: runtime probe + code-review.

Observed (runtime): `_stage_assets` with a 1-photo bundle and `allowPhotoFallback=False`
raised `StageError: Found 1 project photos; three verified projects are required.`

Code: `lead_pipeline.py:558-562`. If `allowPhotoFallback` is true (the DEFAULT,
`DEFAULTS` line 59) it only logs `Only N project photos found; master fallback images will
fill the rest.` and continues; `customize_prospect_ui.fill_photos` (31-43) tops up to three
from master imagery. Duplicate project photos are rejected in
`outreach_checks.py:69-70`. So the hard guard is real but off by default.

Half-created demo: no - this is the assets stage, before any demo exists.

### 7. Missing offer/review tokens - PASS (board guard runtime; routes code-review)
Method: runtime (board guard) + code-review (HTTP routes; no server was listening on 3111/3000).

Observed (runtime): `_stage_screens` on a lead with a tenant and lead_id but no offer_path
raised `StageError: Add offer_path for this lead (used as LOOM_OFFER_PATH).`

Code:
- Board: `lead_pipeline.py:625-628` requires `lead_id`, `offer_path`, `review_path`.
- Routes: a request to `/api/review/<garbage>` hits `verifyReviewToken` -> null ->
  `jsonError('Invalid or expired review link', 403)` (`web/src/app/api/review/[token]/route.ts:55-58,113-116`).
  `/api/quotes/offers/<garbage>` -> `jsonError('Invalid or expired formal offer link', 403)`
  (`.../quotes/offers/[token]/route.ts:59-62,219-222`). A request with no token segment does
  not match the dynamic route (Next 404).

Half-created demo: yes - the demo workspace is created in the `demo` stage; capture cannot
run without these tokens.

### 8. Expired tokens - PASS
Method: unit (existing tests).

- Formal offer token rejects `exp <= now`: `offer-tokens.ts:96-98`; tested in
  `web/test/formal-offer-and-ui.test.ts:42-51` (`expired` minted with `-60` -> `null`).
- Review token rejects `exp <= now`: `review/tokens.ts:64-67`; tested in
  `web/test/pass2-security-regression.test.ts:102-104` and `:118-120`.
- Demo capability rejects `exp <= now`: `demo-access.ts:72`; tested in
  `web/test/demo-access.test.ts:40-46`.
- Magic-login link rejects past `exp`: `session.ts:330-332`.

Half-created demo: the demo can exist while its offer/review links have expired (403).

### 9. Duplicate workspace name/slug - PASS (slug only)
Method: VM-read-only schema inspection + code-review.

- DB: `db/migrations/0001_baseline.sql:113` `slug VARCHAR(100) UNIQUE NOT NULL`; reinforced by
  `db/migrations/0002_contact_identity.sql:24` `tenants_slug_uniq`. There is NO unique
  constraint on tenant `name` - duplicate names are allowed, only slugs collide.
- App mapping: `web/src/app/(agency)/agency/clients/new/actions.ts:83`
  `'That slug is already taken. Pick another one.'`; `web/src/lib/db/mutations.ts:27-37` maps
  Postgres `23505` to `DuplicateError`. The board also refuses a name/slug already owned by
  another demo (`outreach_checks.py:176-177`).
- `demo-seed` validates exactly one of tenantId/slug (`demo-seed/route.ts:12-26`).

Half-created demo: no new demo is created on a slug conflict.

### 10. Seed re-run - PASS (cite the proof)
Method: existing integration test (not executed here; needs a local DATABASE_URL).

Proof: `web/test/demo-seed.test.ts:140-154` runs `seedDemoWorkspace` a second time and asserts
the same leadId/jobId/offerQuoteId/estimateQuoteId, `idempotent === true`, every `seeded.*`
flag false, and unchanged row counts. Marker-based idempotency is implemented in
`web/src/lib/db/mutations.ts:372-378,504-514,705-713`, backed by unique indexes
`contacts_tenant_email_uniq` (0002:18) and `idx_contractor_quotes_tenant_idempotency` (0042:86).

Half-created demo: no - a re-run repairs/finishes a partial seed.

### 11. Partial capture - PASS for the pipeline; WEAK for capture_app_ui.py
Method: code-review.

- Pipeline capture `customize_prospect_ui.py` fails loudly: `Blocked: <name>` (:174),
  `Target outside frame` (:217-218), placeholder/previous-name checks (:219-222),
  `Agency chrome visible` (:228-230), and `Incomplete recapture. Saved UI preserved.`
  (:297-298).
- Board re-checks every required screen: `lead_pipeline.py:643-645`
  `Missing app captures: ...` (SCREENS defined at :36-37).
- WEAK: the secondary `loom-engine/video/scripts/capture_app_ui.py:41-47` only prints
  `[WARN] Could not capture ...` and continues - it does not fail loudly and is not the path
  the board uses.

Half-created demo: yes - the demo exists while captures are incomplete; the pipeline marks
the stage failed.

### 12. Disk full - PASS with caveat (SIMULATED)
Method: simulated (disk inspection) + code-review. The disk was NOT filled.

Observed: `df -h .` -> 460Gi total, 244Gi used, 183Gi available, 58% capacity.

Code: the board store writes a temp file then atomically replaces
(`lead_pipeline.py:307-311`); on `ENOSPC` the `OSError` propagates, `Runner._loop` catches it
and logs `Runner error: ...` (`:439-442`) - a generic message, not a clean `StageError`.
Subprocess stages (capture/render/publish) would exit non-zero -> `StageError: Command exited
with code N.` (:532-533). The knowledge report write (`outreach_checks.py:207-209`) would
raise before approval.

Half-created demo: yes - `seedDemoWorkspace` is several separate transactions, so a crash
mid-seed leaves partial rows; the idempotent re-run completes it.

### 13. Two concurrent jobs - PASS with caveat
Method: runtime (submit merge) + code-review + VM schema.

Observed (runtime): submitting the same slug twice before the worker starts returned
`{'queued': True}` then `{'queued': True, 'merged': True}`; the queue stayed
`['demo-slug']` (no duplicate job).

Code: `Runner` has a single worker thread, a `Condition` lock, one `job` and a `queue`
(`lead_pipeline.py:379-447`); `submit` refuses a running slug and merges a queued one
(`:396-414`). This is in-process only - two board processes (or two machines) share only
`leads.json`, whose `threading.RLock` (`:294`) does not cross processes; atomic replace
prevents corruption but not last-writer-wins.

Demo-seed concurrency: contacts are protected by `contacts_tenant_email_uniq` (0002:18) and
quotes by `idx_contractor_quotes_tenant_idempotency` (0042:86), so those cannot duplicate.
CAVEAT: `service_jobs` (0029:136-149) has no unique constraint, so two concurrent seeds can
insert two completed jobs (the code does select-then-insert at mutations.ts:643-673).

Half-created demo: partial rows are possible; duplicate contacts/quotes are not, duplicate
service jobs are.

### 14. Missing YouTube credentials - FAIL (does not dry-run)
Method: runtime + code-review.

Observed (runtime, temp files only):
- `youtube_stage.py --dry-run` with no credentials succeeds and writes
  `{"privacy": "unlisted", "dry_run": true}`.
- Without `--dry-run` and with the YouTube env vars unset it raises
  `ValueError: Missing YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN in leads.env.`

Code: the only `--dry-run` support is in `youtube_stage.py:116,121-122`; the board's publish
stage does NOT pass it (`lead_pipeline.py:688-691`), so with missing credentials the
subprocess exits non-zero and the stage fails with `StageError: Command exited with code 1.`
(readable cause is in the log). `system_checks` does surface it up front as
`youtube ... ok: false, detail: missing: ...` (`lead_pipeline.py:779-783`).

The expected behaviour ("publish stage reports a dry run instead of failing") is NOT
implemented in the board pipeline. The dry-run capability exists but is unwired.

Half-created demo: N/A - the demo and video already exist; only the YouTube URL is missing.

---

## Summary

- 14 items checked: 12 PASS, 1 PASS with caveat(s) counted above, and 1 FAIL (#14).
- Strongest evidence: runtime probes for #1, #3, #5, #6, #7, #13 and the YouTube dry-run/no-creds
  behaviour in #14; existing unit tests for #8 and #10; VM schema reads for #9 and #13.
- Weakest evidence (code-review only): #2, #4, #11, #12.
- Main real gap: the publish stage does not dry-run when YouTube credentials are missing (#14).
- Second real gap: `service_jobs` lacks a unique constraint, so concurrent demo seeds can
  duplicate a completed job (#13).
- `capture_app_ui.py` warns instead of failing on a partial capture (#11), though it is not the
  board's capture path.
- This mission was run in Zenith Mode B. A runtime validator would add independence
  (separate session replaying the same probes and routes against a live preview on :3111).
