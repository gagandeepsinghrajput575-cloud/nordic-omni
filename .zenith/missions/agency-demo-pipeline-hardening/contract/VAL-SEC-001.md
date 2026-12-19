# VAL-SEC-001: The demo capability is bounded, tenant-scoped and read-only

Surface: browser + API (VM)
Needs: none
Behavior: (1) the signed demo capability has a finite TTL (4 hours) and an expired or
  tampered token is refused; (2) /api/demo/<slug> refuses a workspace that is not
  workspace_type='demo'; (3) a demo viewer cannot read another tenant's rows; (4) demo
  mode cannot mutate (chat API 403, no form write persists).
Evidence: request/response pairs for each case + the DB state before/after, + the code
  lines that set the TTL and the workspace-type check.
Oracle: the demo access code in lib/auth (demo-access / portal-context) and the DB.
Fail: any case succeeding when it must be refused.
Scope: the demo capability only.
