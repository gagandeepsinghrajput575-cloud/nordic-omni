# Design Brief — Prospect Demo Craft

## 5-Line Direction (Unslop Lock)
1. **Who:** Danish tradesperson / small-business owner (e.g., Dansk Byg) evaluating whether an AI receptionist and business assistant saves them missed calls and evening admin.
2. **Tone:** Quiet Nordic craft — Workshop Graphite (dark) / Architectural Paper (light), calm precision, grounded facts, zero hype or SaaS fluff.
3. **Contrast:** Neutral surface hierarchy (`--bg` -> `--panel` -> `--surface-raised`) with a single restrained accent (`--accent-primary`) and semantic status tones (`--success`, `--danger`, `--warning`).
4. **Layout:** Collapsible 264px left sidebar with workspace nav + bottom-anchored UI theme/palette controls; quiet 56px top bar (breadcrumb + sidebar reopen toggle when collapsed + Guide/Video/Locale); focused single-column or 2-column main canvas.
5. **Restraint:** One primary CTA per view; 4px spacing grid; `SPRING` / `SPRING_SOFT` motion only; zero `transition-all`, zero raw hex, zero `Sparkles`, zero emojis, zero exclamation marks.

## Component Design Decisions
1. **Collapsible Desktop Sidebar (`AppShell.tsx`)**
   - Collapse button (`PanelLeftClose`, 44x44 touch target) positioned cleanly in the desktop sidebar header row.
   - Expand button (`PanelLeftOpen`, 44x44 touch target) appears in the desktop top bar breadcrumb area when collapsed.
   - Smooth width collapse (`w-[var(--sidebar-width)]` -> `w-0 overflow-hidden border-r-0`) with `localStorage` persistence (`nordic_sidebar_collapsed`) and `prefers-reduced-motion` support.
   - Mobile (`< lg`) drawer behavior remains unchanged.
2. **Left-Sidebar Theme & Palette Controls (`ThemeSwitcher.tsx` + `AppShell.tsx`)**
   - Add `layout?: 'inline' | 'sidebar'` prop to `ThemeSwitcher`.
   - In `'sidebar'` mode: clean 2-row block anchored in sidebar footer (`Appearance` / `Udseende` quiet label, 6-swatch palette row, and full-width Obsidian/Studio toggle button) with zero horizontal overflow inside 264px.
   - Remove `<ThemeSwitcher />` from desktop top bar when `showThemeControls` is rendered in the left sidebar.
   - Enable `showThemeControls={true}` on `showcase/[slug]/page.tsx` so palettes and light/dark switching work live on the prospect demo.
3. **4th Tab — Settings (`showcase/[slug]/page.tsx` + `ShowcaseSettingsPreview.tsx`)**
   - Add `{ href: settingsHref, label: t('Indstillinger', 'Settings'), icon: 'settings' }` to showcase nav.
   - Top section: **App Install & Website Button** — live `PwaInstallPrompt` (when browser supports native install) + clear always-visible **Install on phone / desktop** instructions + **Website call/chat button** with copyable direct link and lightweight HTML button snippet.
   - Second section: **Receptionist & Business Rules Preview** — opening hours, learned website facts, pricing/quote rules, and a direct button to adjust any rule in AI Assistant chat.
4. **Story-Driven Guide & View Value Framing (`PortalGuide.tsx`, `PortalOverview.tsx`, `CallerDirectory.tsx`, `ProspectJourneyAssistant.tsx`)**
   - 6-chapter live-page story in `PortalGuide`:
     1. `Today` (`I dag`) — Morning pulse & urgent follow-ups
     2. `Set up your receptionist` (`AI Assistent` chat) — Teach jobs, area, and rules in plain language
     3. `Call as a customer` (`AI Assistent` voice test) — Hear it live & test interruptions
     4. `See what the customer asked for` (`Kunder & Pipeline`) — Structured lead cards, call dossiers, 1-tap callback
     5. `Review a quote draft` (`AI Assistent` chat) — Measurements -> VAT-inclusive draft you approve
     6. `App, website button & settings` (`Indstillinger`) — Install on phone, add to website, or edit rules manually
   - Grounded value subtitles on Today, Leads & Pipeline, AI Assistant, and Settings + rich `shared_memory_summary` and sample phone numbers on the 3 preview contacts so opening a lead drawer shows real, concrete value.
