# VAL-REVIEW-004: Immediate review opt-out

Surface: opt-out API + PostgreSQL.

Needs: REVIEW-001; synthetic recipients.

Behavior: Opt-out persists purpose-specific suppression and prevents future invites for that scope. It survives retries and does not leak across tenants.

Evidence: HTTP/DB trace of repeated opt-out followed by issuance and delivery attempts. Save raw observations under `evidence/VAL-REVIEW-004/`.

Fail: A suppressed recipient can still get an invite or another tenant inherits suppression.

Test free STOP or equivalent channel-appropriate withdrawal and already-queued invite suppression before delivery. Preserve suppression independently of ordinary invite retention.
