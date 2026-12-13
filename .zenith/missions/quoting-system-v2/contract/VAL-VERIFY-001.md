# VAL-VERIFY-001: Additive migration and tenant isolation

Surface: isolated PostgreSQL + RLS test suite.

Needs: Baseline migration chain through 0027.

Behavior: New migrations apply to seeded existing data with tenant RLS and reassignment safeguards and preserve the adminSql allowlist and transaction-count contracts.

Evidence: Migration transcript, catalog probe, application-role same/cross-tenant actions and original RLS suite. Save raw observations under `evidence/VAL-VERIFY-001/`.

Fail: Hosted/demo data mutated, migration breaks existing rows, or original RLS invariants fail.

Run both a clean migration chain and upgrade from populated legacy state. Verify application and worker roles as well as privileged operator maintenance paths.
