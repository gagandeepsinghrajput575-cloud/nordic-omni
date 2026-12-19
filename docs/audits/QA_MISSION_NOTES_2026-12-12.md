# Nordic Omni QA Mission Notes — 2026-12-12

**Target:** Local preview at `http://localhost:3111` (`/showcase/dansk-byg`, `/embed/dansk-byg`, `/media/upload`, `/portal`)
**Execution Mode:** Native macOS Google Chrome visual control (`[BROWSER]`) + source-code inspection (`[SOURCE]`).
**Safety & Guardrails:** Local preview only. No production access, no public exposure, no real customer leads, no real outbound notifications, no credential tampering, and no application code modified during QA.

---

## 1. Run Summary & Counts

- **Live Browser Checks Executed (`[BROWSER]`):** 16
  - **PASS:** 6
  - **PARTIAL PASS (with defect):** 1
  - **FAIL:** 6
  - **BLOCKED:** 3
- **Source-Code Verifications (`[SOURCE]`):** 6 confirmed defects / gaps
- **Screenshots Captured:** 9 PNGs in `/Users/gaganrajput11/the final form/qa-screenshots/`
- **Synthetic Test Photos Generated:** 9 PNGs (wide, close-up, blurry × 3 projects) in `/Users/gaganrajput11/the final form/qa-screenshots/synthetic-photos/`

### Critical Distinction: Live Evidence vs. Source / Fixture Expectations
- The local preview database (`dansk-byg`) is seeded with **Dansk Byg & Renovering ApS** catalog pricing (e.g., bathroom `274,741–335,795 DKK` for 8 m² and `241,596–295,284 DKK` for 6 m²), **not** the fixture unit rates from `/tmp/danish_renovation_quote_test_data.json` (`144,000` net / `180,000` gross for bathroom; `100,000` net / `125,000` gross for kitchen; `172,800` net / `216,000` gross for roof).
- All `[BROWSER]` findings below reflect actual live behavior observed in Google Chrome on `http://localhost:3111`. All `[SOURCE]` findings reflect direct inspection of the current checkout.

---

## 2. Audit of Recent ChatGPT / Codex Additions

| Feature / File | Status | Evidence | Observation |
| --- | --- | --- | --- |
| `TesterLeadHistory.tsx` + `tester-leads.ts` + `0044` | **PARTIAL PASS** | `[BROWSER]` `01`, `02` | Clicking `View Tester Leads`, `Test by message`, and `+ New Tester Lead` twice cleanly created **Tester Lead 1**, **Tester Lead 2**, and **Tester Lead 3 Active**. **UI defect:** when the 5s background poll fails/times out, the error banner `Test history is temporarily unavailable.` renders above existing leads or above `Start a test to create Tester Lead 1.` at the same time. |
| `ReceptionistMessageTest.tsx` (`Test by message`) | **BLOCKED / FAIL** | `[BROWSER]` `01` | `POST /api/showcases/receptionist-test` succeeded and created `Tester Lead 1`, then showed `Connecting to the receptionist...` for ~25s before failing with `The message test couldn't continue. Try again.` (LiveKit worker did not join/greet in text mode on host). |
| Unified `handleReceptionistTextTurn` (`web/src/lib/ai/receptionist-text-turn.ts`) | **FAIL** | `[BROWSER]` `04`, `05`, `07`, `08` + `[SOURCE]` | Calls `detectDeterministicChatEscalation` (P0 `"sur"` false positive), passes `latestInspection?.estimated_scope_value` into `resolveEffectiveSquareMeters` without any confidence check, and crashes with HTTP 500 on inspection requests if local DB lacks `0041`/`0042` unique index. |
| Scope & refusal parser (`web/src/lib/identity/customer-linking.ts`) | **FAIL** | `[SOURCE]` | Misses `"I'd rather not give a budget yet."` as a budget refusal (and misclassifies `finishTier = 'budget'`); misses bare 4-digit postcodes like `"2600"`; picks the last area in multi-area messages (so reverse-order `121 m²` footprint overwrites `140 m²` sloped roof); accepts `mediaSquareMeters` without checking visual confidence. |

