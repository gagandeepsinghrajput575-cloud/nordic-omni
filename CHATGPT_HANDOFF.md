# Master Product & Engineering Handoff — NORDIC-OMNI (Scalix Elite)

> **Read `AGENTS.md`, `READMEFIRST.md`, and this document completely before modifying any file.**
> **CRITICAL GIT RULE:** Branch `feature/check-2` (last commit: `2f996e1`, Dec 7 2026) has active uncommitted local work. **Never run `git reset`, `git checkout --`, `git clean`, or `git commit` unless Gagan explicitly asks you to.**

---

## 1. Product Vision & Business Model (Why This Exists)

**NORDIC-OMNI** is the product platform operated by **Scalix Elite** (led by Gagan). It sells a done-for-you **24/7 AI Receptionist, Lead-Intake, Quoting, and Operations System** to **Danish SMB trades & contractors** (builders, roofers, plumbers, electricians, renovation firms).

### The Core Problem Being Solved
A Danish contractor misses calls while on-site or after hours (e.g., 8:30 PM on a Tuesday). Homeowners who hit voicemail call the next contractor on Google. NORDIC-OMNI answers in natural Danish (`da-DK`) or English (`en`), qualifies the job using the contractor's real services and business hours, captures measurements/photos, and hands the structured lead to the owner.

### Gagan's Core Philosophy (Zero Bloat)
- **Connective narrative over extra dashboards:** Every UI surface must serve either:
  1. **Closing a prospect** through a clean sequential story on `/showcase/[slug]`, OR
  2. **Running daily operations** cleanly in `/portal/*` once they become a paying client, OR
  3. **Gagan's internal agency operations** in `/agency/*`.
- **Never bolt on redundant dashboards, fake metrics, or disconnected widgets.**

---

## 2. The Exact End-to-End User Journey (Outreach → Close → Client)

### Stage A: Cold / Warm Outreach (`/showcase/[slug]`)
Gagan builds a tailored demo workspace (e.g., `dansk-byg` — *Dansk Byg & Renovering ApS*) and sends the prospect **one personalized URL**:
`http://localhost:3000/showcase/dansk-byg` (or production equivalent).

On a **demo** workspace (`workspace.kind === "demo"`), the experience is strictly sequential:

1. **Step 1 — Personalized Intro Video First (`ShowcaseIntroVideo.tsx`)**
   - Opens automatically on page load in a modal (`role="dialog"`, `aria-modal="true"`), titled *"See what we built for {companyName}"*.
   - **When `NEXT_PUBLIC_SHOWCASE_VIDEO_URL` is set:** Auto-plays the MP4 with poster, VTT captions, and a Safari tap-to-play fallback.
   - **Before the MP4 is uploaded:** Still opens the modal on load with the `<Video />` icon and a clear **"Video playback unavailable for {companyName} yet"** fallback message + **"Open guide next"** button so the flow never silently disappears.
2. **Step 2 — Turn Off Video → Arrow Points to `Guide` (`Click here → Guide`)**
   - Closing, skipping, or finishing the video pauses playback, docks the compact **Intro video / Replay video** icon button at the bottom-right (`.showcase-video-dock`), and reveals an animated **`Click here` → `Guide`** pointer right next to the **Guide** button.
   - **Important:** Do NOT put a separate `Guide` button in the top `<header>`. The top `<header>` stays minimal (`Logo`, `partnerName`, live status `Pill`, and `Client app` link). The `Guide` trigger belongs in the sequential post-video dock and dispatches `window.dispatchEvent(new CustomEvent("nordic:open-portal-guide"))`.
