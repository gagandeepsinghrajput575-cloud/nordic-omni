# 03 — Token, Auth, SIP and Call-Lifecycle Audit

Research-only audit of the LiveKit voice path. No source files were modified.
Code evidence is from the current checkout; project docs (`CODEX_GEMINI_LOG.md`,
`READMEFIRST.md`, `document.md`, `docs/multi-client-isolation.md`) were read for
known bugs and prior fixes.

## Summary

The hard security boundaries are largely in place: token subject/identity is
server-derived, owner roles require real membership, rooms are tenant-namespaced
and re-checked against `call_logs`, SIP tenant resolution comes only from carrier
attributes + DID, and the worker refuses to guess a tenant. The remaining gaps
are lifecycle/abuse oriented: the demo minute cap is only checked at token mint,
`in_progress` rows are never swept, same-tenant callers can join another
contact's live room if they learn its name, and rate limiting is per-process and
trusts a spoofable forwarded IP.

## Findings

| # | Bug class | Status | Evidence | Risk |
|---|---|---|---|---|
| 1 | Over-permissive grants / token minted for wrong subject | fixed | `web/src/app/api/livekit/token/route.ts:21-27,117-120,176`; `web/src/lib/livekit/policy.ts:42-49,84-90` | Low residual |
| 2 | Joining another tenant's room / metadata leaking another call's id | partial | `token/route.ts:100-114`; `policy.ts:70-74,80-82`; `agent-worker/main.py:524-540` | Medium |
| 3 | Unauthenticated state mutation / capability leak | partial | `web/src/app/api/livekit/abandon/route.ts:9-15,22-37`; `token/route.ts:136-139` | Medium-Low |
| 4 | Token TTL / demo cap bypass | partial | `token/route.ts:136-163`; `agent-worker/services/db.py:910-939` | Medium |
| 5 | SIP inbound tenant resolution, metadata trust, caller normalization | partial (trust fixed) | `main.py:496-560,1145-1149,1160-1167`; `db.py:111-160`; `services/phone.py:10-19` | Low |
| 6 | Call status state machine (stuck / wrong terminal / overwrite) | partial | `db.py:390-424,883-908,910-939`; `token/route.ts:128-134`; `agents/customer_agent.py:1080-1086,1147-1153,1225-1231` | Medium |
| 10 | Rate limiting and fail-closed behavior | partial | `token/route.ts:32,45-48`; `policy.ts:93-126`; `abandon/route.ts:7,23` | Medium |

## Details

### 2. Same-tenant room join is not bound to the call's contact (partial)

`token/route.ts:100-114` permits a customer token to join an existing room when
the caller supplies `roomName`. It verifies the slug prefix (`policy.ts:80-82`)
and that a `call_logs` row with that `room_name` exists **for the tenant** and is
`in_progress` (`policy.ts:70-74`). It does not compare the row's `contact_id`
with the authenticated/linked `contactId` of the joiner. Any customer of the same
tenant who obtains the room name (e.g. from logs, a shared browser, or a saved
token response) can subscribe to that live call's audio and, because
`canPublish: true` (`token/route.ts:176`), inject audio. Metadata is then
inconsistent (`contact_id` = joiner, `call_id` = host call,
`token/route.ts:169-174`).

Cross-*tenant* joins are correctly blocked: the prefix check is backed by the
`tenant_id` filter in SQL, and SIP metadata cannot override tenant/contact
(`main.py:524-540`).

Recommended fix: when `joinRoom` is set, require `roomCall.contact_id ===
access.contactId` (return 403 otherwise), and consider `canPublish: false` for
joiners. Carry the host `contact_id` into token metadata instead of the joiner's.

### 3. Abandon endpoint is capability-only with weak rate limiting (partial)

`abandon/route.ts:22-37` is unauthenticated and mutates `call_logs`, but only for
`status = 'ringing'` and only by unguessable attempt UUID. That is an acceptable
capability design. The weakness is the limiter: `clientIp()` reads
`x-forwarded-for`/`x-real-ip` (`abandon/route.ts:9-15`), values a client can spoof
when no trusted proxy overwrites them, and `FixedWindowRateLimiter` is in-process
memory (`policy.ts:93-126`), so multiple instances each allow a full window. The
token route also inserts `ringing` rows anonymously by design
(`token/route.ts:136-139`).

Recommended fix: use the platform-provided client IP (or a trusted-proxy hop
count), back the limiter with a shared store, and consider signing the
`attemptId` (HMAC) so only the minting client can abandon it.

