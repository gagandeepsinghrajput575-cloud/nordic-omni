# Project Agent Rules

## Shared task handoff

Read [CODEX_GEMINI_LOG.md](CODEX_GEMINI_LOG.md) before starting work. Before ending every task, append a dated entry with what you changed, what you verified, any blockers, and what the other agent should know. Log tasks with no file changes too. Preserve prior entries and keep credentials out of the log.

## Local preview ownership

Use one shared Next.js preview at `http://localhost:3111`. Check which process owns the port before starting or restarting. Coordinate restarts and builds in `CODEX_GEMINI_LOG.md`. Stop the active production preview before rebuilding its `web/.next` output, then start it again after the build completes. Development uses `web/.next-dev`. Do not override either output directory or start fallback servers on additional ports. Verify the requested page and its static assets before reporting that the preview is ready.

## Skill Discovery Before Work

Before starting a task, check the available skills and the relevant project-local and user-global skill directories listed in `CHATGPT_HANDOFF.md`. Read and apply the skills that fit the task, including their referenced resources when needed. Prefer the most specific relevant skill; do not apply unrelated skills merely because they are installed. Follow higher-priority instructions and the user's explicit requests when they conflict with a skill.

## Project Context and Skill Routing

Start with `CHATGPT_HANDOFF.md` and `READMEFIRST.md` for project context. Verify branch state, runtime behavior, and test results against the current checkout. The attached handoff is retained as a [historical snapshot](docs/chatgpt-handoff-snapshot.md).

| Work | Read before starting |
|---|---|
| Any UI change | [Design Inspiration](skills/design-inspiration/SKILL.md). Write the pre-code brief before editing UI code. |
| Audit or polish an existing interface | Design Inspiration for the visual direction, then [Unslop](skills/unslop/SKILL.md) for the audit and polish. Match the depth of the pass to the requested scope. |
| Create or revise a rendered product video | [Animator](skills/animator/SKILL.md) for deterministic rendering and QA. Also read [Motion Video Director](skills/motion-video-director/SKILL.md) when planning shots or story beats. |
| Personalized prospect demo flow | Read [Personalized SaaS Demo](.claude/skills/personalized-saas-demo/SKILL.md) alongside the skill that covers the requested change. |

For personalized Scalix outreach videos and timing estimates, use [the prospect swap baseline](SCALIX_OUTREACH.md#3-what-stays-fixed-and-what-gets-swapped) and the current renderer cut map. Apply the full baseline when the user says “personalized video” unless they specify a smaller edit.

Preserve active work. Require explicit user authorization for commits, resets, cleans, discarding working-tree changes, and production or remote database mutations. For Animator experiments, record baselines and revisions without Git commit or reset unless authorized. Scope Animator's media restrictions to rendered video work. Keep Unslop's direction review within the approval requirements of the current request.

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
