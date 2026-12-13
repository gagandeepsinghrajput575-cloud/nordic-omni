# VAL-PRIVACY-004: Recording choice by explicit keypress

Surface: synthetic SIP/LiveKit call + recording state.

Needs: Controllable synthetic call fixture.

Behavior: Caller gets a granular DTMF choice before recording starts. No consent, timeout or refusal leaves recording off while service continues. Voice configuration excludes emotion analysis.

Evidence: Synthetic call event sequence for accept, decline, timeout and disconnect; inspect provider/model config and output. Save raw observations under `evidence/VAL-PRIVACY-004/`.

Fail: Recording starts before consent, consent is inferred, or emotion analysis is enabled.

Test recording and persistent transcription both off when declined. If offering multiple consent-based purposes, capture each separate keypress. Continue with only approved purposes and retention.
