# LiveKit Voice Audit 02 — Audio, Turn-Taking & Interruption

Scope: `agent-worker/main.py` (`build_session`, consent flow, greeting), `agents/azure_tts.py`,
`services/recordings.py`, STT/TTS construction, and the installed `livekit-agents==1.8.10`
SDK behavior. Research only; no source files were changed.

## Summary

The most serious previously recorded barge-in bug (agent resuming after a "false interruption")
is fixed: `resume_false_interruption` is `False` (`main.py:483`) and STT is now multilingual
(`main.py:434-447`). The consent/recording path is the strongest area: prompt-gated DTMF,
fail-closed timeout, disconnect handling, post-consent recorder attach, and revocation are all
implemented and tested. Three gaps remain high risk: (a) the semantic turn detector has no
Danish threshold, so Danish turns are judged with the English fallback; (b) Google TTS keeps the
10 s SDK deadline, so a slow Gemini/Pro utterance can be truncated mid-sentence with no retry
once partial audio was emitted; (c) `BVC()` noise cancellation is applied to SIP calls where
`BVCTelephony()` is the intended model. Barge-in also has a UX trade-off: `min_words=1` with no
resume means one backchannel word permanently truncates the agent.

## Findings

| Bug class | Status | Evidence (file:line) | Risk |
|---|---|---|---|
| 1. Barge-in stops speech; no resume after false interruption; VAD vs adaptive; min_words | Partial | `main.py:456-484`; `agent_activity.py:2379-2385`, `5007-5013`, `5267-5335`; `turn.py:194-196` | Medium: one transcribed word interrupts permanently; barge-in depends on STT latency |
| 2. AEC warm-up window disables interruptions | Partial | `agent_session.py:118`, `602-603`, `2150-2161`; `agent_activity.py:1695-1697`; `main.py:463-486` (not set) | Low-Medium: 3 s default, masked in customer flow by long consent prompt, not in owner/preview |
| 3. Turn detector without a Danish threshold | Missing | `agent_session.py:585` (default `inference.TurnDetector()`); `languages.py:12-27`, `92-94`; `CODEX_GEMINI_LOG.md:2207` | High: Danish falls back to the English threshold → premature cutoff or hesitation up to `max_delay` |
| 4. Endpointing too long/short; `max_delay` hides pauses | Partial | `main.py:460`, `470`; `turn.py:137-145` | Medium: `max_delay=1.5` commits a turn after a 1.5 s thinking pause |
| 5. Legacy transcription / track-subscription races; audio element leaks | Partial | `main.py:1357-1358`; `main.py:202-218`; `web/src/components/call/CallPanel.tsx:125-145`, `204-225` | Low-Medium: fixed `sleep(0.6)` is a heuristic; browser element cleanup is correct |
| 6. TTS stream deadline timeouts; partial audio then silence; retry suppression | Missing | `main.py:243-275`, `1410-1411`; `agent_session.py:193`; `types.py:142`; `google/tts.py:462-472`; `tts.py:638-655`; `CODEX_GEMINI_LOG.md:2226` | High: consent sentence can be truncated, yet consent is still processed |
| 7. STT language mismatch; code-switching; interim vs final | Partial | `main.py:422-449`, `489-492` | Medium: default nova-3 path fixed; other STT models still forced to one language; TTS language switch is final-only |
| 8. Consent DTMF races; disconnect; recording without consent; timeout | Fixed | `main.py:1277-1304`, `1408-1448`, `726-730`; `recordings.py:118-146`, `182-189`, `230-273`; `tests/test_check2_voice_policy.py:208` | Low: residual edge cases only |
| 9. Preemptive generation producing a stale reply after interruption | Partial | `main.py:471`; `agent_activity.py:1906-1909`, `1944`, `2928-2961`, `3721-3731` | Medium: SDK cancels it, but `preemptive_tts` widens the window and nothing verifies it |
| 10. Noise cancellation / microphone issues in browser vs SIP | Partial | `main.py:202-218`, `1193`, `1348`; `noise_cancellation/__init__.py:4`; `CallClientView.tsx:240-244`, `492-497` | Medium: broadband BVC applied to narrowband SIP audio |

## Details and recommended fixes

### 1. Barge-in and false-interruption resume (Partial)

What works: `resume_false_interruption: False` (`main.py:483`) means `_pause_enabled()` is false,
so speech is hard-interrupted instead of paused and resumed. `min_words: 1` gates interruption on
an actual transcript (`agent_activity.py:2379-2385`). The multilingual nova-3 STT removed the
"other language produced no transcript → false interruption" root cause documented at
`CODEX_GEMINI_LOG.md:2171-2175`.

