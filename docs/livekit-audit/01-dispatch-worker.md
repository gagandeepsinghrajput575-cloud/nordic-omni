# LiveKit dispatch & worker audit

Research-only review of the token/dispatch path and the Python worker. No source files were modified.
Scope: `web/src/app/api/livekit/{token,abandon}/route.ts`, `web/src/lib/livekit/{policy,attempt}.ts`,
`agent-worker/main.py`, plus the SIP setup script and the docs that record known LiveKit defects.

## Summary

The dispatch contract is deliberately narrow: the web app mints server-owned room/identity names and
requests the named agent `nordic-omni`; the worker registers under the same name and refuses to route
without a signed tenant or a configured inbound DID. Most classic failure modes are addressed in code,
with tests behind the token policy, SIP ingress, concurrency, and call finalisation.

The remaining risk is not in dispatch itself but in lifecycle edges: a call can be mislabelled or left
non-terminal when a worker is killed, when the lazy TTL sweeper races an attempt, or when shutdown
finalisation outruns the process timeout. There is also no server-side check that a worker is actually
online before a token is minted. Region latency is a known, documented, unfixed configuration issue.

## Findings

| # | Bug class | Status | Evidence | Risk |
|---|---|---|---|---|
| 1 | Agent never dispatched / no worker / warmed process missing | Partial | `web/src/app/api/livekit/token/route.ts:177-182`; `agent-worker/main.py:91,198-199,1464-1472`; `web/src/app/api/health/route.ts:10-11` | Medium |
| 2 | Duplicate agent dispatch in one room | Fixed | `web/src/app/api/livekit/token/route.ts:94-114,177-182`; `web/src/lib/livekit/policy.ts:61-74` | Low |
| 3 | Participant linking / first participant leaves | Partial | `agent-worker/main.py:202-218,559,1193-1195,1299-1304,1334-1337` | Medium |
| 4 | Job metadata trust (tenant/call ids) | Partial (strong for SIP) | `agent-worker/main.py:507-540,559,923-931,1145-1167`; `agent-worker/tests/test_sip_ingress_and_provisioning.py:50-73` | Low-Medium |
| 5 | Room name collisions / guessable room names | Fixed | `web/src/lib/livekit/policy.ts:61-82`; `web/src/app/api/livekit/token/route.ts:99-114`; `agent-worker/services/db.py:399-424` | Low |
| 6 | Worker shutdown while a call is active | Partial | `agent-worker/main.py:856-918,1472`; `agent-worker/services/db.py:883-939`; `web/src/app/api/livekit/token/route.ts:128-134`; `deploy/nordic-omni-worker.service:15` | Medium-High |
| 7 | Concurrency slot leaks | Partial | `agent-worker/main.py:144-169,906-914`; `agent-worker/services/call_slots.py:29-52`; `agent-worker/tests/test_concurrency_lifecycle.py` | Low |
| 8 | Dev-mode reload / in-process auto-reload | Partial | `READMEFIRST.md:253,1170`; `agent-worker/.venv/.../livekit/agents/cli/_legacy.py:1834-1838` | Low |
| 9 | Region/latency mismatch (LiveKit project vs worker) | Missing | `READMEFIRST.md:875-877,1421`; `docs/REPAIR_LEDGER.md:122-123`; `docs/BUG_AUDIT_2.md:54` | Medium |
| 10 | Lazy TTL sweeper / background task racing an active call | Partial | `web/src/app/api/livekit/token/route.ts:122-140`; `web/src/app/api/livekit/abandon/route.ts:32-37`; `agent-worker/services/db.py:406-412,922-925` | Medium |

## Details and recommended fixes

### 1. Agent never dispatched / no worker available (Partial)

Protected: the agent name is pinned in the web token (`token/route.ts:177-182`), the worker
(`main.py:91,1469`), and the SIP dispatch rule (`agent-worker/scripts/setup_livekit_sip.py:100-101,122`).
The VAD is prewarmed once per process (`main.py:198-199`), CPU load never rejects a call
(`load_threshold=float("inf")`, `main.py:1471`), and the browser waits at most 30 s for agent audio
before failing honestly (`CallPanel.tsx:23,250`; `CallClientView.tsx:55,507-508`).

