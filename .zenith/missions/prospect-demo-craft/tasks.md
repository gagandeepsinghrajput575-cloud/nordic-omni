# Tasks — `prospect-demo-craft`

- [x] Inspect live `localhost:3111` showcase, git history, `AppShell`, `ThemeSwitcher`, `PortalGuide`, `PortalOverview`, `CallerDirectory`, `ProspectJourneyAssistant`, `PwaInstallPrompt`, and `portal/settings`
- [x] Initialize Zenith Harness (`mission.md`, `decisions/design-brief.md`, `contract/VAL-01-to-06.md`, `tasks.md`)
- [x] Pass 1: Update `ThemeSwitcher.tsx` (sidebar layout) and `AppShell.tsx` (collapsible desktop sidebar + left-sidebar ThemeSwitcher + preserve `data-palette` when `showThemeControls` is true)
- [x] Pass 2: Create `ShowcaseSettingsPreview.tsx` and update `web/src/app/showcase/[slug]/page.tsx` (4th Settings tab, enable sidebar theme controls, richer sample lead dossiers, grounded view descriptions)
- [x] Pass 3: Add quiet, grounded value framing in `PortalOverview.tsx` and `ProspectJourneyAssistant.tsx`
- [x] Pass 4: Upgrade `PortalGuide.tsx` live-page owner tour into the 6-chapter story (`Today` -> `Setup` -> `Test call` -> `Leads & Pipeline` -> `Quote draft` -> `Settings`)
- [x] Validate: Anti-slop grep checks (`ANTI_SLOP_CLEAN`) + live Chrome visual walkthrough on `http://localhost:3111` across all 4 tabs, sidebar collapse/expand, Cobalt/Monochrome + Dark/Light themes, 6-chapter Owner Guide, and sample lead dossier drawer
- [x] Closeout: Write `.zenith/missions/prospect-demo-craft/closeout.md` and append full decisions, verification evidence, and Codex `tsc`/test check request to `CODEX_GEMINI_LOG.md`