Residual risk:
- A single backchannel word ("ja", "okay", "mm") interrupts and, because resume is disabled, the
  rest of the sentence is never spoken. Backchannel suppression in the SDK only applies to
  realtime models (`agent_activity.py:2749-2761`), not this STT→LLM→TTS pipeline.
- With `min_words=1`, barge-in latency is bounded by STT latency; if STT emits nothing, VAD
  speech alone cannot interrupt.
- Adaptive mode is requested, but the VAD path is still the trigger; the adaptive detector only
  refines backchannel judgement and degrades to VAD on error (`agent_activity.py:5201-5223`).

Recommended fix: raise `min_words` to 2 for the first interruption or add an app-level
backchannel filter (ignore a single-word interim like ja/okay/mm before committing the
interruption). Keep `resume_false_interruption: False`.

### 2. AEC warm-up (Partial)

`AgentSession` defaults `aec_warmup_duration` to 3.0 s (`agent_session.py:118`, `602-603`), and
audio-activity interruption is suppressed while the warm-up timer is active
(`agent_activity.py:1695-1697`). `main.py:463-486` does not pass `aec_warmup_duration`, so the
default applies to every session; the SDK only skips it for outbound SIP and simulations
(`agent_session.py:2150-2161`). For inbound SIP calls there is usually no acoustic echo path, and
the 3 s window overlaps the first short reply in the owner-copilot and preview flows.

Recommended fix: pass `aec_warmup_duration=0.5` (or `None` for SIP) to `AgentSession`, and keep
the 3 s default only for browser WebRTC where AEC actually needs to converge.

### 3. Turn detector without a Danish threshold (Missing)

No `turn_detection` is passed, so the session builds the default `inference.TurnDetector()`
(`agent_session.py:585`). The local threshold table has no `da` entry (`languages.py:12-27`), and
`lookup()` falls back to the default, which is the English value (`languages.py:92-94`, `56-57`).
The project log already flags this (`CODEX_GEMINI_LOG.md:2207`). Effect: a finished Danish sentence
may score below the English threshold (agent waits until `max_delay`) or an unfinished one may
score above it (agent talks over the caller).

Recommended fix: pass an explicit threshold for Danish, e.g.
`turn_detection=inference.TurnDetector(unlikely_threshold={"da": <calibrated value>})`, calibrated
from real Danish calls; or set `turn_detection="vad"` for Danish until calibration exists. Do not
leave it on the implicit English fallback.

### 4. Endpointing (Partial)

`endpoint_min_delay` is 0.36–0.43 s and `max_delay` is 1.5 s (`main.py:460`, `470`), against
streaming defaults of 0.3/2.5 (`turn.py:144-145`). The minimum is reasonable; the 1.5 s maximum
forces a commit after a 1.5 s pause, which is common for callers thinking, reading a postcode, or
on poor PSTN audio. That truncates the user's turn and produces a half-answer.

Recommended fix: raise `max_delay` to 2.5–3.0 s, or use `mode: "dynamic"` so the cap only applies
when VAD has actually been silent, while the turn detector can still hold the turn.

### 5. Track-subscription race / audio elements (Partial)

The worker waits a fixed `await asyncio.sleep(0.6)` after `session.start` before greeting
(`main.py:1357-1358`). This is a timing heuristic, not a subscription guarantee: a browser caller
whose mic track is published late can lose their first words, and a slow SIP/WebRTC setup can
still greet into a half-subscribed room. Participant identity is correctly pinned
(`main.py:202-218`).

The browser side is fixed: audio elements are detached and disposed on `TrackUnsubscribed`,
`Disconnected`, and unmount (`CallPanel.tsx:125-145`, `204-225`), and pending attempts are
guarded by `isCurrent()`.

Recommended fix: replace the sleep with an awaited condition (the caller audio track being
subscribed, e.g. via the room participant's track publication event or RoomIO's input-ready
signal), with the sleep kept only as a bounded fallback.

### 6. TTS stream deadline timeouts (Missing)

