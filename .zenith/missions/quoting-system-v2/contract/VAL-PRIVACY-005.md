# VAL-PRIVACY-005: Retention by data category

Surface: scheduled job + PostgreSQL + media storage.

Needs: Synthetic expired, retained and held records.

Behavior: Job applies approved category clocks and deletes or anonymizes expired database and file objects consistently while preserving active holds and audit policy.

Evidence: Before/after isolated state with replay, unrelated tenant, hold and partial file failure. Save raw observations under `evidence/VAL-PRIVACY-005/`.

Fail: Expired payload persists silently, a hold is lost, or active data is deleted.

Record category clocks and hold rules for raw uploads, recordings, transcripts, inspection outputs and audit evidence. Test restart, partial cleanup and file/database reconciliation in isolation.
