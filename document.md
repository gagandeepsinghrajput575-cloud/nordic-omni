# Nordic-Omni (Scalix Elite) — Complete Architecture, Feature & Codebase Reference (`document.md`)

> **Purpose:** Single source of truth for any future AI assistant or engineer onboarding onto `/Users/gaganrajput11/the final form`. Every file path, route, module, database migration, and invariant listed below was verified directly on disk.
>
> **Active Branch:** `feature/check-2`  
> **Primary Stack:** Next.js `15.5.29` (App Router, React 19, TypeScript, Tailwind CSS, Zod 4, `postgres` v4, LiveKit JS/Server SDK) + Python `agent-worker` (`livekit-agents==1.8.10`, `asyncpg`, `livekit-plugins-azure`, `livekit-plugins-google`, `livekit-plugins-silero`, `livekit-plugins-noise-cancellation`) + PostgreSQL with strict Row Level Security (RLS).

---

## 1. Non-Negotiable Repo Invariants (Read First Before Any Edit)

1. **Dual PostgreSQL Connections & `adminSql` 10-File Allowlist (`web/src/lib/db/client.ts`):**
   - `sql` connects as `omni_app` (non-owner) and enforces PostgreSQL RLS via `withUser(userId, fn)` (`app.user_id`) or `withPublicContact(contactId, fn)` (`app.public_contact_id`). **All normal portal/agency reads and mutations MUST use `withUser` or `withPublicContact`.**
   - `adminSql` connects as DB owner (bypasses RLS). It is **strictly allowlisted to exactly 10 files** in `web/src/`:
     1. `web/src/app/api/auth/login/route.ts`
     2. `web/src/app/api/health/route.ts`
     3. `web/src/app/api/livekit/abandon/route.ts`
     4. `web/src/app/api/livekit/token/route.ts`
     5. `web/src/app/api/v1/agency/webhook/route.ts`
     6. `web/src/lib/auth/session.ts`
     7. `web/src/lib/db/client.ts`
     8. `web/src/lib/db/trusted-records.ts`
     9. `web/src/lib/webhooks/dispatcher.ts`
     10. `web/src/lib/webhooks/inbound-dispatch.ts`
   - **`web/src/lib/db/trusted-records.ts` Transaction Cap:** Must keep **strictly 2** `adminSql.begin` calls (`recordChatEstimate` and `requestChatInspection`). Never add a 3rd `adminSql.begin` in `trusted-records.ts`.
   - **PostgreSQL JSONB Encoding:** `postgres` v4 does not auto-infer plain JS objects as JSONB; always wrap JSONB values with `jsonb(value)` from `web/src/lib/db/client.ts`.
2. **Zero Raw Hex Colors in Themed TSX:** Portal, agency, and embed TSX files must use CSS variables (`var(--bg)`, `var(--text)`, `var(--accent-primary)`, `var(--line)`, etc.) or Tailwind classes — zero raw `#...` hex codes (`web/test/design-system.test.ts` enforces this).
3. **TS ↔ Python Parity:** Danish estimation, OK25 unit economics, DAWA lookup, and Danish legal compliance rules exist in both TypeScript (`web/src/lib/quotes/`) and Python (`agent-worker/agents/` & `agent-worker/services/`). Keep them aligned.
4. **Never Leak Internal COGS / Margins Publicly:** Every customer-facing estimate payload must pass through `sanitizePublicEstimatePayload` / `stripInternalLedgerKeys` (`web/src/lib/quotes/quote-compliance.ts`).
5. **Communication & Honesty Rules:**
   - Chat responses to the founder must be in **plain English** with **zero untranslated Danish text** (Danish UI strings inside Danish customer-facing app code are expected).
   - Never fabricate test passes (`npx tsc --noEmit`, `npm test`, `.venv/bin/pytest -q`) unless observed.
   - Never stage `.env*` files or `.zenith/` internal mission directories in git commits.

---

## 2. Core Product Architecture & Surfaces

