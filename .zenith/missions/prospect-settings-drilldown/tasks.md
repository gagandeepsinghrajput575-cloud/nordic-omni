# Tasks — `prospect-settings-drilldown`

- [x] Read real portal settings (`SettingsPanels.tsx`, `HoursForm.tsx`, `PricingForm.tsx`, `BusinessDetailsForm.tsx`) to ground exact depth
- [x] Initialize Zenith Harness (`mission.md`, `decisions/design-brief.md`, `contract/VAL-01-to-05.md`, `tasks.md`)
- [x] Pass 1: Upgrade `ShowcaseSettingsPreview.tsx` with clickable `Opening hours & call routing` and `What your receptionist already knows` cards + full progressive-disclosure sub-pages (`hours` & `knowledge` with 3 sub-tabs) + URL query sync
- [x] Pass 2: Pass `initialSection` from `web/src/app/showcase/[slug]/page.tsx` and update Chapter 6 of `PortalGuide.tsx`
- [x] Validate: Verified `Card` props in `core.tsx` (`ComponentPropsWithoutRef<'div'>`), ran anti-slop static audit (`ANTI_SLOP_CLEAN`), queued `npx tsc --noEmit` & showcase tests for Codex in `CODEX_GEMINI_LOG.md`
- [x] Closeout: Write `.zenith/missions/prospect-settings-drilldown/closeout.md` and append decisions & Codex check request to `CODEX_GEMINI_LOG.md`
