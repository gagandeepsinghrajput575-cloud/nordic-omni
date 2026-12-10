---
name: design-inspiration
description: >-
  Primary design authority for all UI changes. Enforces a mandatory Pre-Code Design Reference Brief
  grounded in 9 curated inspiration layers (benchmarks, hero/sections, components, micro-details,
  typography, color palettes, backgrounds/depth, motion/scroll, and UI SFX). Use whenever creating
  or modifying pages, components, dashboards, modals, heros, landing pages, or styling to prevent
  generic Tailwind/AI-slop.
---

# Design Inspiration Skill

The primary design authority and reference engine for all frontend UI and visual engineering tasks.

> [!IMPORTANT]
> **Mandatory UI-First Rule**: Whenever requested to make ANY UI change (new page, redesign, component tweak, dashboard, modal, hero, landing page, styling, typography, animation, or visual polish), **STOP before writing JSX/TSX/CSS** and consult `design-inspiration` in depth. Never fall back to generic default Tailwind or AI-slop layouts. Every UI change must begin with a concise **Pre-Code Design Reference Brief** grounded in the 9-layer directory below.

---

## The 9-Layer Inspiration Directory

1. **Layer 1: General Direction & Visual Benchmarks**
   - *Tools*: [Awwwards](https://www.awwwards.com), [curated.design](https://www.curated.design), [Pinterest](https://www.pinterest.com), [Godly](https://godly.website), [Siteinspire](https://www.siteinspire.com).
   - *Purpose*: Set the overarching aesthetic anchor (e.g., Swiss Brutalism, Clean Nordic Minimalism, High-Density B2B SaaS, Glassmorphic Industrial). Pick 1 clear direction; never blend conflicting aesthetics.

2. **Layer 2: Hero Sections & Structural Section Mapping**
   - *Tools*: [Supahero](https://supahero.io), [Unsection](https://unsection.com), [Landingfolio](https://www.landingfolio.com).
   - *Purpose*: Establish hero anatomy, clear value proposition framing, asymmetric section grids, body flow, pricing matrices, and narrative footers.

3. **Layer 3: UI Components & Primitives**
   - *Tools*: [21st.dev](https://21st.dev), [Originkit](https://originkit.com), [Spell UI](https://spell.so), shadcn/ui primitives.
   - *Purpose*: Modern, high-craft interactive components (segmented controls, command menus, filter chips, stat cards, floating bars).

4. **Layer 4: Micro-Details, States & Polish**
   - *Tools*: [details.so](https://details.so).
   - *Purpose*: Hover transitions, active pill indicators, focus halos, subtle border hairlines, table row actions, card corner radiuses, nested elevation shadows.

5. **Layer 5: Typography & Typographic Pairing**
   - *Tools*: [Fonts In Use](https://fontsinuse.com), [Fontshare](https://www.fontshare.com), [Fontesk](https://fontesk.com).
   - *Purpose*: Open-licensed, characterful font pairings (e.g., Satoshi + General Sans, Cabinet Grotesk + Inter, Clash Display + Switzer). Strict display vs. body hierarchy with deliberate line-height and letter-spacing.

6. **Layer 6: Color Systems & Contrast Palettes**
   - *Tools*: [Coolors](https://coolors.co), [Realtime Colors](https://realtimecolors.com).
   - *Purpose*: Restrained 5-token palettes: Background, Surface, Text/Foreground, Border/Hairline, and exactly 1 Primary Accent. Strict WCAG AA+ contrast; zero noisy multicolor confetti.

7. **Layer 7: Backgrounds, Shaders & Visual Depth**
   - *Tools*: [Gradient Lab](https://gradientlab.com), [backgrounds.supply](https://backgrounds.supply), [Super Visuals](https://supervisuals.dev).
   - *Purpose*: Subtle noise meshes, grain washes, SVG radial glows, frosted glass backdrops, dark-mode ambient shaders. Never let backgrounds overpower typography.

8. **Layer 8: Motion, Text Animation & 3D Scroll**
   - *Tools*: [Kinetics](https://kinetics.dev), [Kawaii](https://kawaii.sh), [Animation Dictionary](https://animationdictionary.com), [Scrolltide](https://scrolltide.com), [GetLayers](https://getlayers.io), [MotionSites](https://motionsites.com).
   - *Purpose*: Kinetic text reveals, scroll-linked viewport transitions, sticky storytelling. Enforce motion budgets: maximum 1 signature motion per viewport. Always wrap in `prefers-reduced-motion`.

9. **Layer 9: UI Audio & Sensory Feedback**
   - *Tools*: [UI SFX](https://uisfx.com), [Bencho](https://bencho.design).
   - *Purpose*: Tactile, satisfying audio feedback (tick on switch toggle, pop on modal confirm, subtle swoosh on toast). Must be strictly opt-in/muteable and reserved for deliberate micro-interactions only.

---

## Deep Usage Protocol — Decision Matrix

Consult this matrix to pull the exact reference layers based on the specific work scenario:

| Work Scenario | Primary Layers to Pull First | Exact Tools to Reference |
| :--- | :--- | :--- |
| **New Client Website / Showcase / Landing Page** | General Direction -> Sections -> Fonts -> Colors | Awwwards / curated.design / Pinterest -> Supahero (hero) + Unsection (body/pricing/footer) -> Fontshare / Fonts In Use -> Coolors |
| **SaaS Dashboard / Agency & Client Portals** | Components -> Micro-Details -> Fonts -> Colors | 21st.dev / Spell UI -> details.so (hover/focus/cards/tables) -> Fontshare (e.g., Satoshi) -> Coolors (restrained neutral + 1 accent) |
| **Hero Section or Conversion Upgrade** | Sections -> Backgrounds -> Text Animation | Supahero -> Gradient Lab / backgrounds.supply / Super Visuals -> Kawaii or Kinetics (max 1 focal headline motion) |
| **High-Impact / Interactive Product Demo** | 3D & Scroll -> Components -> Backgrounds | Scrolltide / GetLayers / MotionSites -> Originkit / 21st.dev -> Gradient Lab |
| **Mobile Flows (Upload, Review Modal, Booking)** | Micro-Details -> Components -> UI Sounds | details.so -> Spell UI / 21st.dev -> UI SFX / Bencho (subtle optional confirmation feedback only) |
| **Typography / Brand Refresh** | Fonts -> Colors -> General Direction | Fonts In Use (real brand pairings) + Fontshare / Fontesk -> Coolors -> Pinterest |

---

## Required 4-Step Execution Workflow (Every UI Task)

Before writing any JSX, TSX, CSS, or Tailwind markup, complete these 4 steps:

### Step 1: Lock the Pre-Code Design Brief (Before Editing Any File)
Print a concise markdown block outlining:
1. **1 Primary Direction**: (From Awwwards / curated.design / Pinterest) — never blend conflicting styles.
2. **1 Display/Body Font Pair**: (From Fontshare / Fonts In Use / Fontesk, open-licensed for client work).
3. **1 Restrained Color System**: (From Coolors: background, surface, text, border, 1 primary accent).
4. **Section & Component Mapping**: (From Supahero, Unsection, 21st.dev, Originkit, Spell UI, details.so).
5. **Motion & Background Budget**: Max 1 signature motion layer (Kinetics / Kawaii / Animation Dictionary / Scrolltide) and max 1 subtle background (Gradient Lab / backgrounds.supply / Super Visuals); optional UI SFX (UI SFX / Bencho) only on explicit user actions with mute support.

### Step 2: Match the Client's Domain Tone
- **Danish SMB trades, contractors & healthcare/clinics**:
  - Prioritize grounded Nordic clarity, clean typographic scale, high contrast, prominent click-to-call / direct booking CTAs, and instant mobile load.
  - Zero heavy 3D gimmicks or unreadable ambient animations.
- **Agency showcases, AI products & tech demos**:
  - Controlled motion (Scrolltide / Kinetics) and subtle depth shaders (Gradient Lab) restricted to the hero section.
  - Crisp monochrome or dark slate palettes with high-craft typography.

### Step 3: Implement Cleanly
- Build reusable design tokens (CSS variables or Tailwind theme extensions) rather than scattered inline hex codes or arbitrary one-off paddings.
- Mobile-first layout: verify tap targets (minimum 44x44px), thumb reach, and responsive typography clamp.
- Always support `prefers-reduced-motion` for all transitions and transforms.

### Step 4: Post-Code Visual Audit
Verify before presenting the change:
- [ ] Visual hierarchy: Is the eye guided directly to the primary value proposition and CTA?
- [ ] Contrast & legibility: Do text and badge colors pass WCAG AA+?
- [ ] Spacing rhythm: Are gutters, padding, and gaps consistent multiples (e.g. 4px/8px grid)?
- [ ] Mobile viewport: Zero horizontal overflow or layout jank.
- [ ] Distraction check: Zero decorative effects competing with user action.

## Reference Selection and Licensing

Pick one concrete reference per relevant layer and keep one overall benchmark. For each reference, record the specific visual or interaction decision it supports. Verify commercial-use rights for third-party assets, fonts, and audio before using them. Check small-screen readability and scroll performance with motion enabled and with reduced motion.