The platform separates **3 distinct surfaces** sharing one RLS-isolated PostgreSQL database:

| Surface | URL Routes | Who Uses It | Key Layout / Shell |
| --- | --- | --- | --- |
| **Agency Console** | `/agency`, `/agency/clients`, `/agency/clients/new`, `/agency/clients/[id]`, `/agency/telephony`, `/agency/telephony/architecture`, `/agency/sound`, `/agency/webhooks`, `/agency/workforce` | Agency owner/operators managing all contractor tenants | `web/src/app/(agency)/agency/layout.tsx` → `AppShell.tsx` |
| **White-Labeled Client App (PWA)** | `/c/[slug]` (branded entry), `/c/[slug]/manifest.webmanifest`, `/portal`, `/portal/leads`, `/portal/leads/new`, `/portal/leads/[id]`, `/portal/chat`, `/portal/settings` | Individual contractor & team (sees **only** their own brand/workspace, never the agency console) | `web/src/app/(client)/portal/layout.tsx` (`whiteLabel` mode + `resolvePortalTenant(session)`) |
| **Public Customer Surfaces** | `/embed/[slug]` (drop-in website widget), `/call/[contactId]` (browser voice + BlackHole bridge), `/chat/[contactId]` (scoped customer chat), `/showcase/[slug]` & `/demo/[slug]` (sales showcase), `/media/upload` (photo/video upload), `/offer/[token]` (formal written offer), `/review/[token]` (neutral Google review) | Homeowners & prospects | Standalone public routes, token- or contact-UUID-scoped |

---

## 3. Feature-by-Feature Code Map

### A. Authentication, Multi-Tenant Isolation & Agency Preview Mode
- **Session Cookies & Magic Login Links:** `web/src/lib/auth/session.ts` (`getSession`, `signMagicLoginToken`, `redeemMagicLoginToken`), `web/src/lib/auth/password.ts`, `web/src/lib/auth/guard.ts` (`apiSession`, `requireAgency`, `requirePortal`).
- **Auth Endpoints:**
  - `web/src/app/api/auth/login/route.ts` (password login)
  - `web/src/app/api/auth/logout/route.ts`
  - `web/src/app/api/auth/magic/route.ts` (1-tap passwordless magic link redemption for contractors)
  - `web/src/app/login/page.tsx`, `web/src/app/account/password/page.tsx`, `web/src/app/no-access/page.tsx`
