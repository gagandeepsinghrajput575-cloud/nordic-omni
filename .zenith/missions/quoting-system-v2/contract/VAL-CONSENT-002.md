# VAL-CONSENT-002: Immutable consent evidence and retention

Surface: PostgreSQL + retention job.

Needs: CONSENT-001 and isolated migrated database.

Behavior: Each grant records tenant, contact, channel, exact rendered wording and server timestamp. Use and withdrawal are auditable. App roles cannot edit evidence. Keep proof while used and for two years after last use under the retention policy.

Evidence: Transaction logs showing writes, role denial, boundary dates and job results. Save raw observations under `evidence/VAL-CONSENT-002/`.

Fail: Wording is reconstructed from current copy, proof mutates, or it expires before required retention.

Test append-only grants, last-use and revocation evidence via the app and worker roles. Retention must leave currently used grants intact and enforce the post-use clock without dropping a valid suppression.
