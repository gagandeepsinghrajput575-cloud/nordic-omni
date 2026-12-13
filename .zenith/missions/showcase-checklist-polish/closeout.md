# Zenith Closeout — Showcase Checklist Polish

Date: 2026-12-08. Main integrator pass following `showcase-video-flow`.

## Audit of Previous Pass (`showcase-video-flow`)

**Kept (verified solid):**
- `workspace.kind === "demo"` gating in `web/src/app/showcase/[slug]/page.tsx` and `ShowcaseIntroVideo.tsx`.
- Removed invented traffic counts and default business hours; surfaced real `k_cat_*` services and real hours.
- Accessible video modal (focus trap, Escape close, Safari `Tap to play` fallback, `playsInline`, `<track kind="captions">`, `useReducedMotion`).

**Gaps Identified & Fixed in This Pass:**
1. **`Tap here` guide was non-clickable and pointed to video replay** while `PortalGuide` had `hiddenButton` set to `true` with no trigger.
2. **Hardcoded trade prompt chips** (`Bathroom quote` / `Roof cleaning`) remained in `ShowcaseExperience.tsx` even though `services` was already extracted in `page.tsx`.
3. **Missing Unified 24/7 Owner Assistant (Agent 2)** and real PostgreSQL persistence for Gagan's 1-glance pricing-approval dossier (`8,500 DKK` anchor / `7,500 DKK` hard floor).

## Per-Assertion Verdict Table

| Assertion | Verdict | Evidence / Verification Notes |
| :--- | :--- | :--- |
| `VAL-CHK-001` (`Tap here` → `PortalGuide`) | Implemented · static-checked | `PortalGuide.tsx` listens for `nordic:open-portal-guide`; `ShowcaseIntroVideo.tsx` renders a clickable `Tap here · Quick walkthrough` button alongside the docked Replay button. |
| `VAL-CHK-002` (Dynamic trade prompt chips) | Implemented · static-checked | `showcase/[slug]/page.tsx` passes `services` into `ShowcaseExperience.tsx`; `buildShowcasePromptChips()` and `buildPlaygroundPresets()` replace hardcoded roof/bathroom prompts. |
| `VAL-CHK-003` (Unified 24/7 Owner Assistant + 8,500→7,500 DKK floor + real DB persistence) | Implemented · static-checked | Added `db/migrations/0037_showcase_pricing_reviews.sql` (RLS agency-only, `CHECK (proposed_price_dkk >= 7500)`), `recordShowcasePricingReview()` in `trusted-records.ts`, `POST /api/showcases/pricing-review`, `owner-assistant-engine.ts`, and `OwnerSetupAssistant.tsx` (zero raw hex, voice STT + 1-tap chips, strict truthfulness gate). |
| `VAL-CHK-004` (Typecheck + Unit Tests + DB Migration) | Blocked in sandbox (`node`/`npx` not on sandbox PATH) | Run exact copy-paste verification commands below locally or via ChatGPT partner runner. |

## Verification Commands (Run Locally or via ChatGPT Partner)

```bash
# 1. Apply additive migration 0037
~/Applications/Postgres.app/Contents/Versions/17/bin/psql \
  -h 127.0.0.1 -p 54330 -U postgres -d nordic_omni \
  -v ON_ERROR_STOP=1 -f db/migrations/0037_showcase_pricing_reviews.sql

# 2. TypeScript check
cd web && npx tsc --noEmit

# 3. Run unit tests (new checklist suite + existing showcase suite)
cd .. && node --import tsx --test test/showcase-checklist.test.ts test/showcase-elevenlabs.test.ts
```
