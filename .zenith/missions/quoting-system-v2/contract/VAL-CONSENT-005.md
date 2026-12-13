# VAL-CONSENT-005: Revocation suppresses pending and due work

Surface: opt-out API + sweep job + PostgreSQL.

Needs: CONSENT-003/004; synthetic legacy and concurrent reminders.

Behavior: A recognized opt-out is idempotent and immediately suppresses pending reminders. The sweep cannot return or send legacy rows or rows without an active channel grant, including revoked rows enqueued before withdrawal.

Evidence: HTTP and DB state for STOP, repeated STOP, wrong contact, legacy due and concurrent sweep ordering, using synthetic destinations. Save raw observations under `evidence/VAL-CONSENT-005/`.

Fail: A revoked or unproven reminder can be delivered or classified as sent.

Exercise the scoped scheduler and every DB writer as well as admin and worker paths. Preserve reply/booking cancellation. Verify distinct attempted, confirmed and failed delivery states with a synthetic transport or explicitly keep an unwired sweep as claim-only. A claimed row alone cannot represent delivery. Include consent races and provider failures in raw evidence.

Direct app-role and worker-role inserts without the grant must be rejected by the database or prevented by grants, including inserts already labeled sent. Test under those actual roles.
