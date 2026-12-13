# Gemini & Antigravity Instructions

## Shared task handoff

Read [CODEX_GEMINI_LOG.md](CODEX_GEMINI_LOG.md) before starting work. Before ending every task, append a dated entry with what you changed, what you verified, any blockers, and what the other agent should know. Log tasks with no file changes too. Preserve prior entries and keep credentials out of the log.

## Local preview ownership

Use one shared Next.js preview at `http://localhost:3111`. Check which process owns the port before starting or restarting. Coordinate restarts and builds in `CODEX_GEMINI_LOG.md`. Stop the active production preview before rebuilding its `web/.next` output, then start it again after the build completes. Development uses `web/.next-dev`. Do not override either output directory or start fallback servers on additional ports. Verify the requested page and its static assets before reporting that the preview is ready.

## Mandatory UI-First Design Inspiration Rule

⚬ **STOP Before Writing UI Code**: Whenever the user requests ANY UI change (new page, redesign, component tweak, dashboard, modal, hero, landing page, styling, typography, animation, or visual polish), STOP before writing JSX/TSX/CSS and consult `design-inspiration` in depth as your primary design authority.
⚬ **No Generic AI Slop / Default Tailwind**: Never fall back to generic default Tailwind/AI-slop layouts. Every UI change must begin with a concise **Pre-Code Design Reference Brief** grounded in the 9-layer directory:
  1. **Primary Direction**: Ground in 1 benchmark (Awwwards / curated.design / Pinterest) — never blend conflicting styles.
  2. **Display & Body Font Pairing**: Select deliberate open-licensed pairings (Fontshare / Fonts In Use / Fontesk).
  3. **Restrained Color System**: Strict 5-token palette (Coolors: background, surface, text, border, 1 primary accent).
  4. **Section & Component Mapping**: Pull high-craft primitives (Supahero, Unsection, 21st.dev, Originkit, Spell UI, details.so).
  5. **Motion & Background Budget**: Max 1 focal motion (Kinetics / Kawaii / Animation Dictionary / Scrolltide) and max 1 subtle background depth (Gradient Lab / backgrounds.supply / Super Visuals); optional UI SFX (UI SFX / Bencho) only on explicit user actions with mute support.
⚬ **Domain Tone Matching**:
  - *Danish SMB trades, contractors & healthcare/clinics*: Prioritize grounded Nordic clarity, strong typographic hierarchy, high contrast, prominent direct CTAs, and fast mobile conversion over heavy 3D gimmicks.
  - *Agency showcases & AI demos*: Deploy controlled motion (Scrolltide / Kinetics) and subtle shader depth (Gradient Lab) on the hero only.
⚬ **Execution & Audit**: Build reusable tokens/components with mobile-first viewport testing, `prefers-reduced-motion` compliance, and a strict post-code visual audit.

## Mandatory Skill Usage Rule

- **Always load and apply relevant skills first:** Before starting any non-trivial task (coding, UI design, auditing, deep research, system architecture, or writing handoff specifications), proactively look up and follow every relevant skill (`senior-dev`, `deep-code-mode`, `design-inspiration`, `unslop`, `context7-docs`, `animator`, etc.) so every output meets the highest engineering, UX, and analytical standard.

## Communication Style (Vibe-Coder Friendly)

- **Plain language first:** Explain everything in simple, everyday English using short bullet points. Avoid heavy developer jargon, code-speak, and raw function/variable names unless the user specifically asks for them.
- **No code boxes or raw diagram code:** Never wrap plain text, instructions, prompts, or diagrams inside code boxes or raw Mermaid syntax (it shows up as unreadable code). Instead, draw simple plain-text step flows using clean arrows (→ or ↓).
- **Deep technical detail goes in handoff files:** For anything you do, always write at least a technical summary into the handoff file (`CODEX_GEMINI_LOG.md` or a dedicated handoff `.md` file for ChatGPT, Codex, or Antigravity) with exact file paths, logic, formulas, and verification notes — while keeping the chat response itself simple and jargon-free.