3. **Step 3 — Interactive Walkthrough (`PortalGuide.tsx` + `CustomerJourneyTheater.tsx`)**
   - Clicking `Guide` opens the **"Choose your guide"** modal with two paths:
     - **Path 1 — "See how it feels for your customer" (`CustomerJourneyTheater.tsx`):** A 2-column cinematic walkthrough (6 acts: Google 24/7, instant AI pickup, SMS/project details, quote priority, lead-to-booked, review popup) with clickable step beats (`01–03`) on the left and the animated `CustomerJourneyVideoStage` on the right (`min-w-0 overflow-hidden` so nothing clips on the right edge).
     - **Path 2 — "Learn how to use your app" (`PortalGuide.tsx` owner tour):** A cross-page spotlight tour guiding the owner across `/showcase/[slug]` → `/portal` → `/portal/leads` → `/portal/chat` → `/portal/settings`. Uses `requestAnimationFrame`-synced spotlight measurement with settle timers (`60ms`, `240ms`, `520ms`) and keeps the outer guide card mounted across steps so route transitions stay smooth.
4. **Step 4 — Try Agent 1 (Customer Receptionist) (`ShowcaseExperience.tsx`)**
   - Lets the prospect test their own company's AI receptionist as if they were a customer calling after hours.
   - Dynamic prompt chips and playground presets are derived strictly from the tenant's real configured `services` (never hardcoded roof/bathroom fallbacks).
   - Includes **Instant lead-to-call** (browser test call works today; an automated qualification callback needs telephony/SMS) and a clearly labeled simulated voice script preview.
   - Agent 1 must stay strictly in its customer-facing receptionist role—never breaking into sales mode.
5. **Step 5 — Talk to Agent 2 (Owner Setup Assistant) (`OwnerSetupAssistant.tsx`)**
   - Mounted only when `workspace.kind === "demo"`.
   - Separate private owner-side assistant (`Owner side · Private setup`) with voice STT + 1-tap mobile chips.
   - Explains setup & quoting rules honestly (e.g., why site measurements / owner approval matter), handles interrupt-and-resume FAQs (GDPR, `+45` forwarding, AI toggle, Google Business Profile management, Skydo billing), walks a 6-turn adaptive setup ladder, and enforces pricing: **450 € standard (about 3,355 DKK)** with a **2,400 DKK floor** after budget negotiation (enforced at both app and PostgreSQL `CHECK (proposed_price_dkk >= 2400)` levels).
   - **Truthfulness gate:** Only claims *"I have notified Gagan"* after `POST /api/showcases/pricing-review` returns `{ ok: true, reviewId }`. Rejections (*"No thanks"*) and call requests (*"I need a call first"*) are never treated as pricing acceptance.

