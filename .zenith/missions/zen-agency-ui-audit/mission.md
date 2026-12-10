# Zen Mode Mission: Agency Control Center, Edgy Studio UI & Exhaustive Bug Audit

- **Mission Slug:** `zen-agency-ui-audit`
- **Repository:** `/Users/gaganrajput11/the final form` (branch: `feature/check-2`)
- **Mode:** Personalized Zen Mode (Mode B inline + parallel subagent research/audit swarm + single verified local integrator)
- **Started:** 2026-11-30

## Accepted Scope
1. **Exhaustive Whole-Codebase Bug Audit & Hardening:**
   - Scan every API route (`web/src/app/api/**/route.ts`), server action, UI component, DB query, migration, and Python worker module (`agent-worker/`).
   - Identify every real security, auth/RLS, crash, null/NaN, broken-link, or UX defect; fix root causes minimally and lock in regression tests.
2. **Agency Owner Ease-of-Use & Hands-Free Personal AI Command Center:**
   - Upgrade the agency owner's personal AI agent so the owner can spin up complete new client workspaces (with default Danish pricing catalog, demo contact, and instant Call/Chat/Portal/Showcase links), toggle features, switch reception mode / transfer target, set broadcasts, add knowledge, and pull live cross-tenant KPIs & escalations from a single natural-language command — without clicking through multiple forms.
   - Make the Agency Console (`/agency`) tightly connected with one-click deep links, live status, and an always-accessible Agency AI Command Deck.
3. **Edgy, High-Impact Studio UI & Color Palettes:**
   - Add bold, unconventional WCAG-AA studio palettes (e.g., Acid Volt / Obsidian, Cyber Vermilion / Carbon) alongside Brass, Cobalt, Emerald, and Mono in `globals.css` + `ThemeSwitcher.tsx`, plus high-impact visual polish on the Agency Command Center and Client Portal while keeping zero raw hex in TSX components and `design-system.test.ts` green.
4. **Hard Invariants (Must Never Break):**
   - `web/test/rls-contract.test.ts`: `adminSql` strictly in the 10 allowlisted files; `trusted-records.ts` strictly 2 `adminSql.begin` calls.
   - `web/test/design-system.test.ts`: zero raw hex in React components, WCAG AA contrast across all elevations, `prefers-reduced-motion` honored, mobile tap targets >= 44px.
   - Exact TS + Python parity in `unit-economics-engine.ts` and `unit_economics.py`.
   - Zero fabricated test results: report exact observed checks and clearly list any local-only commands (`tsc`, `npm test`, `pytest`).