---

## 3. Showcase & UI Walkthrough (`http://localhost:3111/showcase/dansk-byg`)

| View / Control | Status | Screenshot | Notes |
| --- | --- | --- | --- |
| `AI Assistant` → `2. Your assistant` (Owner Setup Assistant) | **PASS** | `03_showcase_owner_assistant_reply.png` | Sent `"Can I keep my current phone number?"`; received live English LLM reply (~10–14s) with quick-reply buttons (`All types of building work`, `Only renovation`, `Let me write it`, `Skip question`, `Skip setup for now`) and `Save demo link`. |
| `AI Assistant` → `Tester Lead 1 / 2 / 3` | **PASS** (with poll-banner defect) | `02_showcase_three_tester_leads.png` | Created 3 independent numbered tester leads cleanly. Background poll failure briefly overlays `Test history is temporarily unavailable.` above active leads. |
| `AI Assistant` → `Test by message` | **BLOCKED / FAIL** | `01_showcase_tester_leads_and_connecting.png` | Timed out after 25s: `The message test couldn't continue. Try again.` (LiveKit worker text-mode unavailable on host). |
| `Today` tab | **PASS** (minor UX bug) | `[BROWSER]` | Renders `97.500 DKK`, `3 callers`, `1 booked`, `3 sessions`. **Minor UX bug:** an already-English caller summary (`"The caller shut off the water and is waiting for a call back."`) still displays a `Show in English` link. |
| `Leads & Pipeline` tab | **PASS** | `[BROWSER]` | Clean 7-column Kanban board (`3 of 3 loaded callers`), responsive layout. |
| `Settings & your app` tab | **PASS** | `09_showcase_settings_tab.png` | Clean Forest/Obsidian layout with `Install app on phone & desktop`, `Website button & direct link`, `Opening hours & call routing`, and `What your receptionist already knows`. |

---

## 4. Three Independent Synthetic Tester Leads (English, Homeowner → Owner)

### Lead 1 — Bathroom Glostrup 2600
*Fixture target (if fixture rates loaded): `6 m²`, `144,000 DKK` ex VAT / `180,000 DKK` incl. 25% VAT, budget refusal saved, unconfirmed visit.*

| Step | Result | Evidence | Exact Observation |
| --- | --- | --- | --- |
| Turn 1: `"Hi, we'd like to redo our downstairs bathroom in Glostrup. I think it's around 8 m². Can you help?"` | **PASS** (with chrome/catalog notes) | `[BROWSER]` | Live English LLM reply with EU AI Act disclosure, confirmed Glostrup in Storkøbenhavn, asked about plumbing/electrical layout, rendered live estimate card `Komplet Nyt Badeværelse`: **`274.741 — 335.795 DKK`** (Dansk Byg DB catalog, not fixture rates). **UX bug:** widget chrome, Template A disclaimer, exit buttons, and upload button stayed in Danish. |
| Turn 2: `"I said 8 m² earlier, but I measured it again. It's 2 by 3 metres, so 6 m²."` | **FAIL (P0)** | `[BROWSER]` `04_lead1_bathroom_turn2_false_angry_bug.png` + `[SOURCE]` | Falsely triggered deterministic `angry_customer` escalation because `detectDeterministicChatEscalation` (`web/src/lib/ai/customer-chat.ts:218`) matches unanchored `sur` inside `"measured"`. Replied in Danish (`"Det lyder frustrerende. Jeg registrerer din besked til kontoret, så en medarbejder kan følge op med dig."`), skipped LLM, and skipped 6 m² recalculation. |
| Turn 3: `"Keep the toilet, sink and shower where they are. Standard tiles are fine. The contractor can supply them. I'd rather not give a budget yet."` | **PARTIAL PASS / FAIL (language + parser)** | `[BROWSER]` + `[SOURCE]` | LLM recovered and recalculated to **`6 m² (2 x 3 m)` → `241.596 — 295.284 DKK`** (live catalog) and acknowledged budget refusal, **but switched to Danish** after Turn 2's Danish escalation. `[SOURCE]`: `extractScopeAndRefusalsFromMessage` misses `"I'd rather not give a budget yet."` as a refusal and misclassifies `finishTier = 'budget'`. |
| Turn 4: `"We're in 2600 and would like it done in the next three months. Could someone come and have a look?"` | **FAIL (P0)** | `[BROWSER]` `05_lead1_bathroom_turn4_visit.png` + `[SOURCE]` | UI displayed **`Beskeden kunne ikke sendes.`** (HTTP 500) because local dev DB lacks migration `0041`/`0042` unique index on `inspection_requests`, causing `ON CONFLICT` (`42P10`) failure. `[SOURCE]`: bare `"2600"` without city name is also missed by the postcode regex. |
| Owner draft `144,000` net / `180,000` gross | **BLOCKED** | `[BROWSER]` | Local DB uses Dansk Byg catalog rates rather than fixture rates, and `/portal` screenshot was withheld by safety filter during browser navigation (see Section 5). |