### Stage B: Review & 1-Click Conversion (`/agency`)
- Incoming setup submissions and call requests land in **`/agency`** (the Pricing & Setup Review Queue backed by `db/migrations/0037_showcase_pricing_reviews.sql`).
- Each demo card on `/agency` has:
  - `Showcase` (`/showcase/[slug]`)
  - `PreviewPortalButton` (agency preview into the client's portal)
  - **1-click `Remove video` button** (`setWorkspaceTypeFormAction` in `web/src/app/(agency)/agency/control-actions.ts`): flips `workspace_type` from `'demo'` to `'client'` in PostgreSQL and revalidates `/agency`, `/agency/clients`, and `/showcase/[slug]`.
  - `Open` (`/agency/clients/[id]`) for full configuration, AI Brain sources, DID/telephony, and member provisioning.

### Stage C: Live Paying Client (`workspace.kind === "client"`)
- The moment `workspace_type` becomes `'client'`:
  - `ShowcaseIntroVideo` (`enabled={workspace.kind === "demo"}`) and `OwnerSetupAssistant` disappear completely from `/showcase/[slug]`.
  - The client uses their clean daily portal (`/portal`, `/portal/leads`, `/portal/chat`, `/portal/settings`, or PWA `/c/[slug]`).
  - `/portal/chat` (`ClientDirectChatPanel`) is for **active clients** to update their rates, opening hours, rules, tag pipeline customers (`@mention`), and upload price sheets (CSV/PDF), photos, or videos.

---

## 3. Codebase & Route Architecture

### Next.js App Routes (`web/src/app/`)
- **Public / Prospect / Customer:**
  - `/showcase/[slug]` — Personalized demo/live showcase (`ShowcaseExperience`, `OwnerSetupAssistant`, `PortalGuide`, `ShowcaseIntroVideo`)
  - `/c/[slug]` & `/c/[slug]/manifest.webmanifest` — Client PWA entry
  - `/call/[contactId]` — Public LiveKit voice call surface
  - `/chat/[contactId]` — Public customer chat surface
  - `/embed/[slug]` — Embeddable widget
  - `/offer/[token]` — Customer quote offer view
  - `/review/[token]` — Customer review flow
  - `/media/upload`, `/login`, `/account/password`, `/welcome`, `/no-access`
- **Client Portal (`web/src/app/(client)/portal/`):**
  - `/portal` — Daily client overview
  - `/portal/leads`, `/portal/leads/[id]`, `/portal/leads/new` — Lead pipeline & quotes
  - `/portal/chat` — Client's AI Assistant for updating rates/hours/docs
  - `/portal/settings` — Client configuration
- **Agency Console (`web/src/app/(agency)/agency/`):**
  - `/agency` — Clients & Demos list, 1-click `Remove video`, Pricing/Call Review Queue
  - `/agency/clients`, `/agency/clients/new`, `/agency/clients/[id]` — Client management, AI Brain, telephony, webhooks
- **Key API Routes (`web/src/app/api/`):**
  - `/api/showcases`, `/api/showcases/pricing-review`
  - `/api/calls`, `/api/leads`, `/api/health`, `/api/provider`
  - `/api/ai/chat`, `/api/ai/test`, `/api/portal/chat`, `/api/portal/chat/upload`, `/api/portal/quote-preferences`
  - `/api/livekit/token`, `/api/livekit/abandon`
  - `/api/telephony/*` (`dispatch`, `numbers`, `provision`, `sessions`, `sms`, `sound`, `transfer`)
  - `/api/calendar/*`, `/api/quote/estimate`, `/api/quotes/offers/*`, `/api/media/*`, `/api/recordings/[callId]`

### Key Directories
- `web/src/components/` — `agency`, `audio`, `call`, `command-center`, `i18n`, `leads`, `portal`, `shell`, `showcase`, `theme`, `ui`, `webhooks`, `welcome`
- `web/src/lib/` — `actions`, `agency`, `ai`, `audio`, `auth`, `calendar`, `consent`, `copilot`, `db`, `features`, `followup`, `i18n`, `livekit`, `media`, `motion`, `quotes`, `review`, `showcase`, `theme`, `vision`, `webhooks`
- `agent-worker/` — Python LiveKit voice worker (`main.py`, `config.py`, `agents/`, `services/`, `scripts/`, `tests/`) using Azure `da-DK-ChristelNeural` TTS
- `db/migrations/` — PostgreSQL schema & RLS migrations (latest: `0037_showcase_pricing_reviews.sql`)
- `.zenith-harness/zenith/` — Zenith verification & pytest suite

---

## 4. Local Environment, Database & Verification State

- **Local Web Server:** Production build (`next start`) running on `http://localhost:3000` (from `/Users/gaganrajput11/the final form/web`).
- **Local PostgreSQL 17:** `127.0.0.1:54330`, database `nordic_omni`, user `postgres`.
  - Demo tenant `dansk-byg` (`id = 11111111-1111-4111-8111-111111111111`): `workspace_type = 'demo'`, `status = 'active'`.
  - Migration `db/migrations/0037_showcase_pricing_reviews.sql` is **already applied** locally (`relrowsecurity = true`, `showcase_pricing_reviews_agency_all` RLS policy, `proposed_price_dkk >= 7500` check).
- **Verified Passing Checks (after latest edits):**
  - `cd "/Users/gaganrajput11/the final form/web" && npx tsc --noEmit` → exit `0`.
  - `cd "/Users/gaganrajput11/the final form" && node --import tsx --test test/showcase-checklist.test.ts web/test/showcase-elevenlabs.test.ts` → **27/27 passed**.
  - `cd "/Users/gaganrajput11/the final form/.zenith-harness/zenith" && uv run pytest -q -k "not test_run_node_with_mock_agent"` → **253 passed, 7 skipped, 1 deselected**.
  - `cd "/Users/gaganrajput11/the final form/web" && npm run build` → succeeded cleanly.

---

## 5. Non-Negotiable Rules & Guardrails

1. **Mandatory UI-First Design Inspiration Rule (`AGENTS.md` / `GEMINI.md`):**
   - Before writing any UI code, consult `design-inspiration` and lock a Pre-Code Design Reference Brief.
   - Match Danish SMB contractor tone: grounded Nordic clarity, high contrast, direct CTAs, mobile-first (`390×844` zero horizontal overflow), `prefers-reduced-motion` support.
   - **Zero raw hex colors** in components—use CSS variables from `web/src/app/globals.css`.
2. **Never invent data:** Never fabricate traffic numbers, fallback hours, or hardcoded service chips.
3. **Always rebuild & restart port 3000** after editing `web/src` if testing the production `next start` server (`npm run build` then restart `npm run start`).
4. **Never mutate production/remote databases** without explicit instruction.

---

## 6. Local Skill Folders on This PC

You can read and follow any `SKILL.md` in these local directories:
- **Repo-local skills:**
  - `/Users/gaganrajput11/the final form/.claude/skills/` (includes `personalized-saas-demo`)
  - `/Users/gaganrajput11/the final form/.agents/skills/`
- **Global skills:**
  - `/Users/gaganrajput11/.agents/skills/` (`brainstorming`, `systematic-debugging`, `verification-before-completion`, `frontend-design`, `code-review`, `postgres`, `subagent-driven-development`, `writing-plans`, etc.)
  - `/Users/gaganrajput11/.gemini/config/skills/` (`design-inspiration`, `frontend-ui-master`, `appsec-defense-auditor`, `diagnosing-bugs`, `api-contract-modeler`, `strict-tdd-engine`, etc.)
  - `/Users/gaganrajput11/.gemini/antigravity/builtin/skills/`

---

## 7. Remaining External / Non-Code Items

1. **Personalized Video Assets (R2 / `web/.env.local`):** Set `NEXT_PUBLIC_SHOWCASE_VIDEO_URL` (and optional poster/VTT URLs) once the MP4s are uploaded. Until then, `ShowcaseIntroVideo` intentionally shows the playback-unavailable fallback modal and docks cleanly to `Click here → Guide`.
2. **Real-phone voice test:** End-to-end PSTN/DID call check with the LiveKit `agent-worker`.
3. **Git commit & push:** Review uncommitted changes on `feature/check-2` and commit/push only when Gagan explicitly instructs.

---

## 8. Recent Updates (Dec 15–16, 2026)

- **Sales Closer & Knowledge Base:**
  - Updated `web/src/lib/showcase/kb/scalix-sales-kb.md`, `owner-assistant-playbook.md`, and `web/docs/sms.md` (with `DownsellFeatureCards`, `DanishCostComparisonCards`, `GlobalPortalAiDock`, `TypingDots`, `QuoteInlineEditor`, and `@human` smart routing).
  - **55+ customers hate robots:** Updated to acknowledge they hate robotic "press 1 for X" menus, while realistic-sounding AI speaking calm Danish lets them get their job handled fast instead of hitting voicemail—with direct transfer to the owner whenever anyone asks.
  - **Office/wife already answers:** Updated to position the AI Toggle as after-hours (post-16:00), holiday, and overflow backup during prime homeowner research hours (17:00–21:00 and weekends), avoiding voicemail drop-offs and asking what happens today at 17:30, on weekends, or when 2–3 people call at once.
- **Voice, SMS & Contact Integration:**
  - Configured Telnyx SMS dispatch, 35-minute LiveKit demo receptionist call cap, and clickable FlyNumber/email contact links.
- **Local Server:**
  - Production server running on `http://localhost:3111`.