- **White-Label Client App & 1-Click Agency Preview:**
  - `web/src/lib/auth/portal-context.ts` (`resolvePortalTenant(session)` — pins the active tenant for portal pages and server actions, supporting agency preview cookies without leaking other tenants).
  - `web/src/app/api/agency/preview-portal/route.ts` (lets agency jump into any client's `/portal` with 1 click).
  - `web/src/app/c/[slug]/page.tsx` (branded client entry URL).
  - `web/src/app/c/[slug]/manifest.webmanifest/route.ts` + `web/src/app/api/pwa/icon/route.ts` + `web/src/components/portal/PwaInstallPrompt.tsx` (Tier 1 White-Label PWA installable on iOS/Android home screens).
  - `web/src/components/agency/TeamManager.tsx` (team invites + 1-click Copy Magic Link).
- **Public Customer Link Authorization:** `web/src/lib/auth/customer-links.ts` (`canUseCustomerLink`).

### B. Voice Receptionist (`agent-worker/`) & LiveKit Telephony
- **Worker Entrypoint & Lifecycle:** `agent-worker/main.py`
  - Concurrency cap via `CallSlotRegistry` (`agent-worker/services/call_slots.py`, `MAX_CONCURRENT_CALLS`).
  - Strict SIP vs. WebRTC trust boundary (`read_metadata` trusts LiveKit carrier `sip.*` attributes only; resolves tenant by inbound DID via `db.get_tenant_by_did` — never falls back to a default tenant).
  - **Voice Providers (`build_session`):** Google Cloud TTS (`Chirp3-HD` / `Wavenet` / `Neural2` via `livekit-plugins-google`), Microsoft Azure TTS (`SafeAzureTTS` in `agent-worker/agents/azure_tts.py` with dynamic mid-call DA/EN switching), or LiveKit Inference fallback (`cartesia/sonic-3`). STT uses Azure multi-language (`da-DK`, `en-US`) or LiveKit Inference.
  - **Privacy & Recording Consent:** Emotion/sentiment analysis strictly disabled (`validate_no_emotion_recognition` in `agent-worker/services/recordings.py`). Upfront EU AI Act Art. 50 disclosure + granular Danish Datatilsynet DTMF recording consent (`Press 1` quote only, `Press 2` quote + QA, stay on line = no recording). Recording (`RecorderIO`) attaches **only after** explicit DTMF consent; unconsented audio is discarded.
  - **Shared Memory on Calls:** Loads `contact["shared_memory_summary"]` + `db.get_recent_messages(tenant_id, contact_id, limit=12)` into `CustomerAgent` before the call, and calls `db.persist_transcript_messages(...)` on shutdown (when transcript consent was granted).
- **Customer Voice Agent (`agent-worker/agents/customer_agent.py`):**
  - **Owner-Only Quotation Workflow:** Qualifies callers one question at a time — **(1) project scope**, **(2) property address/location**, **(3) photos/video via `send_photo_upload_link`**, **(4) rough target budget & finish tier**, and **(5) preferred site-visit times via `request_inspection`**. Does **not** volunteer automated renovation quotes to homeowners; hands the complete dossier to the owner.
  - **Anti-Drift Persona Shield & Danish Legal Rules:** Stays in character against tester/trick prompts; refuses undeclared cash work (*sort arbejde*); flags pre-1990 asbestos/eternit roofs for authorized contractors; immediate 112 instruction for gas leaks/fire.
  - **Live SIP Call Transfer:** `transfer_call_to_owner` uses `forward_sip_call` (`agent-worker/services/phone.py`) on real SIP calls and falls back truthfully to urgent owner escalation/callback on WebRTC or failure (`agent-worker/services/notifications.py`).
  - **Tools:** `check_availability_and_pricing`, `update_pipeline_stage`, `record_project_estimate`, `send_photo_upload_link`, `request_inspection`, `transfer_call_to_owner`, `trigger_dire_escalation`.
- **Owner Voice Copilot Agent:** `agent-worker/agents/owner_copilot_agent.py` (for `role` in `owner` / `owner_consult` / `owner_merged`).
- **Voice DB & Utilities:** `agent-worker/services/db.py`, `agent-worker/services/dawa.py`, `agent-worker/services/client_config.py`, `agent-worker/config.py`, `agent-worker/scripts/setup_livekit_sip.py`, `agent-worker/scripts/apply_client_config.py`.
- **Web Telephony & LiveKit Routes:**
  - `web/src/app/api/livekit/token/route.ts` & `web/src/app/api/livekit/abandon/route.ts` (`web/src/lib/livekit/attempt.ts`, `policy.ts`, `sip.ts`)
  - `web/src/app/api/recordings/[callId]/route.ts` (`web/src/lib/recordings.ts`)
  - `web/src/app/api/telephony/{dispatch,numbers,provision,sessions,sms,sound,transfer}/route.ts` (`web/src/lib/db/telephony.ts`, `web/src/lib/sms.ts`, `web/src/lib/telephony-architecture.ts`)
  - Note: `web/src/app/api/telephony/sms/route.ts` currently uses an in-memory `SMS_STORE` simulator (no live carrier wired yet; GatewayAPI is the recommended Danish carrier for production).

### C. Deployable Website Companion Widget, Customer Chat & Shared Call Memory
- **Shared Memory Architecture:** Both voice (`agent-worker/services/db.py`) and chat (`web/src/lib/db/chat.ts`) read/write `public.contacts.shared_memory_summary` and `public.messages` (across `voice_inbound`, `voice_instant_webrtc`, `web_chat`).
- **Drop-In Website Widget (`web/public/widget.js`):**
  - **Primary Mode (`data-tenant="<slug>"`):** Paste `<script src="https://your-domain/widget.js" data-tenant="client-slug" defer></script>` on WordPress, Wix, Webflow, Shopify, or HTML. Shows a floating chat button + dismissible companion greeting pill and opens an iframe to `/embed/[slug]`.
  - **Legacy Mode (`data-contact="<UUID>"` or `data-mode="call"`):** Backward-compatible browser-call embed pointing to `/call/[contactId]?embed=1`.
  - Agency copy-paste embed UI: `web/src/app/(agency)/agency/clients/[id]/PromptEditor.tsx` (**Share & embed** tab).
- **Embedded Companion UI:** `web/src/app/embed/[slug]/page.tsx` + `web/src/app/embed/[slug]/EmbedChatClient.tsx`
  - Opens warmly as the visitor's AI companion (zero forced lead form).
  - After engagement, politely asks permission where to continue (**Stay on website** / **Continue on SMS** / **Messenger**).
  - Stores isolated `visitorId` per tenant slug in `localStorage`.
- **Widget Backend & Phone-to-Call Memory Bridge:** `web/src/app/api/widget/[slug]/route.ts` + `resolvePublicVisitorContactRecord` in `web/src/lib/db/trusted-records.ts`
  - Automatically extracts any Danish/E.164 phone number entered in the SMS box OR typed naturally in chat, normalizes to `+45...`, and matches the existing `contacts` row by `(tenant_id, phone_number)`.
  - Calls → Website and Website → Calls share full memory server-side without ever dumping raw unverified call transcripts onto the public widget screen.
- **Scoped Customer Chat:** `web/src/app/chat/[contactId]/page.tsx`, `web/src/app/chat/[contactId]/ChatClient.tsx`, `web/src/app/api/chat/[contactId]/route.ts`, `web/src/lib/ai/customer-chat.ts` (shifted to **Owner-Only Quotation Workflow** — qualifies scope, address, photos, budget, site visit, and hands off to owner).
- **Universal External Platform Webhook (SMS, Facebook Messenger, Instagram DM, WhatsApp, n8n/Make):**
  - `POST /api/v1/agency/webhook` (`web/src/app/api/v1/agency/webhook/route.ts`, `web/src/lib/webhooks/inbound-contract.ts`, `web/src/lib/webhooks/inbound-dispatch.ts`, `web/src/lib/webhooks/inbound-auth.ts`, `web/src/lib/webhooks/inbound-keys.ts`).
  - Action `inbound_customer_message` accepts `{ tenantId, platform, senderPhone?, externalUserId?, senderName?, message, language? }`, resolves the shared contact by phone/external ID, runs `generateChatTurn` with shared call memory, persists messages/memory, and returns `{ contactId, reply, intent, linkedToCallMemory }`.

### D. Owner-Only Quotation System, Material Recommendations & Legal Compliance
- **OK25 Enterprise Unit-Economics Engine:**
  - TypeScript: `web/src/lib/quotes/unit-economics-engine.ts` (`tryCalculateTenantUnitEconomics`, `web/src/contracts/unit-economics.ts`)
  - Python parity: `agent-worker/agents/unit_economics.py`
  - Legacy catalog fallback: `web/src/lib/estimation.ts` & `agent-worker/agents/estimation.py`
  - Computes BOM materials + waste factor + material markup, OK25 loaded labor hours, service van/fleet dispatch & km, subcontractors, overhead, target gross margin, 25% Danish VAT (applied once), duration/curing days, and hidden-risk contingency.
  - **DAWA Danish Address Lookup:** `web/src/lib/quotes/dawa-address.ts` & `agent-worker/services/dawa.py` (auto-resolves municipality, floor number, and apartment/villa building type).
  - **Cost Document Ingestion:** `web/src/lib/quotes/cost-document-ingestion.ts`, `web/src/app/api/tenants/[tenantId]/cost-documents/route.ts`, `web/src/components/portal/CostLedgerPanel.tsx`.
- **3-Tier Danish Material Recommendations (`web/src/lib/quotes/material-recommendations.ts`):**
  - Trade-aware **Budget / Standard (Recommended) / Premium** packages (Bathroom/Wetroom, VVS/Plumbing, Painting, Roofing, Kitchen/Flooring/Carpentry, Electrical, General) with real Danish brands (Grohe, Hansgrohe, Geberit, Unidrain, Lip/Alfix, Vola, Danfoss, Grundfos, Flügger, Jotun, Monier, Icopal, Rockwool, Tarkett/Junckers, Rationel/Velfac, LK Fuga, Zaptec/Easee).
  - Public payloads strip `contractorTip*` and internal COGS/margins; contractor breakdowns include upsell & Danish compliance tips.
- **Danish Legal Quote Compliance & Formal Offers (`web/src/lib/quotes/quote-compliance.ts`):**
  - **Skabelon A:** Non-binding AI indication with explicit `aftalelovens § 9, 2. og 3. pkt.` waiver and single 25% VAT.
  - **Formal Written Offers (`/offer/[token]`):** `web/src/app/offer/[token]/page.tsx`, `web/src/app/api/quotes/offers/route.ts`, `web/src/app/api/quotes/offers/[token]/route.ts`, `web/src/lib/quotes/offer-tokens.ts`. Enforces contractor review + publish before acceptance, exact CTA label (`Godkend tilbud med betalingspligt`), immutable SHA-256 snapshot + PDF-1.4 artifact, 14-day withdrawal rules (`Forbrugeraftaleloven §§ 18–19, § 25`), +15% overrun alert (`AB-Forbruger § 24, stk. 2`), and active Danish complaint boards (*Byggeriets Ankenævn* / *Ankenævnet for Tekniske Installationer* — never closed *Håndværkets Ankenævn*).
- **Contractor Quote Explainer & Self-Learning Lessons:**
  - `web/src/lib/quotes/quote-explainer.ts` (`buildContractorQuoteExplanation` — full COGS, margin, line items, learned lessons, and 3-tier material upsell guide).
  - `web/src/app/api/tenants/[tenantId]/quote-lessons/route.ts` + `public.quote_pricing_lessons` (migration `0033`).
  - `web/src/lib/quotes/quote-assistant.ts`, `web/src/app/api/quote/estimate/route.ts`.

### E. Contractor Portal AI Copilot, Owner Quote Builder, Knowledge Book & Live Web Research
- **Portal Chat & Uploads:**
  - `web/src/app/(client)/portal/chat/page.tsx`, `web/src/app/api/portal/chat/route.ts`, `web/src/app/api/portal/chat/upload/route.ts`, `web/src/components/portal/ClientDirectChatPanel.tsx` (includes dead-signal offline queue + retry), `web/src/components/portal/AiCopilotBar.tsx`.
  - `web/src/lib/copilot/context.ts`, `web/src/lib/copilot/engine.ts`, `web/src/lib/copilot/tenant-actions.ts`.
- **What the Contractor's AI Can Execute (`web/src/lib/copilot/tenant-actions.ts`, RLS `withUser`):**
  1. **Hard Agency Boundary Refusal:** Blocks any attempt to read agency data, other tenants, or operator prompts.
  2. **AI-First Routine Controls (1-Time Outcome Confirmation):** Holiday/fully-booked broadcast notice, pause/resume `ai_auto_reply_default`, and owner verbal booking calendar blocks (`insertBooking` into `public.calendar_bookings`). Includes hybrid 7-tool Zod LLM router (`routeMessyContractorIntentWithLlm`).
  3. **Owner-Only Post-Site-Visit Quote Builder (`owner_quote_builder`):** Triggered by *"Build a quote for [Name]: [scope/m2/finish]"* — pulls lead dossier, runs `tryCalculateTenantUnitEconomics`, outputs full private cost/margin math + 3-tier material recommendations + `/portal/leads/[id]` link.
  4. **Quote Explanation & Pricing Lessons:** *"Explain the price for [Name]"*, *"Learn from mistake on [id]: ..."*, *"Show pricing lessons"*.
  5. **Live Internet Research + AI Reasoning + Save to Knowledge (`web/src/lib/ai/web-research.ts`):**
     - SSRF-hardened (HTTPS-only, blocks localhost/private/link-local hosts).
     - Supports `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `GEMINI_API_KEY` (Google Search grounding), and direct public `https://` URL reading; fails closed honestly when unconfigured.
     - Saves verified findings + source URLs into `public.knowledge_items` (`category = 'researched_resource'`) via auto-save or 1-tap `"Confirm"`, immediately powering Voice AI, Website Chat, and Quotes.
  6. **Contractor Self-Onboarding Interview (6-step guided capture):** Captures hourly rate, callout fee, service area, hours, guarantee scheme, Google Review URL, and uploaded files.
  7. **CRM & File Actions:** Move lead pipeline stage, add/update customer notes, save/edit workspace documents, list workspace files/cost sheets/media/offers.

### F. Multimodal Photo/Video Intake, Privacy, Consent & Reviews
- **Customer Media Upload & EU+ZDR Inspection:**
  - `web/src/app/media/upload/page.tsx`, `web/src/app/api/media/{token,upload,file/[id]}/route.ts`, `web/src/lib/media/{tokens,magic-bytes,privacy-scrub}.ts`, `web/src/lib/ai/video-inspector.ts`, `web/src/lib/ai/inference.ts` (`inferenceEuZdrMultimodalJson` — strict fail-closed EU+ZDR pinning, zero fallback to non-EU hosts).
- **Privacy Retention Purge:** `web/src/app/api/privacy/retention/route.ts` (90-day call/media purge respecting `legal_hold`).
- **Quote Follow-Up Consent & Opt-Out:** `web/src/lib/consent/quote-consent.ts`, `web/src/lib/followup/sequences.ts`, `web/src/app/api/consent/{quote-followup,opt-out}/route.ts`, `web/src/app/api/followup/{sweep,cancel}/route.ts`.
- **Completion-Gated Neutral Google Reviews:**
  - `web/src/app/review/[token]/page.tsx`, `web/src/app/api/review/{token,[token]}/route.ts`, `web/src/lib/review/tokens.ts`.
  - Requires an explicitly completed `service_jobs` row (zero illegal rating gating under *Markedsføringsloven*).
  - Post-submit screen features 1-tap **"Copy my review & open Google"** (`navigator.clipboard.writeText`) + 2-step paste guide + 48px tap target.

### G. Google Meet Participant Demo & BlackHole Dual-Cable Audio Bridge
- **Built-In Audio Bridge UI:** `web/src/app/call/[contactId]/CallClientView.tsx` (NOT `/showcase/[slug]`!).
  - Features: **Audio bridge** button → **Auto-map BlackHole** (`BlackHole 2ch` in, `BlackHole 16ch` out), **Clean bridge mode** (bypasses browser AEC/NS), echo-loop warning, live Inbound Signal meter, and mute/unmute preserving device binding.
- **Verified Mac Drivers:** `/Library/Audio/Plug-Ins/HAL/BlackHole2ch.driver` and `BlackHole16ch.driver` are installed (set both to **48,000 Hz** in Audio MIDI Setup).
- **Exact 3-Window Meet Setup:**
  1. **Safari (Founder Host):** Join Google Meet on personal headset.
  2. **Chrome Window 1 (Visible, 2nd Google Account = AI Participant):** Join same Meet, Noise Cancellation OFF, Meet Speaker = `BlackHole 2ch`, Meet Mic = `BlackHole 16ch`. Mute while pitching.
  3. **Chrome Window 2 (Visible, `/call/[contactId]`):** Audio bridge → Auto-map BlackHole (Mic = `BlackHole 2ch`, Speaker = `BlackHole 16ch`, Clean bridge mode ON). Start call while muted in Meet so the upfront Danish recording-consent greeting finishes silently, then unmute both Chrome windows for live Q&A.
- **Demo Runbook:** `docs/CALL2_DEMO_PLAYBOOK.md` and `web/src/app/showcase/[slug]/page.tsx` (`ShowcaseExperience.tsx`, `web/src/app/api/ai/chat/route.ts`, `web/src/lib/ai/showcase-lead-extractor.ts`).

### H. Agency Command Center, Calendar & Webhooks
- **Agency Slash Commands (`Cmd+K`):** `web/src/components/agency/AgencyCommandCenter.tsx`, `web/src/app/api/agency/command/route.ts`, `web/src/lib/agency/command-engine.ts` (`/new`, `/kb`, `/greeting`, `/prompt`, `/lead`, `/demo`).
- **Calendar & ICS Booking:** `web/src/lib/calendar/{time,slots-server,holds,invites,formatters}.ts`, `web/src/lib/db/calendar.ts`, `web/src/app/api/calendar/{slots,book,ics,invite/[token]}/route.ts`.
- **Outbound Signed Webhooks:** `web/src/lib/webhooks/{dispatcher,events,protocol}.ts`, `web/src/app/api/agency/webhooks/test/route.ts`, `web/src/components/webhooks/WebhookManager.tsx`.

---

## 4. Database Schema & Migrations (`db/migrations/`)

Ordered additive PostgreSQL migrations (`0001`–`0033`):
- `0001`–`0006`: Baseline multi-tenant schema (`tenants`, `users`, `tenant_memberships`, `contacts`, `messages`, `call_logs`, `knowledge_items`, `tenant_agent_config`), contact identity, knowledge priority, call recordings, Danish seeds.
- `0007`–`0011`: `project_estimates`, `inspection_requests`, SIP inbound DID routing, unique normalized contact phone, AI brain & `conversation_escalations`.
- `0012`–`0015`: Agency control plane, **public-contact RLS (`app.public_contact_id`)**, recording path guard, credential & tenant column isolation.
- `0016`–`0021`: Webhooks & subaccounts, phone normalization parity, `calendar_bookings` & holds, `agency_client_messages`, universal inbound gateway (`webhook_api_keys`, `webhook_inbound_receipts`), client feature provisioning.
- `0022`–`0026`: `contact_media`, `google_reviews`, commercial polish, contact workflows, `telephony_numbers` & `call_transfers`.
- `0027`–`0029`: Enterprise unit-economics tables (`tenant_economic_profiles`, `supplier_materials`, `labor_roles`, `fleet_cost_profiles`, `subcontractor_rates`, `trade_job_templates`, `quote_calculations`, `tenant_cost_documents`), fail-closed `marketing_consent_grants` / `marketing_consent_revocations` / `followup_sequences` (`schedule_quote_followups`, `claim_due_followups`), `contractor_quotes`, `quote_overrun_alerts`, `service_jobs`, and `purge_expired_privacy_records`.
- `0030`–`0033`: Bug audit hardening, pricing calibration, room-refresh templates, and `quote_pricing_lessons`.

SQL verification probes live in `db/tests/` (`rls_probe.sql`, `quote_consent_probe.sql`, `recording_probe.sql`, `agency_control_probe.sql`, `contact_workflow_probe.sql`, `create_probe.sql`, `stage_enum_probe.sql`).

---

## 5. Environment Variables & Production Readiness Checklist

Validated strictly by `web/src/lib/env.ts` and `agent-worker/config.py`:

| Variable | Where | Status / Purpose |
| --- | --- | --- |
| `DATABASE_URL` / `DATABASE_ADMIN_URL` | `web/.env.local`, `agent-worker/.env` | Required. `omni_app` RLS user vs. DB owner (`adminSql`). |
| `SESSION_SECRET` | Both | Required (32+ chars, non-placeholder). Signs sessions, magic links, media/offer/review tokens. |
| `NEXT_PUBLIC_APP_URL` | `web/.env.local` | Must be real HTTPS domain in production (magic links, PWA, widget, upload links). |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `NEXT_PUBLIC_LIVEKIT_URL` / `LIVEKIT_URL` | Both | Required for voice calls, LiveKit Inference LLM, and browser simulator. |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | `agent-worker/.env` | Currently active Danish STT/TTS provider. |
| `GOOGLE_APPLICATION_CREDENTIALS` | `agent-worker/.env` | Optional — needed to activate Google Cloud Chirp 3 HD TTS voices. |
| `GEMINI_API_KEY` or `TAVILY_API_KEY` or `BRAVE_SEARCH_API_KEY` | `web/.env.local` | Optional — add **any one** to enable live keyword web search in contractor AI (`https://` direct URL reading works without keys). |
| `AI_INSPECTION_EU_*` & `AI_INSPECTION_ZDR_*` | `web/.env.local` | Optional — required to enable EU+ZDR AI vision analysis on customer photos/videos (fails closed when unset). |
| `N8N_ESCALATION_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `META_APP_SECRET` | `web/.env.local` | Optional — external escalation delivery and Meta webhook signature verification. |

---

## 6. Test Suites & Verification Commands

- **Web TypeScript + 37 Test Files (`web/test/*.test.ts`):**
  ```bash
  cd "/Users/gaganrajput11/the final form/web" && npx tsc --noEmit && npm test
  ```
- **Python Voice Worker (`agent-worker/tests/test_*.py`, 24 test files):**
  ```bash
  cd "/Users/gaganrajput11/the final form/agent-worker" && .venv/bin/pytest -q
  ```
- **Static Invariant Quick Check:**
  - Verify `adminSql` appears in strictly 10 files in `web/src/`.
  - Verify `web/src/lib/db/trusted-records.ts` has strictly 2 `adminSql.begin` calls.
  - Verify zero raw `#...` hex codes in themed TSX files (`web/test/design-system.test.ts`).

---

## 7. Latest Commits & Active Uncommitted Work (Verified on Disk)

- **Commit `e94c62d` — Persistent Owner Knowledge Book, Autonomous Web Research & Compliance Checks:**
  - `web/src/lib/copilot/tenant-actions.ts`: Added `parseOwnerBookInstruction`, `matchTradeTemplateForContext`, `looksLikeOutOfTheBlueResearchQuestion`, Knowledge Book writer (`3d`: *"Use this / Remember this / Always..."*), Knowledge Book reader/forgetter (`3e`), and autonomous out-of-the-blue web research (`4b` when a live search key is configured).
  - `agent-worker/services/db.py` & `web/src/lib/db/chat.ts`: Wired Knowledge Book entries so voice calls and website/customer chat both inherit the owner's saved permanent rules.
  - Covered by tests in `web/test/copilot-chat.test.ts`.
- **Commit `3e17949` — Decluttered Daily Portal UI & Unified AI Entry:**
  - `web/src/app/(client)/portal/layout.tsx`, `web/src/app/(client)/portal/page.tsx`, `web/src/app/(client)/portal/settings/page.tsx`: Simplified daily contractor navigation, tucked manual settings behind the gear icon, and unified AI entry.
  - `web/src/app/(agency)/agency/layout.tsx`: Removed the simulated workforce tab from agency navigation.
- **Currently Modified (Uncommitted) Files on Disk:**
  - `web/src/app/(client)/portal/leads/page.tsx`
  - `web/src/app/globals.css`
  - `web/src/app/showcase/[slug]/page.tsx`
  - `web/src/components/portal/CallerDirectory.tsx`
  - `web/src/components/portal/ClientDirectChatPanel.tsx`
  - `web/src/components/showcase/ShowcaseExperience.tsx`
  - *(Note: `document.md` itself is newly created and untracked — commit it alongside your next push if you want it versioned in git.)*
