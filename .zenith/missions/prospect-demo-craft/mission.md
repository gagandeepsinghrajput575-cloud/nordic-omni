# Mission: Prospect Demo Craft & Navigation Overhaul

- **Mission ID:** `prospect-demo-craft`
- **Target URL:** `http://localhost:3111/showcase/dansk-byg?view=assistant` (and `?view=leads`, `?view=settings`, and root `/showcase/dansk-byg`)
- **Branch:** `feature/check-2`
- **Owner:** Neon (Senior Dev + Design + Unslop + Animator)

## User Objective
Upgrade the live prospect showcase without breaking what works on `localhost:3111`:
1. Make the desktop left sidebar collapsible so users can hide it to focus on the main content and re-open it cleanly.
2. Restore UI theme/palette choices (`ThemeSwitcher`) and place them inside the **left sidebar** (not cluttering the top header), ensuring palette selection actually applies on the showcase preview.
3. Restore the missing app install / site button download capability as a **4th tab (`Indstillinger` / `Settings`)** in the showcase navigation.
4. Upgrade the live-page Owner Guide (`PortalGuide.tsx`) into a cohesive, grounded story:
   `Today` -> `Set up your receptionist` -> `Call as a customer` -> `See what the customer asked for (Leads & Pipeline)` -> `Work with AI Assistant & quote draft` -> `Settings & app/site install`.
5. Introduce clear, concrete, unslopped UI value across **Today (`I dag`)**, **Leads & Pipeline (`Kunder & Pipeline`)**, **AI Assistant (`AI Assistent`)**, and **Settings (`Indstillinger`)** — including realistic sample dossiers when clicking a lead in the preview.

## Invariants & Non-Goals
- Preserve the single preview server on port `3111` (never spawn 3112/3113 or touch `.next` while running).
- Preserve `PortalGuide` singleton host claiming (`claimGuideHost` / `releaseGuideHost`) and `Ask a question` / `Resume guide` flow.
- Zero AI slop: no raw hex in themed TSX, no `transition-all`, no `Sparkles`, no emojis, no exclamation marks in UI copy, no competing primary CTAs, 44px minimum touch targets, `prefers-reduced-motion` respected.
- Never run `git reset` or discard working-tree changes.
