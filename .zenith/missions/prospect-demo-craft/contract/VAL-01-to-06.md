# Validation Contract — `prospect-demo-craft`

## VAL-01: Collapsible Desktop Left Sidebar
- **Assertion:** On desktop (`>= 1024px`), the left sidebar includes a clear collapse control (`min-h-[44px] min-w-[44px]`). Clicking it collapses the sidebar smoothly (`w-0`, hidden from layout) so main content expands, and displays a reopen button in the desktop top bar. Clicking reopen restores the sidebar. State persists across page navigation via `localStorage`. On mobile (`375px`), the slide-over drawer still opens/closes cleanly with zero horizontal overflow.

## VAL-02: Theme & Palette Controls in Left Sidebar
- **Assertion:** `ThemeSwitcher` is rendered inside the left sidebar footer (desktop and mobile drawer) and NOT in the desktop top bar. Selecting any of the 6 palettes (`brass`, `cobalt`, `emerald`, `volt`, `vermilion`, `mono`) updates `document.documentElement[data-palette]` live on `/showcase/dansk-byg?view=assistant` (not stripped by `AppShell`), and toggling Obsidian/Studio switches dark/light mode cleanly without overflowing the 264px sidebar.

## VAL-03: 4th Tab — Settings & Restored App/Site Download
- **Assertion:** Showcase navigation includes 4 tabs in order: `Today` (`I dag`), `Leads & Pipeline` (`Kunder & Pipeline`), `AI Assistant` (`AI Assistent`), and `Settings` (`Indstillinger`). Visiting `?view=settings` renders `ShowcaseSettingsPreview` with: (a) App install / download controls (PWA install + mobile/desktop install steps), (b) Website button / direct link copy tool, and (c) grounded business hours, website facts, and manual-vs-chat rule summary.

## VAL-04: Story-Driven Live-Page Owner Guide
- **Assertion:** Clicking "How to use the app" or choosing the Owner path in `Guide` launches the live-page story docked in `#portal-guide-dock` with 6 cohesive chapters spanning `Today`, `Setup`, `Test call`, `Leads & Pipeline`, `Quote draft`, and `Settings`. Each step navigates to the matching showcase view, reveals the right panel (`prospect-call` vs `prospect-chat`), spotlights the live element, supports `Ask a question` -> `Resume guide`, and leaves zero lingering modals/backdrops when closed.

## VAL-05: Concrete UI Value Introductions Across Views
- **Assertion:** `Today`, `Leads & Pipeline`, `AI Assistant`, and `Settings` each clearly and calmly introduce their concrete value in the UI without buzzwords or clutter. Clicking any of the 3 sample leads on `Leads & Pipeline` opens the right-side dossier drawer populated with realistic `shared_memory_summary` notes, value, and stage controls.

## VAL-06: Type Safety, Tests, Anti-Slop Audit & Live Visual Verification
- **Assertion:** `npx tsc --noEmit` exits 0; showcase unit tests pass; static audit confirms zero raw hex in modified TSX, zero `transition-all`, zero `Sparkles`, zero emojis, zero exclamation marks in UI copy, and `prefers-reduced-motion` support; live visual verification on `http://localhost:3111/showcase/dansk-byg?view=assistant` confirms all 4 tabs, sidebar collapse/expand, theme/palette switch, guide story, and 375px mobile layout.