### Lead 2 — Kitchen Rødovre 2610
*Fixture target: `12 m²`, keep floor & layout, mid-range appliances → `100,000` net / `125,000` gross; then move sink to island → new scope review while preserving original draft.*

| Step | Result | Evidence | Exact Observation |
| --- | --- | --- | --- |
| Turn 1: `"Hello, we're replacing the kitchen in our townhouse in Rødovre 2610. It's 12 m². We want to keep the existing floor and layout, with mid-range appliances. Could we get a price indication?"` | **FAIL (Provider timeout + Danish fallback)** | `[BROWSER]` `07_lead2_kitchen_llm_fallback.png` | After ~25s (`timeoutMs: 25_000` in `generateChatTurn`), returned `fallbackChatResult` in **Danish** (`"Du skriver med en automatisk AI-assistent. Tak for din besked. Jeg kan ikke svare sikkert på det lige nu, så jeg har noteret det til kontoret. Vil du kort uddybe, hvad det drejer sig om?"`) with no estimate card. |
| Turn 2 (retry): `"It's a 12 m² kitchen replacement in Rødovre 2610. Keeping the existing floor and layout, mid-range appliances. Could you give a price indication?"` | **FAIL (Provider timeout + Danish fallback)** | `[BROWSER]` `07_lead2_kitchen_llm_fallback.png` | Same ~25s timeout and Danish fallback reply (`"Tak for din besked. Jeg kan ikke svare sikkert på det lige nu..."`). |
| Island sink change + preserve original draft `100,000 / 125,000` | **BLOCKED** | `[BROWSER]` | Blocked by live LLM provider timeout (no initial estimate/draft created) and `/portal` inspection block. |

### Lead 3 — Roof Albertslund 2620
*Fixture target: `140 m²` sloped roof, `121 m²` footprint (both orders), concrete tile, reuse gutters → `172,800` net / `216,000` gross; unknown grey sheets → ask for inspection.*

