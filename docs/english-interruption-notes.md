# English interruption ignored by the AI receptionist

Notes for a second opinion. Stack: LiveKit Agents 1.8.10 (Python worker),
Next.js app, Deepgram nova-3 STT via LiveKit Inference (language `multi`,
hint `["da","en"]`), Azure da-DK-ChristelNeural TTS (Sweden Central),
LLM pinned to DeepSeek v4.1 Flash via OpenRouter.

## What was observed

A human started speaking (in English) while the receptionist was talking.
The receptionist did not react: no pause, no reply, no acknowledgement.

## What the code currently does (facts, with locations)

- `agent-worker/main.py:1442` - the greeting AND the recording-consent prompt
  are spoken as ONE utterance with `allow_interruptions=False`:
  `await session.say(greeting_for(tenant, contact), allow_interruptions=False)`
  The consent prompt is only appended when the tenant has `record_calls` on
  (`agents/customer_agent.py:542-559`), and it is ~15-16 seconds of audio
  ("We would like to record and automatically transcribe this call ... press 1 ...").
- Interruptions are therefore **intentionally disabled** during the whole
  opening disclosure. This is a GDPR/Datatilsynet-driven design choice: the
  caller must hear the consent options before pressing a DTMF digit.
- After the prompt, `main.py:1443` marks it finished and normal turns become
  interruptible.
- Interruption settings (`main.py:493-505`):
  - `mode: "adaptive"` (ML-based detector, LiveKit's model)
  - `min_words: 1`
  - `min_duration: ~0.30 s` (derived from `bargeInSensitivity: 85`)
  - `resume_false_interruption: False`
- The SDK log during a call shows:
  - `adaptive interruption detector initialized { threshold: null, inference_timeout: 0.7 }`
  - `adaptive interruption session created { effective_threshold: 0.656 }`
  - `aec warmup active, disabling interruptions for 3.00s` at call start
- Turn detector thresholds in the SDK log cover en, de, fr, es, it, pt, nl,
  zh, ja, ko, ar, hi, tr, id - not da. English is supported.

## Ranked hypotheses

1. **Most likely: the interruption happened during the mandatory,
   non-interruptible opening (greeting + consent).** Any speech there is
   ignored by design. If the test was within the first ~15-20 s of the call,
   this fully explains it.
2. **AEC warm-up (first 3 s):** interruptions are disabled while echo
   cancellation settles.
3. **Adaptive detector rejected it:** the ML detector needs ~0.656 confidence
   plus at least one transcribed word. Short or low-confidence English may
   not qualify, especially if the STT had not emitted a word yet.
4. **Echo/duplex issue:** if the agent audio plays through speakers, the mic
   hears the agent itself; the noise canceller may attenuate the human too.

## Questions to resolve

- Was the interruption inside the consent disclosure or after it? (Determines
  whether this is a bug at all.)
- Should the greeting be interruptible while the consent part stays
  mandatory? (Splitting the utterance would let the caller interrupt the
  greeting, but the consent text must still be fully spoken before DTMF.)
- Is the adaptive detector the right trade-off vs `mode: "vad"` with
  `min_words: 1`, for English and Danish?
- Could we log interruption events (started, accepted, rejected + reason) to
  the worker log so this is measurable instead of anecdotal?

## Suggested next steps

1. Reproduce: start a call, wait until the receptionist asks a normal
   question (after consent), then interrupt in English. Capture the worker
   log timestamp range.
2. If it reproduces after consent: inspect whether STT emitted a word, and
   whether the detector accepted the interruption.
3. Consider splitting `session.say` into greeting (interruptible) and consent
   disclosure (non-interruptible).
4. Consider `turn_detection` and interruption threshold tuning, measured
   against real recordings, not guesses.