The Google TTS plugin uses `self._conn_options.timeout` as the total gRPC deadline for the whole
stream (`google/tts.py:462`), and `AgentSession` defaults TTS to `APIConnectOptions(timeout=10.0)`
(`agent_session.py:193`, `types.py:142`). `build_session` passes no TTS connection options
(`main.py:243-275`, `463-486`). On a long utterance (the consent sentence, `main.py:1410`) a slow
Gemini/Pro TTS hits `DeadlineExceeded` → `APITimeoutError` (`google/tts.py:471-472`). For streaming
TTS the SDK retries only when `pushed_duration == 0`; after partial audio it logs "skip retrying"
and raises (`tts.py:638-655`). Awaiting a `SpeechHandle` never raises
(`speech_handle.py:183-186`), so `mark_prompt_finished()` (`main.py:1411`) runs anyway and a
caller who heard only part of the disclosure can still consent.

Recommended fix: pass `conn_options=SessionConnectOptions(tts_conn_options=APIConnectOptions(timeout=30, max_retry=1))`
to `AgentSession`; split the disclosure/consent prompt into short `say()` clauses; and inspect
`handle.exception()` after the consent `say()` before calling `mark_prompt_finished()` or accepting
DTMF.

### 7. STT language mismatch (Partial)

Default path is good: nova-3 is opened with `language="multi"` and a `language_hint` of the primary
language plus the other of da/en (`main.py:434-447`), and Azure uses `["da-DK","en-US"]`
(`main.py:422-433`). But any other configured `STT_MODEL` falls through to
`inference.STT(model=..., language=language)` (`main.py:449`), which forces one language again and
reintroduces the silent-transcript/false-interruption behavior. Code-switching beyond da/en is not
hinted. Azure TTS language switching only reacts to final transcripts (`main.py:489-492`), so an
English utterance spoken with a Danish voice continues in Danish until the final transcript.

Recommended fix: keep the multi-language path for every supported STT provider (or fail loudly
when the configured model cannot do multi-language), and switch the Azure voice on interim
transcripts as well as final ones.

### 8. Consent DTMF races (Fixed, residual edges)

Prompt gating and replay (`recordings.py:118-146`), fail-closed timeout (`recordings.py:230-254`),
disconnect (`recordings.py:182-189`), post-consent recorder attach with IO restore
(`main.py:578-646`), revocation watcher (`main.py:1438-1444`), and re-reading consent at
finalisation (`main.py:726-730`) are all implemented, and the controller has direct tests
(`tests/test_check2_voice_policy.py:208`). Two edges remain: a buffered `1` can be replayed after
the caller already disconnected (starting a recorder on a dead call), and the 4 s default window
may be short for older callers. Recommended: discard `_pending_prompt_digits` in
`handle_disconnect()`.

### 9. Preemptive generation (Partial)

`preemptive_tts: True` is enabled (`main.py:471`). In this SDK version the preemptive handle is
cancelled on interrupt (`agent_activity.py:1906-1909`, `1944`), invalidated when the transcript
changes (`2928-2961`), and the pipeline checks `speech_handle.interrupted` before scheduling audio
(`3721-3731`). The residual risk is TTS audio already synthesized or buffered before the cancel,
which is exactly the window `preemptive_tts` widens. No worker test covers barge-in during a
preemptive turn.

Recommended fix: keep the setting but add a regression test that interrupts during preemptive
TTS and asserts no stale audio is played; disable `preemptive_tts` (keep LLM preemption) if the
test is flaky.

### 10. Noise cancellation / microphone (Partial)

`get_room_input_options` always constructs `noise_cancellation.BVC()` (`main.py:202-218`) and is
used for both browser and SIP sessions (`main.py:1193`, `1348`). The installed plugin also exports
`BVCTelephony` (`noise_cancellation/__init__.py:4`), which is the model intended for narrowband
telephone audio. Using broadband BVC on SIP can distort or suppress speech. The graceful retry
without noise cancellation (`main.py:1350-1356`, `1197-1202`) is good. Browser microphone
constraints (echo cancellation, noise suppression, AGC, and the clean-bridge bypass) are handled
in `CallClientView.tsx:240-244`, `492-497`.

Recommended fix: pass the transport into `get_room_input_options` and select
`BVCTelephony()` for SIP participants, `BVC()` for WebRTC.

## Documentation check

`CODEX_GEMINI_LOG.md` records the barge-in/multilingual STT fix (`2171-2175`), the
`resume_false_interruption` fix (`2209-2213`), the adaptive/min-words change (`2220-2222`), and the
open TTS deadline and Danish-threshold observations (`2207`, `2226-2227`). `document.md` describes
the intended consent and recording behavior. No doc claims a fix for the TTS deadline, the
turn-detector threshold, or SIP noise cancellation.
