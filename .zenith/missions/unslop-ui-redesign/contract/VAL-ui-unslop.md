# Validation Contract: Unslop 9-Pass UI Redesign

- **VAL-UI-01 (Spacing):** All margins, paddings, and gaps in redesigned surfaces sit on the 4px scale; sidebar rows share uniform height (36px) and icon column width; sibling cards share uniform padding.
- **VAL-UI-02 (Color & Surfaces):** Quiet neutral chrome with zero gratuitous glows, zero hue gradients, zero pulsing non-live elements, and WCAG AA (>= 4.5:1 text, >= 3:1 control borders) across dark and light themes.
- **VAL-UI-03 (Icons):** Zero emojis in TSX UI chrome (remove remaining emoji in `EmployeePodCard.tsx`); remove decorative `Sparkles` icons across 13 files where they act as generic "AI" badges; unify Lucide icon size and stroke (`1.5`).
- **VAL-UI-04 (Copy & Typography):** Sentence case everywhere (no `uppercase tracking-[0.1em+]` slop labels); zero trailing periods on short labels/buttons; tabular-nums on all DKK/count figures; hierarchy via size and color (weights 400–600, no 700–900 display headings).
- **VAL-UI-05 (Layout & Details):** Nested radius discipline (`inner = outer - padding`); quiet mono counts instead of glowing pills; clear hierarchy between primary workspace action and secondary controls; clean mobile 390px layout with zero horizontal overflow.
- **VAL-UI-06 (Motion & Visuals):** Remove `transition-all`, non-live `animate-pulse`, and decorative `el-shimmer` noise where not contract-pinned; keep purposeful, `prefers-reduced-motion`-safe transitions.
- **VAL-UI-07 (Regression & Build Gate):** `npx tsc --noEmit` exits 0 and `npm test` passes 100% (417/417, or updated contract tests if the user chooses a full token/palette overhaul).
