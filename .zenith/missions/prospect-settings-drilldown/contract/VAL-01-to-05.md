# Validation Contract — `prospect-settings-drilldown`

## VAL-01: Default Settings Overview Remains Clean (Progressive Disclosure)
- **Assertion:** Visiting `/showcase/dansk-byg?view=settings` renders the clean 2x2 overview (`Install app`, `Website button`, `Opening hours & call routing`, `What your receptionist already knows`) with NO expanded 7-day tables, price lists, or AI prompt blocks visible until clicked.

## VAL-02: `Opening hours & call routing` Sub-Page Opens on Click
- **Assertion:** Clicking `Opening hours & call routing` opens the dedicated sub-page (`section=hours`) with `← Back to Settings`, interactive 7-day opening hours (Mon–Sun), call routing & escalation rules, and business handoff / operational broadcast / Auto-Review preview. Clicking `← Back to Settings` returns cleanly to the overview.

## VAL-03: `What your receptionist already knows` Sub-Page Opens on Click
- **Assertion:** Clicking `What your receptionist already knows` opens the dedicated sub-page (`section=knowledge`) with `← Back to Settings` and 3 working sub-tabs (`Knowledge Base`, `Price List`, `AI Profile & Quote Rules`). Switching tabs displays full grounded content matching the real portal's manual settings depth.

## VAL-04: Owner Guide Chapter 6 Explains the Two Drill-Down Pages
- **Assertion:** Chapter 6 (`6 · Settings & app`) in `PortalGuide.tsx` clearly informs the owner that they can click `Opening hours & call routing` or `What your receptionist already knows` to inspect the full schedule, price list, knowledge base, and AI profile, without adding unnecessary extra steps to the 6-chapter arc.

## VAL-05: Anti-Slop Audit & Live Visual Verification
- **Assertion:** Static audit confirms zero raw hex, zero `transition-all`, zero `Sparkles`, zero emojis, 44px minimum touch targets, and `prefers-reduced-motion` support. Live Chrome verification on `http://localhost:3111/showcase/dansk-byg?view=settings` confirms overview, both sub-pages, sub-tab switching, back navigation, and Guide Chapter 6.
