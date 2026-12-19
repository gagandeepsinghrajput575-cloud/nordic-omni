# VAL-TEARDOWN-001: Seeded demo data is identifiable and disposable

Surface: CLI (script) + DB (read-only inspection)
Needs: operator approval before any destructive delete
Behavior: Every row created by the demo pipeline is identifiable (demo tenant + the
  seeded job/contact/quote ids, review_invitations, knowledge items), and one documented
  teardown command removes exactly those rows and nothing else. The command is inspectable
  and defaults to a dry run.
Evidence: the script + a dry-run listing of what it would delete, cross-checked against
  the DB (counts by demo tenant).
Oracle: the demo tenant id and the seeded ids recorded in the run reports.
Fail: an unattributable row, or a teardown that could match a non-demo tenant.
Scope: demo workspaces only.