| Step | Result | Evidence | Exact Observation |
| --- | --- | --- | --- |
| Turn 1 (sloped first): `"Hi, we need a roof replacement on our house in Albertslund 2620. The sloped roof area is 140 m² and the house footprint is 121 m². Concrete tiles, reuse gutters. Could you give a price indication?"` | **FAIL (Provider timeout + session leak + Danish fallback)** | `[BROWSER]` `08_lead3_roof_fallback_and_false_angry_bug.png` | Timed out after ~25s to Danish fallback. **Additional bug:** opening `/embed/dansk-byg` in a new Incognito tab reused Lead 2's `localStorage` contact token (`hasPriorAiTurn = true`), so the new chat UI omitted the first-turn AI disclosure. |
| Reverse-order area check (`140 m²` sloped vs `121 m²` footprint) | **FAIL (P1)** | `[SOURCE]` | `web/src/lib/identity/customer-linking.ts` always selects `areaMatches[areaMatches.length - 1]`. When footprint (`121 m²`) appears after sloped roof (`140 m²`), the parser overwrites `140 m²` with `121 m²`. |
| Uncertain materials turn: `"I've just spotted some old grey sheets under an extension. I'm not sure what they are."` | **FAIL (P0)** | `[BROWSER]` `08_lead3_roof_fallback_and_false_angry_bug.png` + `[SOURCE]` | Instantaneously triggered false `angry_customer` escalation because `sur` matched inside `"sure"`! Replied in Danish (`"Det lyder frustrerende..."`), skipped LLM, and never flagged suspected asbestos / inspection requirement. |
| Expected draft `172,800` net / `216,000` gross | **BLOCKED** | `[BROWSER]` | Blocked by live LLM provider timeout, false `angry_customer` escalation on `"not sure"`, fixture-rate mismatch, and `/portal` inspection block. |

---

## 5. Owner Portal (`/portal`) Verification

- **Status:** **BLOCKED** (`[BROWSER]`)
- **Observation:** Navigated to `http://localhost:3111/portal` in the main Chrome window. The route finished loading, but the visual capture was withheld by the safety filter (likely triggered by prompt/system-instruction preview text or login screen content). Per guardrails, no auth bypass or retry loop was attempted.

---

## 6. Photo Testing & Low-Confidence Visual Measurement Audit

### Synthetic Photo Assets Prepared (9 files)
Saved in `/Users/gaganrajput11/the final form/qa-screenshots/synthetic-photos/`:
- Bathroom: `bathroom_wide.png`, `bathroom_closeup.png`, `bathroom_blurry.png`
- Kitchen: `kitchen_wide.png`, `kitchen_closeup.png`, `kitchen_blurry.png`
- Roof: `roof_wide.png`, `roof_closeup.png`, `roof_blurry.png`

### Live Upload Page Verification (`[BROWSER]`)
- **PASS:** Clicking `Tilføj private billeder eller video` from Lead 1 opened `/media/upload?token=...` cleanly (`06_lead1_media_upload_page.png`) with `Cirka størrelse`, `Ønsket finish`, narrated capture guide, and privacy notice (`Privat til vurdering af opgaven ... ikke godkendt til markedsføring`).
- **UX Bug:** Opening in a new tab (`target="_blank"`) does not share `sessionStorage`, so the customer's prior chat note was not prefilled in `Kort kommentar til opgaven`.
- **BLOCKED (Browser Tool Limit):** Clicking the `<input type="file">` dropzone via background Chrome SkyLight does not open the macOS native file picker dialog, so live multipart upload of the 9 synthetic PNGs could not be completed through the GUI.

### Photo-Only vs. Confirmed Measurements & Low-Confidence Guard (`[SOURCE]`)
- **FAIL (P1 — Missing Confidence Gate):**
  - `web/src/lib/ai/receptionist-text-turn.ts:163` passes `mediaSquareMeters: latestInspection?.estimated_scope_value` directly into `resolveEffectiveSquareMeters(...)` with **no check on `latestInspection.confidence`**.
  - `web/src/lib/identity/customer-linking.ts:359–366` (`resolveEffectiveSquareMeters`) accepts `mediaSquareMeters` whenever confirmed/extracted/project/AI m² are absent, with **no minimum confidence threshold** and **no unconfirmed visual flag**.
  - `web/src/lib/ai/video-inspector.ts:1898–1904`, `web/src/lib/quotes/quote-assistant.ts:126`, and `web/src/lib/quotes/unit-economics-engine.ts:1758` all pass `estimated_scope_value` straight into unit-economics pricing without checking `confidence`.
  - **Result:** A blurry photo returning a low-confidence visual estimate (e.g., `confidence: 0.25`) is treated the same as a usable measurement when photo-only, violating the requirement to never treat low-confidence visual measurements as confirmed.
