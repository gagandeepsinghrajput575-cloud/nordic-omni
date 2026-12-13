# Layout 1 - the current UI, documented

This is the reference for the interface as it stands. Any agent that changes the UI
must keep this document true, or update it deliberately. If a change goes wrong,
this file plus git history is enough to rebuild the current look.

## Shell
- `AppShell` (`web/src/components/shell/AppShell.tsx`): fixed left sidebar (264 px,
  collapsible to icon rail) + sticky top bar (56 px).
- Sidebar: brand block (initials tile, name, eyebrow), workspace/management section
  label, nav links with an animated `layoutId` tile for the active item, then a
  footer with the theme switcher (only when `showThemeControls`) and appearance row.
- Mobile: one compact header with brand, optional toolbar, locale switcher and a
  menu button; navigation moves into a focus-trapped drawer.
- Main column: `max-w-[1440px]`, `px-4 sm:px-6 lg:px-8`, vertical rhythm `space-y-6`.

## Tokens and type
- Colors are CSS variables only (`--bg`, `--panel`, `--surface-raised`, `--text`,
  `--text-secondary`, `--muted`, `--line`, `--accent-primary`, `--accent-soft`,
  `--accent-line`, semantic `--success/--warning/--danger` families). Zero raw hex
  in themed TSX.
- Themes: light ("Architectural Paper") and dark ("Workshop Graphite"), switched by
  `data-theme` on the root with a pre-paint bootstrap.
- Type: Inter Variable via fontsource; sizes are small and dense (11-15 px body,
  19-31 px display). Numbers use tabular figures.

## Page patterns
- Header: eyebrow, display title, one-paragraph description, actions on the right.
- Cards: `Card` + `CardHeader` (title, hint, optional action icon), hairline border,
  `rounded-xl` to `rounded-2xl`, flat surfaces, no drop shadows at rest.
- Tables: `data-table` skin (divided rows, right-aligned numbers).
- Chat: bubble rows (`chat-bubble`, `chat-bubble-ai`, `chat-bubble-customer`,
  `chat-bubble-notice`), a composer with 44 px controls.
- Kanban: 7 stage columns, horizontal scroll, cards with stage select and 48 px call button.
- Drawers/modals: right-side drawer for lead detail, centered dialogs with
  `role="dialog"` and focus traps.

## Motion
- One spring vocabulary in `web/src/lib/motion/springs.ts` (`SPRING`, `SPRING_SOFT`,
  `SPRING_DRAWER`) plus `springFor(reduceMotion, preset)`.
- Route stage uses `initial={false}` so server-rendered content is never invisible,
  then animates with `pageRest`.
- `prefers-reduced-motion` is honored everywhere; no infinite decorative loops.

## Surfaces (routes)
- Agency: `/agency`, `/agency/clients`, `/agency/clients/new`, `/agency/clients/[id]`,
  `/agency/telephony`, `/agency/sound`, `/agency/webhooks`, `/agency/workforce`.
- Client: `/portal`, `/portal/leads`, `/portal/leads/new`, `/portal/leads/[id]`,
  `/portal/chat`, `/portal/settings`, `/c/[slug]`.
- Public: `/showcase/[slug]`, `/embed/[slug]`, `/call/[contactId]`,
  `/chat/[contactId]`, `/media/upload`, `/offer/[token]`, `/review/[token]`,
  `/login`, `/welcome`.

## Rules for any change
1. Extend this system; do not invent a second one.
2. No gradients, glows, glass fog, sparkles, emoji icons, `transition-all`, or
   tiny tracked caps.
3. Tap targets >= 44 px; verify 1440 px and a true 390 px viewport.
4. If a layout must change, record the before/after here in the same edit.
