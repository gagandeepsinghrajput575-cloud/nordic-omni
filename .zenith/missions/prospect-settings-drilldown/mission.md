# Mission: Settings Drill-Down Sub-Pages & Guide Update

- **Mission ID:** `prospect-settings-drilldown`
- **Target URL:** `http://localhost:3111/showcase/dansk-byg?view=settings`
- **Branch:** `feature/check-2`
- **Owner:** Neon (Senior Dev + Design + Unslop + Animator)

## User Objective
Keep the top-level `Settings & your app` view calm and scannable, while placing rich, full-depth sub-pages behind the two bottom cards — revealed **only** when the user specifically clicks them:
1. **`Opening hours & call routing`** -> Full 7-day opening hours preview, call routing & emergency escalation rules, operational broadcast notice, Auto-Review toggle, and owner handoff details (matching the real portal's `HoursForm` + `BusinessDetailsForm`).
2. **`What your receptionist already knows`** -> Full Knowledge Base (learned website facts + core receptionist topics), Approved Price List & Unit Costs (matching `PricingForm`), and Receptionist Profile & Quote Measurement Preferences (matching `SettingsPanels` `knowledge` + `pricing` + `agent`).
3. **Guide integration (`PortalGuide.tsx`):** Update Chapter 6 (`6 · Settings & app`) so the owner knows they can click either card to inspect full hours, routing, pricing, and AI knowledge — without bloating the guide with unnecessary extra steps.

## Invariants & Non-Goals
- Progressive disclosure: none of the deep sub-page tables/forms appear on the main Settings overview until clicked.
- Zero AI slop: zero raw hex in TSX, zero `transition-all`, zero `Sparkles`, zero emojis, zero exclamation marks, 44px minimum touch targets, `prefers-reduced-motion` respected.
- Single server rule on `http://localhost:3111`.