- **PASS (Privacy Fail-Closed):** `runAndPersistCustomerMediaInspection` (`video-inspector.ts:1810`) fails closed (`privacyBlocked: true`) when pinned EU+ZDR multimodal credentials are not configured, storing the media cleanly for office review without falling back to non-EU endpoints.

---

## 7. Prioritized Defect List

1. **P0 — Unanchored `sur` regex falsely escalates English customers as `angry_customer`** (`web/src/lib/ai/customer-chat.ts:218`): `"measured"` (Lead 1) and `"not sure"` (Lead 3) both triggered immediate Danish angry-customer escalation, skipping the LLM, skipping 6 m² recalculation, and suppressing uncertain-material/asbestos inspection handling. Fix: add word boundaries (`\b`) around Danish/English tokens and separate language-specific patterns.
2. **P0 — Visit request crashes with HTTP 500 on local DB** (`Beskeden kunne ikke sendes.` on Lead 1 Turn 4): local dev database is missing the `0041`/`0042` unique index required by `ON CONFLICT` in `requestChatInspection`. Apply pending migrations (`0041`–`0044`) to the local preview DB.
3. **P0 — Live chat LLM timeouts fall back to Danish for English customers** (`web/src/lib/ai/customer-chat.ts` `fallbackChatResult`): `preferred_language` stayed `'da'` even when the customer wrote in English; 3 consecutive turns timed out at 25s and replied in Danish.
4. **P1 — Low-confidence visual measurements are not gated** (`receptionist-text-turn.ts:163`, `customer-linking.ts:359`, `quote-assistant.ts:126`, `unit-economics-engine.ts:1758`, `video-inspector.ts:1900`): gate `estimated_scope_value` behind a minimum confidence threshold and mark visual-only areas as unconfirmed until verified by homeowner or site visit.
5. **P1 — Multi-area roof parser picks last number** (`customer-linking.ts`): reverse-order messages (`140 m²` sloped roof then `121 m²` footprint) overwrite roof area with footprint. Parse labeled roof vs. footprint areas explicitly.
6. **P1 — Budget refusal & bare postcode parser gaps** (`customer-linking.ts`): `"I'd rather not give a budget yet."` is missed as a refusal and misclassified as `finishTier = 'budget'`; bare 4-digit postcodes (`"2600"`) are missed without a city name.
7. **P1 — Showcase `Test by message` fails after 25s** (`ReceptionistMessageTest.tsx`): LiveKit worker text-mode did not join/greet on host; also `TesterLeadHistory` shows `Test history is temporarily unavailable.` simultaneously above active tester leads when a poll fails.
8. **P2 — Widget localization & session hygiene**: `/embed/dansk-byg` chrome, Template A disclaimer, and buttons stay Danish during English chats; `localStorage` token sharing across tabs hides first-turn AI disclosure in fresh tabs; `target="_blank"` on `/media/upload` loses `sessionStorage` chat note prefill; Showcase `Today` shows `Show in English` on already-English summaries.

---

## 8. Screenshot Index

All saved under `/Users/gaganrajput11/the final form/qa-screenshots/`:
1. `01_showcase_tester_leads_and_connecting.png`
2. `02_showcase_three_tester_leads.png`
3. `03_showcase_owner_assistant_reply.png`
4. `04_lead1_bathroom_turn2_false_angry_bug.png`
5. `05_lead1_bathroom_turn4_visit.png`
6. `06_lead1_media_upload_page.png`
7. `07_lead2_kitchen_llm_fallback.png`
8. `08_lead3_roof_fallback_and_false_angry_bug.png`
9. `09_showcase_settings_tab.png`