Gap: minting a token does not verify that any worker is registered or has a free slot. If the worker is
down, or all `MAX_CONCURRENT_CALLS` slots are held (`main.py:144-169`), the caller connects to an empty
room for 30 s. `/api/health` reports `agent: true` merely because the name string is non-empty
(`health/route.ts:10-11,26`) - this is already noted in `CODEX_GEMINI_LOG.md` ("does not actively probe
LiveKit server reachability or worker registration"). `LIVEKIT_AGENT_NAME` is also absent from the web
env schema (`web/src/lib/env.ts:32-44`) and from both real `.env` files, so web/worker agreement rests
on two independent defaults.

Fix: probe worker availability before returning a token (LiveKit agent-dispatch list, or fail the call
with a clear 503), have health check registered workers, add `LIVEKIT_AGENT_NAME` to the web env schema,
and assert web/worker values match at deploy time.

### 3. Participant linking (Partial)

Protected: room input is pinned to the resolved participant identity, so a colleague joining the room
cannot steal the audio subscription (`main.py:202-218,1348`); only the caller's own disconnect settles
consent (`main.py:1299-1304`); session close requests job shutdown (`main.py:1334-1337`).

Gap A: `read_metadata` uses `parsed.setdefault("participant_identity", <real identity>)`
(`main.py:559`). Because `parsed` is the participant's JSON metadata and the file itself calls that
"caller-controlled input" (`main.py:509-510`), a `participant_identity` key in metadata wins over the
real participant object. That can make the agent listen to a different participant, or close
immediately if the named identity never joins.

Gap B: the documented second-participant join path (`token/route.ts:94-114`) deliberately reuses the
first participant's room without a second dispatch. The agent is pinned to the first participant, so
when that person leaves the session closes and the joiner loses the agent; if the joiner connects
first, `wait_for_participant()` (`main.py:500`) returns the wrong human. No client currently passes
`roomName`, so this is latent rather than live.

Fix: assign `parsed["participant_identity"] = <real identity>` unconditionally (and strip it from JSON
metadata), add a unit test for that precedence, and either remove the join path or pin to the call's
creating participant explicitly rather than "first participant".

### 4. Job metadata trust (Partial, strong for SIP)

Protected: carrier attributes are the only source of SIP trust (`main.py:511-513`); on SIP transport all
tenant/contact/call ids from JSON are discarded and role is forced to `customer`
(`main.py:524-540`); SIP tenant selection uses only the dialled DID (`main.py:929-931,1145-1157`);
an unknown DID or inactive tenant refuses the call with no `limit 1` fallback
(`main.py:1159-1167`). Tests cover metadata failing to manufacture SIP transport
(`test_sip_ingress_and_provisioning.py:50-73`).

Remaining gap: the browser path trusts participant/job metadata for `tenant_id`, `contact_id`, and
`role` (`main.py:923-925,1156-1157`) without cross-checking the room-name tenant prefix that the token
route enforces on joins (`policy.ts:80-82`). This is safe while our token route is the only minter, but
one bad mint (or the identity precedence above) crosses tenants. The contact lookup itself is
tenant-scoped (`main.py:1208-1209`).

Fix: in the worker, derive the tenant slug from the room name and assert it matches the resolved tenant
before any DB write; keep the SIP override behaviour unchanged.

### 6. Worker shutdown while a call is active (Partial)

Protected: the shutdown callback is registered before connect and is the single idempotent owner of
cleanup (`main.py:856-918`); the slot is released only after DB/stream teardown (`main.py:906-914`);
`finalise_call` preserves `completed`, `missed`, and `merged_live_with_owner`
(`services/db.py:922-925`); `update_call_status` refuses terminal rows (`services/db.py:900`); a
confirmed human forward disables finalisation so it cannot overwrite the merged status
(`main.py:1389-1399`).

Gaps:
- `session_end_timeout=5.0` (`main.py:1472`) bounds the SDK `on_session_end` callback, not the
  `add_shutdown_callback` work. Finalisation can take longer: `preserve()` waits up to 10 x 0.5 s for a
  stable file (`services/recordings.py:44-45,297-311`), then copies/fsyncs and writes several DB rows.
  systemd allows only `TimeoutStopSec=20` and then restarts (`deploy/nordic-omni-worker.service:15`),
  so a slow disk or DB can get the process SIGKILLed mid-finalisation.
- `on_shutdown` does not cancel or await the still-running entrypoint. Consent handling or
  `start_post_consent_recording` can proceed after finalisation has read `should_record`, leaking a
  recorder or writing consent columns after the call was settled.
- The TTL sweeper only handles `ringing` rows (`token/route.ts:128-134`). A killed worker leaves an
  `in_progress` row forever, and `ensure_call_log` will not revive a terminal row
  (`services/db.py:406-412`).

Fix: bound the shutdown work (short `_wait_for` cap, write a `recording_status='pending'` marker first,
move the durable copy to a retryable post-call job), cancel/await the entrypoint task at the start of
`on_shutdown`, raise `TimeoutStopSec` above the worst-case finalisation, and add a reconciliation query
that closes stale `in_progress` rows using `updated_at` plus a worker heartbeat.

### 7. Concurrency slot leaks (Partial)

Protected: the slot is reserved before `accept()` and released if accept raises, including
cancellation (`main.py:153-169`); the registry is thread-safe and double-release is a no-op
(`services/call_slots.py:29-52`); shutdown releases in a `finally` (`main.py:906-914`); tests cover
50-way contention and cancelled accepts (`tests/test_concurrency_lifecycle.py`).

Gap: release depends on the shutdown callback, which is only registered once `entrypoint` starts
(`main.py:918`). A job that is accepted but never reaches the entrypoint (thread/executor failure) or
whose shutdown is killed (see #6) holds its slot until the process restarts. With
`load_threshold=inf` there is no second layer of backpressure.

Fix: add a supervisor-side timeout that releases slots for jobs with no running entrypoint, and log
`active_count` on every accept/reject so a leak is visible.

### 8. Dev-mode reload (Partial)

`READMEFIRST.md:253` still recommends `main.py dev`. In the installed SDK, in-process auto-reload has
been removed and the CLI only warns (`.../livekit/agents/cli/_legacy.py:1834-1838`); hot reload now
belongs to the external `lk agent dev` watcher, which reloads running jobs
(`.../livekit/agents/cli/watcher.py:60-75`). The practical pitfall is the opposite of the classic one:
`dev` no longer reloads, so a worker can silently run stale code while the page is refreshed.
`READMEFIRST.md:1170` correctly tells operators to `pgrep -f 'main.py dev'`.

Fix: document that `dev` is not hot-reloading in this SDK version (prefer `main.py start` for call
testing, or `lk agent dev` when hot reload is wanted), and note that `.env` changes always need a
worker restart.

### 10. Lazy TTL sweeper racing an active call (Partial)

The sweeper runs inline on the next token request for the same tenant and marks `ringing` rows older
than 15 minutes as `missed` (`token/route.ts:128-134`). The abandon route does the same for a browser
that gives up (`abandon/route.ts:32-37`).

Race: if the agent joins just after the row was swept/abandoned, `ensure_call_log` refuses to revive a
`missed` row (`services/db.py:406-412`) and `finalise_call` preserves it (`services/db.py:922-925`), so
a real conversation can finish with status `missed` (the transcript is still written, duration is
still maximised). Conversely, if no further call is made for that tenant, a stale `ringing` row is
never swept at all. The preview memory writer and consent revocation watcher are correctly tracked and
flushed/awaited (`main.py:870-889,966-1021,1125-1129`), so the sweeper is the only unguarded
background-ish writer.

Fix: give the attempt a heartbeat (`updated_at` refreshed by the worker at `ensure_call_log`) and sweep
only rows with a stale heartbeat, ideally with a conditional `UPDATE ... WHERE status='ringing' AND
updated_at < ...` returning the row so the decision is atomic. Let `finalise_call` correct `missed`
when the transcript proves user turns, or record abandonment in a separate column instead of a
terminal status. Add a test that a worker starting after an abandon still settles the row correctly.

### 9. Region/latency mismatch (Missing)

The LiveKit project reports `India South` while the product serves Danish callers
(`READMEFIRST.md:875-877,1421`; `docs/REPAIR_LEDGER.md:122-123`; `docs/BUG_AUDIT_2.md:54`). This is a
latency tax on every turn, not a correctness bug, and it is already documented as open.

Fix: recreate the project in an EU region, update `LIVEKIT_URL`/keys in both `.env` files and
`DEPLOYMENT.md:50`, restart the worker, and verify the region in the LiveKit dashboard.
