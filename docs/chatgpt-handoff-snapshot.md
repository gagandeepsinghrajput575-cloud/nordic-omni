> Historical attachment. Use the root `CHATGPT_HANDOFF.md` and current source for active behavior and verification.

# ChatGPT Handoff & Context Guide — NORDIC-OMNI (Scalix Elite)

> **Read `AGENTS.md`, `READMEFIRST.md`, and this file first before touching any code.**
> **CRITICAL:** There is active uncommitted work on branch `feature/check-2` (last commit: `2f996e1`, Dec 7 2026). **Do NOT reset, clean, overwrite, or commit without asking Gagan first.**

---

## 1. What This App Is

**NORDIC-OMNI** (operated by **Scalix Elite**) is a done-for-you **AI receptionist, lead-intake, and operations system** sold to **Danish SMB trades & contractors** (roofers, builders, plumbers, etc.).

There are **two distinct surfaces**:
- **Client / Prospect Side (`/showcase/[slug]`, `/c/[slug]`, `/portal/*`)**:
  - `/showcase/[slug]` (e.g. `/showcase/dansk-byg`): Personalized demo room sent to a contractor prospect.
  - `/portal`, `/portal/leads`, `/portal/chat`, `/portal/settings`: The live daily workspace for an active client (`workspace.kind === "client"`).
  - `/call/[contactId]`, `/chat/[contactId]`: Public customer call/chat surfaces backed by LiveKit (`nordic-omni` worker) and Azure `da-DK-ChristelNeural` TTS.
- **Agency Side (`/agency/*`)**:
  - Gagan's internal console to manage clients, review incoming showcase setup/pricing/call requests (`0037_showcase_pricing_reviews.sql`), and onboard workspaces.

---

## 2. How Outreach & the Prospect Flow Work (The Core Narrative)

Gagan sends cold/warm Danish contractor prospects **one personalized link**: `/showcase/[slug]`.
Every piece on that page must connect sequentially—**no disconnected dashboards or extra clutter**:

1. **Personalized Intro Video First (`ShowcaseIntroVideo.tsx`)**
   - Only active when `workspace.kind === "demo"`. Once a prospect converts to `"client"`, the intro video, dock, and demo pitch disappear completely.
   - When `NEXT_PUBLIC_SHOWCASE_VIDEO_URL` is configured, the personalized video modal auto-plays on arrival.
   - Even before R2 video assets are uploaded, the bottom-right dock keeps the **Intro video** icon trigger visible (never returning `null` for demos).
2. **Close Video → Arrow Points to `Guide` (`Click here → Guide`)**
   - Closing or finishing the video docks the compact video replay icon and reveals a **`Click here` → `Guide`** pointer in `.showcase-video-dock`.
   - Clicking `Guide` dispatches `nordic:open-portal-guide`, opening **`PortalGuide.tsx`** (`Choose your guide`: customer view vs. owner tour), which teaches the prospect how to use and approach the app.
   - **Do NOT add duplicate `Guide` buttons in the top header**—the sequential flow is `Video → Close → Arrow → Guide`.
3. **Try Agent 1 (Customer Receptionist) & Agent 2 (Owner Setup Assistant)**
   - **Agent 1 (`ShowcaseExperience.tsx`)**: Lets the prospect test their own AI receptionist as a customer calling after hours, grounded strictly in their real configured services and hours.
   - **Agent 2 (`OwnerSetupAssistant.tsx`)**: Private owner-side assistant (`workspace.kind === "demo"`) that explains setup/quoting honestly, answers GDPR / `+45` forwarding / billing FAQs, handles `8,500 DKK` standard → `7,500 DKK` floor pricing, and submits call requests or setup approvals to `/api/showcases/pricing-review` → `/agency`.

---

## 3. Rules to Keep the App Good (Zero Bloat)

1. **No extra dashboards or dead UI**: Every new element must serve the sequential close-the-client story (`Video → Guide → Test AI → Request Call/Setup`) or the clean daily client portal.
2. **Follow `AGENTS.md` / `GEMINI.md` UI rules**:
   - Consult `design-inspiration` before UI edits.
   - Grounded Nordic clarity, high contrast, mobile-first (`390×844` zero horizontal overflow), `prefers-reduced-motion` respected.
   - **Zero raw hex colors** in new components—use CSS variables from `web/src/app/globals.css`.
3. **Never invent data**: Never fabricate traffic numbers, fallback hours, or fake service chips; always use configured tenant data.
4. **Verify before claiming done**:
   - Typecheck: `cd web && npx tsc --noEmit`
   - Showcase tests: `node --import tsx --test test/showcase-checklist.test.ts web/test/showcase-elevenlabs.test.ts`
   - Zenith harness: `cd .zenith-harness/zenith && uv run pytest -q -k "not test_run_node_with_mock_agent"`
   - Build & restart port `3000`: `cd web && npm run build` then `npm run start`
   - Local DB (PostgreSQL 17 on `127.0.0.1:54330`, db `nordic_omni`): migration `db/migrations/0037_showcase_pricing_reviews.sql` is already applied locally.

---

## 4. Local Skill Folders on This PC

When working on this machine, you can read and follow any `SKILL.md` in these local skill directories:

- **Repo-local skills**:
  - `/Users/gaganrajput11/the final form/.claude/skills/` (e.g., `personalized-saas-demo`)
  - `/Users/gaganrajput11/the final form/.agents/skills/`
- **User global skills**:
  - `/Users/gaganrajput11/.agents/skills/` (e.g., `brainstorming`, `systematic-debugging`, `verification-before-completion`, `frontend-design`, `code-review`, `postgres`)
  - `/Users/gaganrajput11/.gemini/config/skills/` (e.g., `design-inspiration`, `frontend-ui-master`, `appsec-defense-auditor`, `diagnosing-bugs`)
  - `/Users/gaganrajput11/.gemini/antigravity/builtin/skills/`

---

## 5. Current Uncommitted Changes (`feature/check-2`)

- **Modified:** `web/.env.example`, `web/src/app/(agency)/agency/page.tsx`, `web/src/app/globals.css`, `web/src/app/showcase/[slug]/page.tsx`, `web/src/components/portal/PortalGuide.tsx`, `web/src/components/showcase/ShowcaseExperience.tsx`, `web/src/lib/data.ts`, `web/src/lib/db/queries.ts`, `web/src/lib/db/trusted-records.ts`
- **Untracked / New:** `db/migrations/0037_showcase_pricing_reviews.sql`, `docs/showcase-video.md`, `test/showcase-checklist.test.ts`, `web/src/app/api/showcases/pricing-review/`, `web/src/components/showcase/OwnerSetupAssistant.tsx`, `web/src/components/showcase/ShowcaseIntroVideo.tsx`, `web/src/lib/showcase/`, `.claude/skills/personalized-saas-demo/`, `.zenith/missions/*`, `CHATGPT_HANDOFF.md`
