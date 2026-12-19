# Handoff Blueprint: 24/7 Prospect Sales Assistant (Hook-to-Close & Pre-Emptive Objection Engine)

**Prepared for:** ChatGPT Execution  
**Repository:** `/Users/gaganrajput11/the final form`  
**Status:** Specification & Architecture Handoff (Zero code edited — ready for ChatGPT implementation)

---

## 1. Executive & Technical Summary (For ChatGPT Execution)

### Current Codebase State (Verified)
- **Live Sales Playbook:** `web/src/lib/showcase/owner-assistant-playbook.md`
  - Calm Danish ("du") colleague persona; answers questions first; weaves in 3 setup questions (`jobs`, `area`, `preVisit`); offers tailored live test call (`offerTailoredTest`), ROI time-savings card (`showEstimateCard` + `estimatePrefill`), and human handoff (`offerHandoff`).
  - **Current Gap #1 (Outdated Pricing):** Still hardcodes `7.500 kr. om måneden` in BOTH `owner-assistant-playbook.md` (line 32) and `web/src/app/api/showcases/owner-assistant/route.ts` (line 151), while legacy `owner-assistant-engine.ts` hardcodes `STANDARD_PRICE_DKK = 8500` / `HARD_FLOOR_PRICE_DKK = 7500`.
  - **Current Gap #2 (Passive Objection Handling):** Waits for the prospect to ask about fears/objections instead of proactively surfacing and neutralizing the exact deal-killers that cause silent ghosting in an async (no-call) funnel.
  - **Current Gap #3 (No Near-Close Support Video Trigger):** Has no schema field or UI card to automatically drop the founder's short human support / emergency-fix video when the prospect reaches near-close intent.
  - **Current Gap #4 (No Async Offer / Checkout Card or Framework Learning Log):** Only renders a callback/email handoff form (`POST /api/showcases/pricing-review`) instead of a clean 2-tier self-serve offer card + structured objection/drop-off analytics log.
- **API Route:** `web/src/app/api/showcases/owner-assistant/route.ts`
  - Uses Zod `replySchema` + `inferenceJson()` + `updateProspectSessionStateRecord()`.
- **Frontend UI:** `web/src/components/showcase/ProspectJourneyAssistant.tsx`
  - Renders `CallPanel` (voice test), editorial chat log, `CHAT_STARTER_PROMPTS`, tappable `options`, inline tailored test call card, `ProspectEstimateCard`, and `showHandoffForm`.

### New JSON Response Schema Additions for ChatGPT (`route.ts` + `ProspectJourneyAssistant.tsx`)
Extend `replySchema` in `web/src/app/api/showcases/owner-assistant/route.ts` with these 4 structured fields:
- `proactiveObjectionId`: `enum | null` — tracks which deal-killer objection was proactively raised (`"ai_mistake_support"`, `"keep_phone_number"`, `"quote_margin_safety"`, `"setup_effort"`, `"customer_ai_reaction"`, `"enough_calls_gbp"`, `"gdpr_legal"`, `"lock_in_risk"`) so it is never repeated twice.
- `triggerSupportVideo`: `boolean` — set `true` once when the prospect shows near-close intent (completed tailored test, asked about price/onboarding, or used ROI calculator) to render the inline human support & emergency-fix video card right inside the chat.
- `teamSizeTier`: `"small_2_8" | "large_10_plus" | null` — detected from conversation or company profile to show the matching pricing tier.
- `showOfferCard`: `boolean` — renders the clean 2-option offer card (Month-to-Month vs. 3-Month Upfront + Google Business Profile bundle) with 1-tap activation/invoice request + optional direct SMS/WhatsApp button for skeptics.

### Non-Negotiable Sales & Tone Invariants
- **Zero Hype, Zero Pushiness:** Danish tradespeople have a sharp BS-detector. Stay calm, practical, honest, and peer-to-peer ("du").
- **Manual-Cost Anchor ONLY (Never Tech Jargon):** Always anchor pricing against a full-time Danish office hire (~30.000–40.000 kr./md. / \$4,500–\$6,000/mo) or losing 1 renovation job to a missed call—NEVER mention "APIs", "API breakage", or "stitching SaaS tools together".
- **Truthful Boundaries:** Never promise guaranteed #1 Google rankings, automatic Google publication without review, or legally binding fixed quotes from photos alone.

---

## 2. First-Message Hook Architecture (Hooked From Message #1)

