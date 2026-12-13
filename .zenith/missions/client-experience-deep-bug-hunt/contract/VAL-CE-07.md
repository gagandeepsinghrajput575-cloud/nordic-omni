# VAL-CE-07: Voice worker never guesses, and unconsented calls keep no verbatim memory

Surface: job (Python LiveKit worker `agent-worker/`)
Needs: none
Behavior: The worker refuses a call without tenant metadata or a configured DID and never falls back to the first tenant; a caller who declines recording leaves no audio and no verbatim transcript, only a PII-scrubbed structured enquiry note; the note merges corrected scope/refusals into the active project; a visit request from voice and chat upserts instead of raising 23505.
Evidence: executed worker tests in the worker venv with exact test names and counts; code citations for the refusal and the consent split.
Oracle: `agent-worker/tests/test_release_voice_scenarios.py`, `test_call_memory_and_telephony.py`, `test_sip_ingress_and_provisioning.py`.
Fail: first-tenant fallback; verbatim/audio kept without consent; PII unscrubbed; duplicate visit crash.
Scope: worker logic; real SIP audio is out of scope.
