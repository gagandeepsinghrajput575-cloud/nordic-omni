# Mission: Full UI Redesign via Unslop (9-Pass Workflow)

## Objective
Install `heydamir/unslop` and execute a complete, disciplined 9-pass UI redesign of the Nordic-Omni / white-labeled Danish contractor app (Client Portal, Leads Pipeline, Portal AI Chat, Agency Console, and Public Showcase) while keeping all product features, RLS/security invariants, and test contracts intact.

## Active Workflow
- **Methodology:** `unslop` (by Damir Sokolovsky, `@heydamir`, CC-BY-4.0) + `senior-dev` Zen Mode.
- **Stage:** Phase 1 (Audit & 5-Line Direction) — awaiting user confirmation before executing Passes 1–9.

## Scope Surfaces
1. **Shared Chrome & Tokens:** `web/src/app/globals.css`, `web/src/components/shell/AppShell.tsx`, `web/src/components/ui/*`
2. **Client Portal (Danish Contractor App):** `/portal`, `/portal/leads`, `/portal/leads/[id]`, `/portal/chat`, `/portal/settings`
3. **Agency Console:** `/agency`, `/agency/clients`, `/agency/clients/[id]`
4. **Public Showcase:** `/showcase/[slug]` (`ShowcaseExperience.tsx`)

## Non-Negotiable Repo Invariants
- `adminSql` remains strictly in the 10 allowlisted files; `trusted-records.ts` keeps 2 `adminSql.begin`.
- `npx tsc --noEmit` exit 0, `npm test` 100% passing (including `design-system.test.ts`, `bug-audit-regressions.test.ts`, `showcase-elevenlabs.test.ts`), and Python `pytest` 100% passing.
- `prefers-reduced-motion` honored on all animated surfaces.
- Mobile 390px viewport: zero horizontal overflow, 48px touch targets on primary field-contractor actions.
