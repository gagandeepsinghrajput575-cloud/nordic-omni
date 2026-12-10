# VAL-QUOTE-006: Withdrawal notice and separate early-start election

Surface: browser + API + PostgreSQL.

Needs: QUOTE-004.

Behavior: Applicable distance-service offers show the 14-day withdrawal notice, process and model form. A separate unchecked affirmative early-start request and required acknowledgment are recorded with the accepted version.

Evidence: Browser and DB records for leaving checks clear, requesting early start and applicable completion/withdrawal cases. Save raw observations under `evidence/VAL-QUOTE-006/`.

Fail: Early start is assumed, withdrawal is represented as instantly waived, or required information is missing.

Cover partial performance and proportionate amounts, consent and acknowledgment before full-performance loss of withdrawal, and the timing of customer notice. Exercise actual persisted opt-in and direct API default.

Exercise persisted withdrawal at time boundaries and show that subsequent completion cannot override a timely withdrawal.
