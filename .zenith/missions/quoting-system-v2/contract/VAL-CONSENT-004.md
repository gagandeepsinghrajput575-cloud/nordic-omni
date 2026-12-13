# VAL-CONSENT-004: Voice quotes schedule only authorized follow-ups

Surface: Python voice persistence + PostgreSQL.

Needs: CONSENT-001; worker DB integration.

Behavior: A voice estimate persists with zero quote reminder rows without current same-tenant SMS consent. Matching consent yields the two existing offsets.

Evidence: Real worker tool and DB times/rows for matching, absent, revoked and mismatched grants. Save raw observations under `evidence/VAL-CONSENT-004/`.

Fail: Python bypasses rules enforced by the web quote path.
