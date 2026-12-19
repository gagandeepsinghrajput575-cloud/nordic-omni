# VAL-REP-001: Three consecutive end-to-end runs pass with zero manual steps

Surface: VM (agency login + demo workspace + capture script + receptionist widget)
Needs: operator deploy decision (the #quote-draft deep-link fix exists locally only)
Behavior: Three runs in a row, each: create/open the demo workspace, seed twice
  (idempotent, row counts unchanged), open the demo link and assert no agency chrome,
  capture all 11 screens including offer and review tokens, quiz the receptionist.
  Every run passes with no hand edits or workaround copies of the scripts.
Evidence: JSON + Markdown report with per-stage seconds, pass/fail and artifact paths for
  all three runs.
Oracle: the capture script in the repo (not a /tmp copy) and the seeded ids in the DB.
Fail: any run needing a manual workaround; any flake "fixed" by retrying; 2/3.
Scope: the demo workspace only; never a client workspace.
