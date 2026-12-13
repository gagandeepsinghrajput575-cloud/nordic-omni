# Zen Mission: Client App vs Agency Console Separation

## Root Causes Verified on Disk
1. `ClientAccessCard.tsx` gave every contractor the generic `/login` URL shared with agency staff (`roleNote` explicitly mentioned "Agency staff open the agency console").
2. `AppShell.tsx` hardcoded the "Nordic Omni" `BrandLockup` logo in the top-left for BOTH `/agency` and `/portal`, making the client app look identical to the agency console.
3. `portal/layout.tsx` hard-redirected agency owners (`if (session.isAgency) redirect('/agency')`) with no preview mode, so the agency owner could never open or demo a client's standalone app without logging out.
4. `portal/chat/page.tsx`, `portal/settings/page.tsx`, and `portal/page.tsx` leaked "agency / bureau" admin copy into the contractor's own workspace.

## Validation Contract (`VAL-SEP-*`)
- `VAL-SEP-001`: Branded standalone client login route `/c/[slug]` with tenant-scoped login verification in `/api/auth/login` and updated `ClientAccessCard` invite URL.
- `VAL-SEP-002`: True white-label `AppShell` separating Client Mode (company monogram + company name, zero "Nordic Omni" header logo, client workflow chrome) from Agency Console Mode.
- `VAL-SEP-003`: Zero agency/bureau admin jargon bleed in `/portal`, `/portal/chat`, and `/portal/settings`.
- `VAL-SEP-004`: Safe 1-click Agency Preview Mode (`/api/agency/preview-portal` + `resolvePortalTenant` helper + unmistakable exit banner) that strictly locks real client users to `session.tenantIds[0]`.
- `VAL-SEP-005`: Hard invariants preserved (`adminSql` strictly 10 files, `trusted-records.ts` strictly 2 `adminSql.begin`, zero raw hex in themed TSX).
- `VAL-SEP-006`: Regression tests in `web/test/bug-audit-regressions.test.ts` + cold verification.