### 4. Demo cap is a mint-time check, not an enforced budget (partial)

`token/route.ts:142-163` sums `call_logs.duration_seconds` and clamps the token
TTL to the remaining 35-minute demo budget. But:

- LiveKit does not disconnect a participant when the JWT expires, so an active
  call can run past both the 15-minute TTL and the 35-minute cap; only the
  initial join is validated.
- `duration_seconds` is written at finalisation (`db.py:910-939`, `GREATEST`).
  Calls that crash, are abandoned, or stay stuck in `ringing`/`in_progress`
  contribute 0, so repeated abandoned attempts can consume unlimited wall time
  without reducing the budget.
- Concurrent demo calls each compute the same remaining budget and can overshoot.
- `remainingSeconds < 60` still yields a 60-second token (`token/route.ts:162`).

Also, the `ringing` row is inserted (`:136-139`) **before** the cap check
(`:145-163`), so a 429 leaves an orphan `ringing` row with no client to abandon
it.

Recommended fix: enforce the demo budget in the worker/session (max session
duration from tenant type) or via an idempotent server-side usage ledger updated
on connect/heartbeat, not only at mint; move the cap check before the insert and
mark the row missed on rejection; account for concurrent sessions.

### 5. Caller-number normalization is lossy (partial; tenant trust fixed)

Tenant/role/contact cannot be overridden by SIP JSON metadata
(`main.py:524-540`), the tenant is resolved only from the called DID
(`main.py:1145-1149`), ambiguous DIDs raise and fail closed (`db.py:140-151`),
and unknown/inactive tenants are refused (`main.py:1160-1167`). Caller identity
uses `normalize_phone` (`phone.py:10-19`), which strips non-digits and prepends
`+` without inferring a country code. A caller-ID like `4512345678` becomes
`+4512345678` (correct for DK only by accident), while `12345678` becomes
`+12345678` and will never match a stored Danish contact. This is a correctness/
contact-matching issue, not a tenant-isolation one.

Recommended fix: normalize against the tenant's default country (e.g. `+45`)
when the number has no country code, and reuse the exact same function for
storage and lookup.

### 6. Call status state machine (partial)

Good: `ensure_call_log` atomically claims a room, sets `in_progress`, and will
not revive a terminal call (`db.py:390-424`). `update_call_status` refuses
terminal rows (`db.py:899-901`). `finalise_call` preserves `completed`, `missed`
and `merged_live_with_owner` (`db.py:919-925`).

Gaps:

- `finalise_call` **overwrites** `dire_hold_for_owner` with `completed`/`missed`.
  A call escalated to the owner loses its escalation status (the `dire_reason`
  and `summary` survive). `owner_consulting_ai` and
  `ai_relaying_owner_instruction` are never written anywhere.
- Only `ringing` rows are swept (`token/route.ts:128-134`), lazily and only on
  the next call for the same tenant. `in_progress` rows from a crashed worker are
  never swept, so they stay active forever and appear joinable.
- The sweep is a blanket `created_at < now() - 15 min` update; a genuinely active
  attempt still in `ringing` (worker queue/capacity delay) would be marked
  `missed`.
- `missed` vs `completed` is inferred from any user turn (`main.py:750`); a caller
  who says one word and hangs up is `completed`.

Recommended fix: preserve `dire_hold_for_owner` in the finalise `CASE` (or add a
terminal `dire_escalated` status), sweep stale `in_progress` rows with an
`updated_at` heartbeat, skip rows that have a live participant/active token, and
record a terminal reason separately from the summary.

### 10. Rate limiting and fail-closed behavior (partial)

Fail-closed paths are good: tenant must be `active` (`policy.ts:38`), contact
must belong to the tenant (`policy.ts:55-57`), unknown DID refuses
(`main.py:1160-1167`), and duplicate DIDs raise (`db.py:149-151`).

Rate limiting is best-effort: 10/min per session user or `tenant:contact`
(`token/route.ts:32,45-48`) and 30/min per client IP for abandon, both in a
per-process `Map` (`policy.ts:93-126`). Horizontal scaling multiplies the limit,
restarts reset it, and the abandon key is spoofable via `x-forwarded-for`. The
policy comment itself notes edge limits are required in production
(`policy.ts:92`).

Recommended fix: shared-store counters (or edge/WAF limits), trusted client IP
extraction, and a per-tenant (not just per-contact) cap on token minting.