### Entry Context
The prospect just received a **hyper-personalized email** (or a **cold-call drop**) with a custom video showing *their* Danish business and clicked into `/showcase/[slug]`.

### Why Generic Openers Kill Conversions
A generic *"Hej, hvordan kan jeg hjælpe dig?"* wastes the curiosity built by the custom video. Message #1 must immediately prove this workspace was built specifically for `{companyName}` and invite a zero-effort 1-tap action.

### Message #1 Hook Blueprint (Danish + English)
- **Hook Headline (Personalized from `websiteFacts`):**
  - **DA:** *"Velkommen, {companyName} — jeg har allerede læst jeres hjemmeside og gjort en dansk AI-receptionist klar til jeres opgaver. Hvad vil du teste eller udfordre først?"*
  - **EN:** *"Welcome, {companyName} — I've already read your website and prepped a Danish AI receptionist for your services. What do you want to test or challenge first?"*
- **3 Irresistible 1-Tap Starter Chips (Replacing generic FAQs):**
  1. **DA:** *"Hvad hvis AI'en siger noget mærkeligt til en kunde?"* / **EN:** *"What if the AI says something weird to my customer?"* (Immediately hooks their #1 unspoken fear!)
  2. **DA:** *"Tilpas den til vores opgaver & område (2 min)"* / **EN:** *"Tailor it to our jobs & area (2 min)"*
  3. **DA:** *"Hvad koster det — og kan det betale sig?"* / **EN:** *"What does it cost — and does it pay off?"*

### Conversational 2-Minute Setup → Instant Proof Loop
Hooked on Message #1 → Answer their exact question immediately → Smoothly weave ONE unanswered setup question (`jobs` → `area` → `preVisit`) with 2–3 tappable chips → All 3 confirmed → Inline **Tailored Live Test Call** appears inside chat (`offerTailoredTest: true`) → Prospect tests their own rules live and hears the proof with their own ears.

---

## 3. Pre-Emptive Objection Engine (Neutralizing Deal-Killers BEFORE They Ghost)

### Core Principle
In an async (no-sales-call) funnel, skeptical contractors rarely argue—they quietly close the browser tab. Therefore, once a prospect is engaged (after 2–3 turns or right after testing the voice), the assistant must **proactively bring up the #1 unspoken fear** before presenting the final close.

### Proactive Lead-In Pattern
- **DA:** *"Inden vi kigger på næste skridt, er der ét spørgsmål næsten alle håndværkere tænker på — men sjældent spørger højt om: Hvad sker der, hvis AI'en siger noget mærkeligt til en kunde, og du ikke kan få fat i nogen?"*
- **EN:** *"Before we look at next steps, there's one question almost every contractor thinks about — even if they don't ask it out loud: What happens if the AI says something weird to a customer and you can't reach anyone?"*

### Top 8 Deal-Killer Objection Matrix (Danish & English)

1. **AI Mistake & Unreachable Support (`ai_mistake_support`) — #1 PRIORITY**
   - *Fear:* "What if the AI embarrasses me in front of a Danish customer and nobody helps?"
   - *Answer:* Strict rules + owner approves every formal quote + 1-tap AI ON/OFF toggle in your phone app anytime. Plus, if anything ever glitches, you message us directly and our full technical team jumps on it immediately. *(Triggers Near-Close Human Support Video!)*

2. **Losing Their +45 Phone Number (`keep_phone_number`)**
   - *Fear:* "Do I have to change my business number or switch carriers?"
   - *Answer:* You keep your exact +45 number. We use standard conditional call forwarding so calls only go to the AI when you're busy, unanswered, or after 16:00. Turn it off anytime.

3. **Wrong Quotes Ruining Margins (`quote_margin_safety`)**
   - *Fear:* "Will AI guess cheap prices from photos and lock me into losing money?"
   - *Answer:* Never. Stage 1 only gives a non-binding Danish *Overslag* (with *aftalelovens § 9* waiver) to filter tire-kickers. Real quotes use *your* rates + post-visit voice notes, and **nothing is ever sent without your approval**.

4. **Complicated Setup / Entering 100 Prices (`setup_effort`)**
   - *Fear:* "I'm on a job site 7–16, I don't have time to configure software."
   - *Answer:* Day 1 takes 3 minutes using Danish trade averages. Any change later—hours, rules, prices—you just say or text it to your assistant like messaging a colleague. Our team handles setup.

5. **Homeowners Hating AI (`customer_ai_reaction`)**
   - *Fear:* "Won't my Danish customers hang up on a robot?"
   - *Answer:* Homeowners hate voicemail and waiting 3 days for a callback—not getting an instant, polite Danish answer in 2 seconds at 19:30. And you just heard how natural it sounds.

6. **Not Enough Calls to Pay for It (`enough_calls_gbp`)**
   - *Fear:* "What if my phone isn't ringing enough to justify the monthly cost?"
   - *Answer:* That's why our 3-month bundle includes **Google Business Profile management + automated Google review requests + before/after job photo posting**. Finished jobs automatically feed Google Maps so more local calls come in.

7. **GDPR & Danish Legal Compliance (`gdpr_legal`)**
   - *Fear:* "Is recording calls and sending AI quotes legal in Denmark?"
   - *Answer:* Built specifically for Danish B2B trades: EU AI Act disclosure, Datatilsynet DTMF recording choice, private tenant workspace, Skabelon A non-binding indications, 25% moms, and 14-day withdrawal tracking.

8. **Getting Stuck in a Bad Contract (`lock_in_risk`)**
   - *Fear:* "What if I pay and realize it's not for me?"
   - *Answer:* Monthly plan has **zero lock-in — cancel anytime**. Your maximum risk is one month (less than a single day of labor). The 3-month upfront option is completely optional and only exists to cover the 90-day Google Business Profile ranking window while saving you money.

---

## 4. Async Closing Flow & Near-Close Support Video Trigger

### End-to-End Hook-to-Close Plain-Text Flow
Personalized Video Email / Cold-Call Drop
↓
Message #1 Personalized Hook (references their real website + top fear chip)
↓
Live Voice Test + 2-Minute Conversational Setup (3 rules saved → tailored test call)
↓
ROI & Manual-Cost Anchor (`ProspectEstimateCard` comparing against 30.000–40.000 kr./md. office hire or 1 missed job)
↓
Proactive Safety Objection (*"What if the AI says something weird?"*)
↓
**Near-Close Human Support Video Drop (`triggerSupportVideo: true`)**
- Auto-triggers when ANY of these signals fire: (a) completed tailored test call, (b) asked about pricing/onboarding, (c) interacted with ROI card, or (d) raised `ai_mistake_support` / `lock_in_risk`.
- Renders a clean inline 30–60s face-on-camera founder video right in chat: *"Hey, it's Gagan — I'm the real person behind this. Whenever you need a tweak or if anything ever breaks, message us directly and our full technical team fixes it on priority. You're never stuck with a bot."*
↓
**2-Tier Pricing & 3-Month GBP Bundle Card (`showOfferCard: true`)**
↓
1-Tap Self-Serve Activation / Invoice Confirmation (Zero sales call required + optional direct SMS/WhatsApp safety-net button for skeptics)

### Exact Pricing & Offer Structure (Replace Legacy 7.500 / 8.500 kr. Pricing)

**Tier 1 — Small & Mid Crews (2–8 employees)**
- **Option A (Zero-Friction Monthly):** **\$450/mo (~3.000 kr./md. ekskl. moms)** — Full AI Receptionist + Stage 1/2 Quoting + Automated Review Requests. Cancel anytime, zero lock-in.
- **Option B (Recommended — 3-Month Upfront + GBP Bundle):** **\$1,200 upfront for 3 months (~8.500 kr. ekskl. moms)** — Saves \$150 (drops effective rate to \$400/mo) AND includes **full Google Business Profile management + automated before/after photo & review loop**.
  - *Explicit honest reason stated by assistant:* Local Google Business Profile rankings genuinely need a minimum of 90 days of steady reviews and job photos to move—so we only touch GBP on the 3-month bundle.
  - *Month-4 Rollover Transparency:* After Month 3, continues month-to-month at \$450/mo (3.000 kr./md.) with GBP included, cancel anytime.

**Tier 2 — Established Multi-Crew Firms (10+ employees)**
- **Option A (Monthly):** **\$800/mo (~5.500 kr./md. ekskl. moms)** — Multi-crew call routing, higher volume, AI Receptionist + Quoting + Automated Reviews, cancel anytime.
- **Option B (Recommended — 3-Month Upfront + GBP Bundle):** **\$2,100 upfront for 3 months (~14.500 kr. ekskl. moms)** — Saves \$300 AND includes full Google Business Profile management + priority technical support.

---

## 5. Framework Learning & Continuous Optimization Loop

To make the sales assistant measurably sharper every 20–30 prospects, ChatGPT should add lightweight structured telemetry on each prospect session (`prospect_sessions` / `updateProspectSessionStateRecord`):
- **Fields to Log Automatically per Session:**
  - `hook_chip_clicked` (which Message #1 chip worked best)
  - `setup_steps_completed` (0–3) & `tailored_test_completed` (boolean)
  - `objections_triggered` (array of objection IDs asked by user or raised proactively)
  - `support_video_shown` & `support_video_watched_pct` (0–100%)
  - `pricing_tier_shown` (`small_2_8` | `large_10_plus`) & `offer_selected` (`monthly` | `3mo_gbp_bundle` | `handoff_sms` | `none`)
  - `drop_off_turn_index` & `last_assistant_message_type`
- **Weekly Review Loop (Every 20–30 Prospects):**
  - Export top 3 drop-off turns and top 3 repeated objections → promote winning rebuttals into `owner-assistant-playbook.md` → retire weak chips.

---

## 6. ChatGPT Implementation Checklist & Verification Gates

### Exact Files for ChatGPT to Update
1. **`web/src/lib/showcase/owner-assistant-playbook.md`**
   - Replace the old `7.500 kr. om måneden` rule with the 2-tier pricing & 3-month GBP upfront bundle (3.000 kr./md. vs. 8.500 kr. for 3 months for 2–8 staff; 5.500 kr./md. vs. 14.500 kr. for 3 months for 10+ staff — all *ekskl. moms*).
   - Add the **Top 8 Pre-Emptive Objection Matrix** and the exact rule to proactively raise `ai_mistake_support` before closing.
   - Add the **Near-Close Support Video** trigger rules (`triggerSupportVideo: true`) and **Manual-Cost Anchor** rules (banning "API breakage" jargon).
2. **`web/src/app/api/showcases/owner-assistant/route.ts`**
   - Remove the hardcoded `7.500 kr. om måneden` instruction on line 151.
   - Extend `replySchema` with `proactiveObjectionId`, `triggerSupportVideo`, `teamSizeTier`, and `showOfferCard`.
   - Persist objection/video/offer telemetry via `updateProspectSessionStateRecord`.
3. **`web/src/lib/showcase/owner-assistant-engine.ts`**
   - Align `STANDARD_PRICE_DKK` / `HARD_FLOOR_PRICE_DKK` constants and fallback FAQ responses with the new pricing and 3-month GBP bundle so no legacy file contradicts the live playbook.
4. **`web/src/components/showcase/ProspectJourneyAssistant.tsx`**
   - Upgrade Message #1 greeting & `CHAT_STARTER_PROMPTS` to the personalized Hook Architecture.
   - Add an inline **Human Support Video Card** rendered when `triggerSupportVideo === true` (with video player + play/watch tracking).
   - Add an inline **2-Option Offer Card** rendered when `showOfferCard === true` (Monthly vs. 3-Month GBP Bundle + 1-tap activation/invoice submit + optional direct SMS/WhatsApp safety-net button).
   - Keep all UI tokens compliant with repo design rules (zero raw hex, zero `transition-all`, zero `Sparkles`, 44px touch targets).

### Verification Gates (Must Pass Before Shipping)
- **Typecheck & Build:** `npx tsc --noEmit` passes with zero errors in `web/`.
- **Pricing Consistency Check:** `grep` confirms zero remaining `7.500` or `8.500` legacy monthly pricing strings in `owner-assistant-playbook.md`, `route.ts`, or `owner-assistant-engine.ts`.
- **Behavioral Scenarios:** Test 4 full conversations in Danish & English:
  1. First-message fear click (*"Hvad hvis AI'en siger noget mærkeligt?"*) → calm safety answer + support video trigger.
  2. Full 3-question setup → tailored live test call → proactive safety objection → support video → 2–8 staff offer card (3.000 kr./md. vs. 8.500 kr. 3-mo GBP).
  3. 10+ employee firm → automatically selects Tier 2 (5.500 kr./md. vs. 14.500 kr. 3-mo GBP).
  4. Skeptic who declines setup (*"bare spørgsmål"*) → respects immediately (`setupDeclined: true`), answers questions cleanly, offers direct SMS/WhatsApp safety net without nagging.
