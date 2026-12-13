You are taking over as the Lead Quoting Systems Architect & Implementer (via ChatGPT / Codex & Gemini Neon AI) with direct access to the user's local machine files and folders.

## 1. MANDATORY EXECUTION FRAMEWORK: ZENITH HARNESS
You MUST operate strictly under **Zenith Harness** rules—never ship "looks-good" patches or mark tasks complete just because unit tests pass.

### Local Zenith Harness Paths on This Machine
- **Zenith Harness Repo (`ZENITH_HARNESS`)**: `/Users/gaganrajput11/the final form/.zenith-harness`
- **Zenith Mission Bucket**: `/Users/gaganrajput11/the final form/.zenith/missions`
- **Zenith MCP Config**: `/Users/gaganrajput11/the final form/.mcp.json`
- **Zenith Skill & Mode B Reference**:
  - `/Users/gaganrajput11/Downloads/before final boss/.agents/skills/zenith/SKILL.md`
  - `/Users/gaganrajput11/.agents/skills/zenith/references/inline-mode.md`
  - `/Users/gaganrajput11/.agents/skills/zenith/references/runtime.md`

### Required Zenith Startup & Loop
1. Run `ZENITH_HARNESS="/Users/gaganrajput11/the final form/.zenith-harness" bash "/Users/gaganrajput11/Downloads/before final boss/.agents/skills/zenith/scripts/zenith-doctor.sh" "/Users/gaganrajput11/the final form"` first and announce **Mode A (runtime)** or **Mode B (inline)** before writing code. (Currently `zenith-doctor.sh` reports `partial -> Mode B` because ACP adapters and `.codex/config.toml` are not installed; use Mode B rigorously unless Mode A is configured.)
2. **Workspace Protection (Zenith Rule #10):** Branch `feature/check-2` currently has ~70 uncommitted entries. Commit or create an isolated git worktree/checkpoint before spawning parallel workers.
3. **Execute Phases P0–P9 in `<workspace>/.zenith/missions/quoting-system-v2/`:**
   - **P0–P1 (`brief.md`)**: Investigate all real quoting surfaces, APIs, worker tools, DB migrations, and tests.
   - **P2 (`mission.md`)**: Lock scope, capability matrix, test oracle, and accepted non-goals.
   - **P3 (`contract/VAL-*.md`)**: Write atomic, falsifiable assertions with explicit `Surface`, `Behavior`, `Evidence`, and `Fail` criteria—no umbrella buckets.
   - **P4 (`decisions/001-contract-review.md`)**: Run **two adversarial review passes** over every `VAL-*` assertion before creating tasks; fix any loophole between passes.
   - **P5 (`tasks.md`)**: Assign one active owner per assertion + explicit validation and gate tasks (`skill: null`, empty body).
   - **P6–P8**: Implement in small dependency-ordered slices, execute **cold real-surface verification** (real PostgreSQL transactions, real API routes, real TypeScript + Python suites, UI checks), capture verbatim timestamped logs in `evidence/<VAL-ID>/`.
   - **P9 (`closeout.md`)**: Report verdict per `VAL-*` assertion, exact evidence file paths, decisions, and anything still incomplete or blocked. Never shrink scope silently.

---

## 2. PROJECT WORKSPACE & EXISTING RESEARCH ON DISK
- **Target Codebase Root:** `/Users/gaganrajput11/the final form` (Git branch: `feature/check-2`)
- **Complete Domain & Legal Research Already Extracted (~298k chars across 4 specs):**
  1. **Legal, Contract, Marketing, GDPR & EU AI Act Spec:**
     `/Users/gaganrajput11/.gemini/antigravity/brain/f9c1344f-3823-4d69-a950-b7e5277713ba/scratch/research/01_legal_compliance.md`
  2. **AI Video & Home Inspection Checklist:**
     `/Users/gaganrajput11/.gemini/antigravity/brain/f9c1344f-3823-4d69-a950-b7e5277713ba/scratch/research/03_ai_inspection_danish_homes.md`
  3. **Construction Cost, Labor, Wholesaler & Hidden Defect Benchmarks:**
     `/Users/gaganrajput11/.gemini/antigravity/brain/f9c1344f-3823-4d69-a950-b7e5277713ba/scratch/research/04_dansk_byggeri_benchmark_2025_2026.md`
  4. **Local SEO Reference (for review compliance cross-checks only):**
     `/Users/gaganrajput11/.gemini/antigravity/brain/f9c1344f-3823-4d69-a950-b7e5277713ba/scratch/research/02_danish_local_seo.md`

---

## 3. CURRENT QUOTING PIPELINE MAP (FILES ALREADY VERIFIED ON DISK)
- **Database Migrations:**
  - `db/migrations/0022_media_and_reviews.sql` (`contact_media`, `google_reviews`)
  - `db/migrations/0025_contact_workflows.sql` (`cancel_followups_on_reply`)
  - `db/migrations/0027_enterprise_unit_economics_and_video.sql` (`tenant_economic_profiles`, `tenant_cost_documents`, `cost_ingestion_rows`, `supplier_materials`, `labor_roles`, `fleet_cost_profiles`, `subcontractor_rates`, `trade_job_templates`, `quote_calculations`)
- **TypeScript Pricing, Quoting & Media Stack (`web/`):**
  - `web/src/contracts/unit-economics.ts` (`VideoInspectionResultSchema`, `UnitEconomicsQuoteResultSchema`, `NormalizedCostRowSchema`)
  - `web/src/lib/quotes/unit-economics-engine.ts` (`computeUnitEconomicsQuote`, `tryCalculateTenantUnitEconomics`, `loadTenantCostLedger`)
  - `web/src/lib/quotes/quote-assistant.ts` (`generateBallparkQuote`)
  - `web/src/lib/quotes/cost-document-ingestion.ts` (`parseCompanyCostCsv`, `parseDanishLocaleNumber`)
  - `web/src/lib/estimation.ts`
  - `web/src/app/api/quote/estimate/route.ts`
  - `web/src/app/api/chat/[contactId]/route.ts` & `web/src/lib/ai/customer-chat.ts`
  - `web/src/lib/db/trusted-records.ts` (`recordChatEstimate`, `recordBallparkQuoteEstimate`, `loadTenantCostLedgerRecord`, `saveContactMediaInspectionRecord`, `recordGoogleReviewSubmission`, `recordScheduleFollowupsAdmin`, `recordSweepPendingFollowups`)
  - `web/src/lib/followup/sequences.ts`
  - `web/src/lib/ai/video-inspector.ts` (`buildKimiInspectionSystemPrompt`, `runAndPersistCustomerMediaInspection`)
  - `web/src/app/media/upload/page.tsx`
  - `web/src/components/portal/CostLedgerPanel.tsx`
  - `web/src/app/(client)/portal/leads/[id]/page.tsx`
  - `web/src/app/review/[token]/page.tsx` & `web/src/app/api/review/[token]/route.ts`
- **Python Voice & Quoting Worker (`agent-worker/`):**
  - `agent-worker/agents/unit_economics.py`
  - `agent-worker/agents/estimation.py`
  - `agent-worker/agents/customer_agent.py` (`record_project_estimate` tool + voice prompts)
  - `agent-worker/services/db.py` (`fetch_tenant_cost_ledger`, `record_project_estimate`)
- **Critical Architecture & Security Contracts (DO NOT BREAK):**
  - `web/test/rls-contract.test.ts` enforces an exact allowlist of files importing `adminSql`, strictly 2 `adminSql.begin` transactions inside `trusted-records.ts`, RLS enabled on every tenant-scoped table, and `prevent_tenant_reassignment` triggers.
  - `web/test/design-system.test.ts` enforces design-system rules and bans raw hex colors in UI components.
  - Existing quoting tests: `web/test/enterprise-unit-economics.test.ts`, `web/test/check2-commercial-polish.test.ts`, `web/test/estimation.test.ts`, `agent-worker/tests/test_unit_economics.py`, `agent-worker/tests/test_danish_estimation_dialogue.py`.

---

## 4. MISSION GOAL: MAKE THE QUOTING SYSTEM EXTREMELY POWERFUL, RELEVANT & ACCURATE
Upgrade every layer of the quoting pipeline using the exact specs in `01_legal_compliance.md`, `03_ai_inspection_danish_homes.md`, and `04_dansk_byggeri_benchmark_2025_2026.md`:

### Track A — Legal Compliance Hardening (P0 Blockers Already Present in Code)
1. **Kill Unconsented SMS Quote Follow-Ups (`quote-assistant.ts` + `agent-worker/services/db.py`):**
   - Both files currently auto-schedule SMS follow-ups (`+3.5h` and `+24h`) whenever a ballpark quote is generated. Under `01_legal_compliance.md` (Marketing Practices Act § 10), an unanswered quote is not a completed purchase, making unconsented SMS/WhatsApp follow-ups illegal spam (20,000+ DKK fine risk).
   - Gate `followup_sequences` creation behind verified explicit opt-in consent (unchecked opt-in, named contractor, explicit channel list, immutable 2-year consent audit log with timestamp and exact consent wording).
2. **Lock Automated AI Quote Outputs to Non-Binding Price Indications (`quote-assistant.ts`, `customer_agent.py`, `customer-chat.ts`, `chat/[contactId]/route.ts`):**
   - Current outputs call the AI result an "estimate" without waiving statutory contract-law passivity rules (`01_legal_compliance.md` § 1), risking a 15% overrun liability cap or unintended binding offer.
   - Switch automated AI quote outputs to **Template A** wording from `01_legal_compliance.md` (explicit non-binding price indication waiving passivity binding rules until manual contractor review).
   - Guarantee **100% consumer VAT-inclusive display (25% VAT)** on all consumer-facing totals and line items, implement an internal **+15% overrun alert** when moving from contractor estimate to final bill, add a compliant formal quote acceptance flow (`order button with payment obligation`, durable PDF, 14-day withdrawal notice + early-start waiver checkbox), and replace outdated complaint-board links (old board closed Dec 31, 2025).
3. **Eliminate Illegal Review Gating (`leads/[id]/page.tsx`, `review/[token]/page.tsx`, `api/review/[token]/route.ts`):**
   - Remove the `rating >= 2.8` selective redirect ("Google Review Gatekeeper") that violates marketing law and Google policy.
   - Convert to neutral post-completion review invitations only, with all mandatory disclosures, instant opt-out suppression, and review-verification disclosure.
4. **GDPR, Media Scrubbing & AI Transparency (`media/upload/page.tsx`, `video-inspector.ts`, `customer_agent.py`):**
   - Add pre-upload privacy guidance (do not film people, medicine, IDs/documents), EU-server preprocessing (auto-blur faces/screens/text, strip EXIF/GPS, send audio-free keyframes), explicit EU data residency + Zero Data Retention (ZDR) enforcement on inference routing, granular call recording keypress prompts (zero emotion analysis), visible EU AI Act Art. 50 disclosure, and category-based automated retention/deletion jobs.

### Track B — Precision Construction Economics & Quoting Power (`04_dansk_byggeri_benchmark_2025_2026.md`)
Keep **100% of DKK calculations deterministic** in `unit-economics-engine.ts` and `unit_economics.py` (never let LLMs calculate prices), and upgrade the engine with:
1. **True Utilization & Employer Load Calibration:** Split service utilization (**65–75%**) vs project utilization (**80–84%**) alongside full compounded OK25 employer wage load (`40.76–41.48%` direct / `50.0–50.7%` total; `1,568` productive hours/year).
2. **Wholesaler Net-Cost & Margin Safety:** Ensure ingestion (`cost-document-ingestion.ts`) & templates strictly convert inflated gross list prices (e.g., 50–85% wholesaler discounts) to verified **net purchase cost**, apply material waste factors (`1.10` standard, `1.15` tiles), enforce markup-vs-gross-margin clarity (`target_gross_margin`), and preserve line-item attribution.
3. **Dynamic Contingency Tiers & Urban Logistics:** Model building-age contingency (**10%** cosmetic, **15–20%** 1970–2000 kitchen/bath with ≥20% for MEP/electrical/plumbing, **20–25%** pre-1960 apartments/villas), municipality-specific parking/street-use permits & lead times (scaffolding, material hoists, debris chutes, waste-sorting containers), and the 9 hidden-defect adders (asbestos, lead/PCB/PAH, structural dry rot, uneven joists, load-bearing apartment wall engineering + ~3-month permit gate, cast-iron risers, cloth wiring, sewer/sub-slab).
4. **Structured Quote Ledger Output:** Separate every generated quote cleanly into **Base Renovation Scope** vs **Triggered Statutory Compliance & Access/Logistics Adders** vs **Recommended Contingency & Pre-Inspection Package**.

### Track C — Multimodal Video Inspection & Anti-Hallucination Guardrails (`03_ai_inspection_danish_homes.md`)
Upgrade `video-inspector.ts`, `unit-economics.ts`, and `media/upload/page.tsx`:
1. **Two-Pass Inspection Loop:** Pass 1 triage logs detections + evidence gaps; Pass 2 outputs targeted 15–30 second guided re-capture prompts (wetroom drain/threshold macro, attic roof-sheet underside, electrical panel 3-second OCR shot, stairwell-to-curb access pan).
2. **Hardcode the 4 Mandatory Safety Blocks into Schema + Engine + Prompts:**
   - Pre-1990 surfaces lacking verified OCR proof of non-asbestos stamps must emit `ASBESTOS_SUSPECT_LAB_TEST_MANDATORY` (+ lab sampling cost & abatement gate—never clear asbestos visually).
   - Interior wall removals in multi-story apartments must NEVER be cleared as non-load-bearing from video alone—force official structural drawing lookup + certified structural engineer + permit lead-time gate.
   - Pre-1975 grounded socket covers must trigger `VERIFY_PE_CONTINUITY_AUTHORIZED_EL` (never assume active protective earth from faceplates).
   - Any signs of destructive structural dry rot (*Serpula lacrymans*) must emit **Tier 1 Immediate Stop-Work + Mandatory Insurance Notification Gate** before disturbing or covering surfaces.
3. **Access & Ergonomic Compliance:** Detect narrow stairwells (<80–85 cm / no elevator) and >1-ton demolition scope to automatically trigger manual stair-hauling ban rules, exterior hoist/chute adders, and statutory waste-sorting rules.

---

## 5. VERIFICATION & EXIT CRITERIA (NO EXCEPTIONS)
You are NOT done until all Zenith gates close with saved evidence:
1. Apply any additive Postgres migration cleanly (preserving all RLS policies + immutability triggers) and keep TypeScript (`unit-economics-engine.ts`) and Python (`unit_economics.py`) calculation parity identical on shared fixtures.
2. Update existing tests (`enterprise-unit-economics.test.ts`, `check2-commercial-polish.test.ts`, `test_unit_economics.py`, `test_danish_estimation_dialogue.py`) only where old assertions enforced non-compliant behavior, and add strict new unit + integration tests for every legal blocker, margin formula, risk tier, and anti-hallucination flag.
3. Run and capture verbatim output for:
   - `cd "/Users/gaganrajput11/the final form/web" && npx tsc --noEmit && npm test` (including `rls-contract.test.ts` and `design-system.test.ts`)
   - `cd "/Users/gaganrajput11/the final form/agent-worker" && .venv/bin/pytest -q && RUN_DB_TESTS=1 .venv/bin/pytest -q tests/test_estimation_db_integration.py`
4. Complete real-surface cold verification via live API requests / browser walkthrough / DB state inspection and write `closeout.md`.

## Codex framing

Preserve the existing quoting pipeline and improve consent, consumer pricing, reviews, media privacy, deterministic construction costing, and inspection gates across web, voice, and PostgreSQL. Gemini Neon checks the public-source assumptions. Antigravity is the proposed implementation partner. Codex owns the contract and final verification.

## Investigation

- The web quote assistant calls the admin scheduler after persistence. The voice worker inserts reminders in its estimate transaction. The web sweep advances due rows to sent without checking permission or a provider receipt. Quote writes must survive absent permission, and the sweep must also cover legacy pending rows.
- Review link creation exists in the contractor lead page and token API. The public review API assigns different statuses around a 2.8 rating. Verification must include issuance, existing token use, browsing and the full rating range.
- Video inspection builds an outbound data URI from the uploaded buffer and accepts generic provider availability. Privacy validation must inspect actual outbound bytes and exercise the failure and fallback branches.
- The TypeScript and Python unit-economics engines already implement baseline net-cost, margins, VAT and risk pricing. Changes need parity across both calculators and their real quote callers. Current TypeScript contingency can take the model's recommendation and does not encode the required property-age tiers.
- The repository has a tenant-isolation SQL probe, a Python estimate write integration suite, and web design-system/RLS tests. The local database is reachable. Baseline output is stored under evidence/baseline.
