# Closeout: Client App vs Agency Console Separation

## Verified Commit & Test Gate (Previous Push `06cb693`)
- `npx tsc --noEmit`: passed (`exit 0`)
- `agent-worker/.venv/bin/pytest -q`: 102 passed, 5 skipped, 61 subtests passed
- `web/` `npm test`: 414 passed, 0 failed, 0 skipped

## Follow-Up Fix Applied (Portal Server Actions Parity)
- `web/src/lib/actions/scope.ts`: delegated `clientScope()` to `resolvePortalTenant(session)` so every client portal form (Create Caller, Edit Caller, Kanban Move, Save Hours, Save Pricing, Save Business Details) works in Agency Preview Mode while real clients stay strictly locked to `session.tenantIds[0]`.
- `web/src/app/(client)/portal/escalation-actions.ts` & `web/src/app/(client)/portal/ai-actions.ts`: wired `resolvePortalTenant(session)`.
- `web/test/bug-audit-regressions.test.ts`: added regression checks for `scope.ts`, `escalation-actions.ts`, and `ai-actions.ts`.
