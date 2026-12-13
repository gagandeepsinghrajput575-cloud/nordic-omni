# Zen Mode Mission Tasks — `zen-agency-ui-audit`

## Acceptance Criteria (`VAL-*`)
- **VAL-01 (Zero-Bug Whole-Codebase Audit):** All real bugs discovered across Next.js 15 async APIs, auth/tenant-isolation/open-redirects, Postgres RLS, unguarded JSON.parse/req.json/NaN, Light/Dark broken hardcoded colors, hydration/LiveKit/broken links, and Python async/LiveKit/DB safety are fixed with exact count documented.
- **VAL-02 (Agency Owner Personal AI Command Center):** `POST /api/agency/command` (strictly `apiRequireAgency` + `withUser`, zero `adminSql`) + `AgencyCommandCenter.tsx` (`Cmd+K`, always-on command bar on `/agency`, Web Speech voice mic button, quick-action chips, polymorphic result cards) supports `/new` (spin up client + Danish trades catalog + demo lead + instant links), `/mode` (reception mode + transfer phone + features), `/notice` & `/kb` (with confirmation gate for all-client broadcast), `/stats` (live cross-tenant KPIs & escalations), and `/go` / `/demo`.
- **VAL-03 (Edgy WCAG-AA Studio Palettes & UI Polish):** Add `volt` (Acid Volt / Obsidian) and `vermilion` (Signal Vermilion / Carbon) to `globals.css`, `theme-script.ts`, `ThemeContext.tsx`, `ThemeSwitcher.tsx`, and `design-system.test.ts` (`CHROMATIC_ALLOWLIST`), plus live telemetry badge, specular hover polish, and tight cross-page Agency Console links.
- **VAL-04 (Sacred Invariants Preserved):** `ADMIN_FILES == 10`, `TRUSTED_BEGIN == 2`, `SWITCHER_RAW_HEX == 0`, `CSS_OFFENDERS == []`, all `agent-worker` `.py` files pass `py_compile`, `test_unit_economics.py` passes 11/11, and regression tests cover every new fix & feature.

## Checklist
- [x] Spawn 3 specialist subagents (UI/Color, Agency AI Architect, Security/Bug Auditor) and ingest outputs
- [/] Run 6-category whole-codebase static audit scan across `web/`, `agent-worker/`, `db/migrations/`
- [ ] Triage and fix all confirmed bugs (TS + React + Python + SQL)
- [ ] Build Agency Owner Personal AI Command Center (`command-engine.ts`, `api/agency/command/route.ts`, `AgencyCommandCenter.tsx`, wire into `/agency` & layout)
- [ ] Add Acid Volt (`volt`) and Signal Vermilion (`vermilion`) WCAG-AA themes + Agency UI micro-details
- [ ] Add regression tests (`web/test/bug-audit-regressions.test.ts`) & run cold verification pass
- [ ] Write `closeout.md` and report exact bug count & improvements
