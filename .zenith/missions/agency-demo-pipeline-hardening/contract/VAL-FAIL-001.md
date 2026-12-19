# VAL-FAIL-001: Every listed failure mode is readable and leaves no half-created demo

Surface: VM + board (errors), DB (no leftovers)
Needs: none (read-only on the VM)
Behavior: For each of: VM unreachable/TLS, expired agency login, compile timeout,
  fallback compiler, knowledge rules failing, fewer than 3 photos, missing offer/review
  tokens, expired tokens, duplicate workspace name/slug, seed re-run, partial capture,
  disk full, two concurrent jobs, missing YouTube credentials - the system produces a
  readable error AND leaves no half-created workspace/demo.
Evidence: per item, the exact command, the observed error text, the pass/fail and the DB
  state before/after.
Oracle: deterministic checks (unit/integration) or a controlled read-only VM request.
Fail: a silent failure, an unreadable stack trace, or a leftover partial workspace.
Scope: demonstrate without mutating real data; simulated faults are labeled simulated.
