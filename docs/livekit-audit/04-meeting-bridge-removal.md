# 04 — Google Meet / BlackHole Audio-Bridge Removal Audit

Research-only verification of the removal of the Google Meet / BlackHole audio
bridge from `web/src/app/call/[contactId]/CallClientView.tsx`. No source files
were modified; this report is the only file written.

Scope: the current checkout (`.kilo/worktrees/*` are separate Agent Manager
checkouts and are noted separately below). `node_modules`, `.venv`, `.next*`
and `docs/history` were excluded as requested.

## Verdict

| # | Check | Verdict | Evidence |
|---|---|---|---|
| 1 | No bridge leftovers in shipped code | PASS with doc follow-ups | No hits in `web/src` except the generic `setSinkId` helper; stale `document.md` sections remain |
| 2 | `CallClientView.tsx` still implements a working browser call | PASS | Token fetch, room connect, mic publish, mute, hang up, playback, cleanup/abandon all present and typechecking |
| 3 | Simulator surfaces untouched by the removal | PASS | No bridge references; unrelated in-progress edits only; simulator tests pass |
| 4 | SIP / real-call path untouched | PASS | SIP handling in `agent-worker/main.py` and the token route contain no bridge code and were not part of the removal |

Verification run: `test/call_ui_contract.test.ts` 4/4 pass;
`web/test/attempt-lifecycle.test.ts` 5/5 pass; `web/test/simulator.test.ts`
5/5 pass (with `--env-file=.env.local`); `tsc --noEmit` for `web` exits 0.

## 1. Leftover search

Pattern searched (case-insensitive): `blackhole`, `google meet`, `meet.google`,
`vb-cable`, `soundflower`, `setSinkId`, `audio bridge`, `lydbro`.

| Location | Classification |
|---|---|
| `document.md:45` | **Real leftover** — describes `/call/[contactId]` as "browser voice + BlackHole bridge" |
| `document.md:149-156` | **Real leftover** — a full section "Google Meet Participant Demo & BlackHole Dual-Cable Audio Bridge" with setup steps that no longer exist |
| `web/src/lib/livekit/attempt.ts:66-78` | **Orphaned utility** — generic `routeAudioOutput`/`setSinkId` helper. It was not used by `CallClientView`, but after the removal its only consumer is a test; no production call site remains |
| `web/test/attempt-lifecycle.test.ts:110` | Test of the orphaned `routeAudioOutput` helper; not bridge-branded, but keeps dead production code alive |
| `docs/CALL2_DEMO_PLAYBOOK.md:83` | **Unrelated** — Google Meet is only mentioned as a chat channel for pasting a showcase link; no BlackHole/audio routing |
| `.zenith/missions/demo-google-tts-persona/mission.md:7` | **Historical** — a past mission note about running the AI in Google Meet; not the removed bridge |

No hits remain in `web/src/app/call/[contactId]/CallClientView.tsx`, in the
simulator surfaces, in `agent-worker/main.py`, or in the token route. Danish UI
strings ("Lydbro", "lydrouting") are gone from the current checkout.

Separate checkouts: `.kilo/worktrees/chore-redundancy-cleanup-2120f3c0763d344c/`
and `.kilo/worktrees/fix-worker-consent-parity-599ea7714c70a497/` still contain
the pre-removal `CallClientView.tsx` and `document.md`. These are isolated
worktrees, not the audited checkout, so they are not leftovers here; they will
retain the old code until those worktrees are rebased or discarded. The
`web/.next` build cache also contains binary matches from the previous build
(excluded by scope); clearing it would remove them.

## 2. `CallClientView.tsx` after removal

Present and intact (`web/src/app/call/[contactId]/CallClientView.tsx`):

- Token fetch: `:154-168` (`POST /api/livekit/token`, validates `token` + `serverUrl`).
- Room connect and audio start: `:176-231`.
- Mic publish: `:233` (`setMicrophoneEnabled(true)`).
- Mute/unmute: `:298-329` (mutes the published track, falls back to `setMicrophoneEnabled`).
- Hang up: `:293-296`.
- Remote audio playback: `:195-219` (attach hidden elements) and `:258-272` (explicit `play()`).
- Cleanup/abandon: `:81-113` plus `pagehide/pageshow` handling at `:115-132`; unreached attempts go through `abandonCallAttempt` (`web/src/lib/livekit/attempt.ts:7-20`).

Nothing appears broken by the removal:

- No unused imports or state: every remaining import and state value is used; `tsc --noEmit` passes.
- No dead handlers: the Meet-link copy button, device selectors, meter and bridge notices were removed together with their handlers.
- No missing cleanup: the removed mic meter had both its creation and teardown removed; audio elements are still disposed via `disposeAudioElement`.
- Behaviour change to note: calls now always use the browser's default DSP (echo cancellation/noise suppression/auto gain), since the "clean bridge" bypass is gone. That is expected for normal calls.

Residual item: `routeAudioOutput` in `web/src/lib/livekit/attempt.ts:68-80`
is now production-dead (test-only). It predates the removal and is not a
correctness issue.

## 3. Simulator surfaces

- `web/src/app/(client)/portal/simulator/page.tsx` — uses `CallPanel` with `simulator` and `OwnerSimulator`; no bridge references.
- `web/src/components/portal/OwnerSimulator.tsx` — no bridge references.
- `web/src/lib/portal/simulator.ts` — no bridge references.
- `web/src/components/call/CallPanel.tsx` (live call card) — no bridge references; its current diff adds recording-consent and recording-playback handling, unrelated to the bridge.

These files do have uncommitted changes in the working tree, but they are
unrelated in-progress work (estimate preview, consent, recording playback). The
bridge removal did not touch them, and `web/test/simulator.test.ts` passes.

## 4. SIP / real receptionist path

- `agent-worker/main.py` SIP handling is intact: transport trust comes from carrier attributes (`main.py:531-545`), tenant resolution is DID-only (`main.py:1168-1175`), unknown/inactive tenants are refused (`main.py:1180-1188`), and SIP DTMF/consent handling remains (`main.py:1300-1360`). No bridge terms appear anywhere in the file.
- `web/src/app/api/livekit/token/route.ts` still mints customer/owner tokens, tracks ringing attempts, sweeps stale attempts, and dispatches the agent (`:116-183`). The only bridge-adjacent grant is `canPublishData`, which is a general data-channel permission (used for simulator DTMF/consent), not BlackHole routing.

Both files carry unrelated working-tree modifications, but nothing from the
bridge removal.

## Recommended follow-ups

1. Update `document.md:45` and delete or rewrite `document.md:149-156` so the documented product no longer advertises the BlackHole bridge.
2. Decide whether to delete `routeAudioOutput` (and its test at `web/test/attempt-lifecycle.test.ts:107-121`) or keep it as an intentional generic helper; today it has no production caller.
3. Optionally clear `web/.next` after the removal so the build cache no longer contains the old bridge strings.
4. No action needed for the simulator or SIP paths.
