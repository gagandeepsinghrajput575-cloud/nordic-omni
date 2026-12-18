# KILO HANDOFF - 2026-12-18 (Friday) - NORDIC-OMNI / Scalix Elite

This file is written so the next agent (or the operator) can continue exactly where this
session stopped, as if it were the same chat. It lists what was done, what was verified,
what was deployed, what is still open, and every gotcha discovered along the way.

- **Date:** Friday 18 December 2026 (Europe/Copenhagen). Session timestamps elsewhere in
  this file are UTC unless stated.
- **Repo:** `/Users/gaganrajput11/the final form`
- **Production:** GCE VM `nordic-omni` (e2-standard-4, europe-west1-b, Ubuntu 24.04,
  external IP 34.53.211.94, project `fabled-imagery-517810-f5`)
- **Live site:** https://34.53.211.94.sslip.io (sslip.io DNS + Caddy + Let's Encrypt)
- **Shared log:** `CODEX_GEMINI_LOG.md` (every task must append a dated entry)

---

## 1. Environment and access

- `gcloud` is at `~/google-cloud-sdk`; **always** export
  `CLOUDSDK_PYTHON=$HOME/.local/bin/python3.12` (the default Python 3.9 is unsupported).
- Node is at `$HOME/.nvm/versions/node/v24.16.0/bin` (not on PATH by default).
- Playwright 1.66 lives in `/tmp/pw` (Chromium and WebKit installed). Scripts from this
  session: `/tmp/pw/{mobile-ai,mobile-ai2,guide-mobile,verify2,cls,phonecard,login2}.mjs`,
  screenshots in `/tmp/pw/shots/`.
- Portal owner login (agency admin): `gaganscalix@gmail.com`. Password is in the
  operator's `leads.env` / conversation - **never commit it**. Client preview:
  `/api/agency/preview-portal?tenantId=11111111-1111-4111-8111-111111111111&next=/portal`
  (Dansk Byg & Renovering ApS, the demo tenant).
- The VM stack runs from `/opt/nordic-omni/deploy/gce` with Docker Compose: `db`
  (Postgres 17 on 127.0.0.1:54330), `web`, `worker`, `caddy`.
- Do not start extra local servers. The shared Next preview, if ever needed, is port 3111.

## 2. Deployment state at the end of this session

- **Deployed just now (14:32 UTC):** the entire pending batch, in one pass - all web and
  worker changes listed below - plus **migration `0051_owner_reception_toggle.sql`
  applied to the production database** (approved explicitly by the operator; output
  `CREATE FUNCTION / GRANT / COMMIT`).
- Health: `{"status":"ok","checks":{"database":true,"livekit":true,"agent":true}}`.
  Containers: web Up, worker Up and re-registered with LiveKit, caddy Up, db healthy.
- Rollback tags created immediately before the rebuild:
  - `nordic-omni-web:rollback-20261218-1425`
  - `nordic-omni-worker:rollback-20261218-1425`
  Earlier tags: `nordic-omni-web:rollback-20261218-1132`, `-1018`, `-0957`, `-0849`;
  `nordic-omni-worker:rollback-20261218-0910`, `-0840`.
- Nothing was committed to git. The whole session's work is in the uncommitted working tree.

## 3. Everything that was done today (by theme)

### A. Mobile UI sweep of the client portal
- Tap targets: fixed the `.btn.btn-sm` selector bug (44px on coarse pointers and <=640px),
  locale pill compact with a 44px pseudo hit area, theme swatches/inputs.
- AI assistant dock: full-width bottom sheet on phones, keyboard-aware via
  `visualViewport` (`--dock-avail`), message list 131px -> 413px, chips in one scrolling
  row, 16px textarea/select (no iOS zoom), safe-area launcher.
- Product guide: bottom sheet on phones, chooser above the drawer (`z-70`), drawer closes
  and unlocks scroll when the guide opens, 44px step dots, keyed step animations,
  scaleX progress, 72px scroll offset for highlighted targets.
- Customer journey theater: solid surface on phones (no stacked backdrop blur),
  safe-area padding, 44px tabs and dot hit areas, fake cursor hidden on touch.
- Header 68px -> 61px (globe removed, compact pill).

### B. Phone Today redesign + bottom tabs + install card
- Time-based greeting with emoji from `web/src/lib/i18n/greeting.ts` (hosted showed
  "God eftermiddag, Morten 🌤️"), ONE emergency row that really opens the filtered
  emergency list, exactly two stat tiles (Booked, Total callers), notifications, PWA
  install card that hides after install/dismiss (dismissal persisted per tenant).
- Removed the assistant promo, the 4-stat block, the pipeline card and the footnote.
- Persistent phone bottom tab bar in `AppShell` (Hjem, Kunder, Assistent, Tilbud, Mere ->
  drawer), `aria-current`, safe-area padding, hidden at `lg`. AI dock and guide sit above it.

### C. Assistant page-awareness + customer photos in quoting
- New `web/src/lib/ai/page-context.ts`: a privacy-filtered DOM snapshot (route with
  sensitive query params stripped, headings, labels, non-sensitive fields, main text,
  16 KB cap). Captured on text send and upload; validated by `PageContextSchema`; injected
  as an untrusted "CURRENT PAGE" block into both answer paths and the coaching prompt.
- No screenshot: the portal model path is text-only (`inferenceJson` takes a string); a
  screenshot would need the EU+ZDR multimodal route and is deferred.
- Chat lead context now includes up to 6 media entries with `ai_inspection_json`
  (truncated). `generateBallparkQuote` now actually resolves `photoIds` (tenant+contact
  scoped, foreign ids rejected, inspections merged into the estimate reasoning,
  `photoBasisDa`). Offer GET returns `photoInspections`; `QuoteDraftForm` shows them and
  forwards photo ids with a one-time fallback.

### D. Glossary
- New `web/src/lib/i18n/glossary.ts` (13 terms with DA+EN one-line meanings) and
  server-safe `web/src/components/ui/Term.tsx` ("?" badge on native `<details>`, 44px hit
  area, focus ring, portal-positioned panel clamped to the viewport, DA first then EN).
- Badges on CallerDirectory (pipeline/lead/caller), the AI receptionist page
  (receptionist) and Settings (knowledgeBase). "Simulator" was renamed "AI receptionist"
  and merged into the receptionist term.

### E. Review lifecycle honesty
- Removed every claim that the review message is sent automatically
  (`AskReviewButton`, `BusinessDetailsForm`, copilot copy). The copilot now ASKS first
  ("Skal jeg gøre anmeldelseslinket klar til at sende?") and only on "Bekræft" prepares
  the message + `/review/<token>` link. If the lead is `closed_won` / has an accepted
  quote but no completed `service_jobs` row, it offers to mark the job complete via the
  existing RLS path. `google_reviews` untouched, no migration.

### F. Agency-wide AI launcher
- `AgencyAiDock` on every `/agency` page (hidden on `/agency/login` and while the Command
  Center is open), opens the existing Command Center via Cmd/Ctrl+K, soft-scoped to the
  current client id. No second assistant implementation.

### G. Widget parity + hardening
- Launcher restyled to the portal design system (Satoshi/Inter, Nordic Craft surfaces
  light+dark, radius/shadows/focus ring, WCAG-checked icon contrast); theme + accent are
  validated (hex-only) and passed into the iframe URL, applied pre-paint.
- Versioned install snippet `?v=`, `Cache-Control: public, max-age=300, must-revalidate`,
  `aria-modal`, focus move/trap/restore, keyboard-reachable teaser.
- Cross-origin reads: none (the loader reads only its own script attributes).

### H. Translation audit + fixes
- Full 72-capture crawl at 390x844 in DA and EN over every portal page, settings tab and
  guide step: no raw keys, no `undefined`/`null`. Fixed: cost-ledger enum tokens and rate
  codes, Danish section titles in the EN AI-compiled profile, one English fallback in DA,
  the meter aria-label, and the agency preview banner (now Danish in DA mode).
- Deep read-time translation of lead content: customer messages, shared-memory summary,
  call transcript turns, escalation briefing/reason, quote title/scope/terms/line items
  and estimate scope now translate automatically in EN through the existing LRU cache
  (`lib/i18n/read-time.ts` + `TranslatableText` `auto` mode). Lists grow via
  "show older" (`?messages=`, `?calls=`) instead of being silently capped. Proven with a
  fresh message on the local DB: translated in EN, unchanged in DA, provider called once.

### I. Emergency queue ("Open case")
- Today's rows are pure "Abn sag" links (never write). Contact-less escalations expand
  inline and only then offer a confirmed resolve. The emergency count and the list now
  come from one predicate (`status <> 'resolved' and urgency >= 4`), the badge shows the
  true total, all rows render and "Se alle" lists every open escalation. Stale
  `?escalation=` links show "Sagen er allerede klaret" + back to Today. Resolve is guarded
  (`status <> 'resolved'`, `coalesce(resolved_at, now())`) and revalidates Today, the
  list and the case. No `resolved_by` column exists (documented, not migrated).

### J. Receptionist switch + owner handoff (worker)
- Owner switch: the Today card now shows a real green "AI-receptionist aktiv" + red
  "Slå receptionisten fra" (or red state + green "Slå receptionisten til"), wired to a
  server action. Migration `0051` lets an OWNER change only `reception_mode` (and a
  handoff phone when enabling `human_forward`/`hybrid`) for their own tenant; every other
  agency-guarded column stays locked. Applied to production today.
- Demo/preview parity: the toggle now works in both the agency preview and the demo link
  through a narrow allowlist (`canToggleDemoReceptionist`); other demo mutations remain
  rejected.
- Worker handoff hardened: eligibility requires SIP + `human_forward` + a normalized,
  usable number before the caller is muted; `transfer_enabled` no longer gates the mode;
  after-hours honors `transfer_conditions.on_after_hours`; on SIP failure it records an
  urgency-4 callback/escalation, notifies the owner and tells the caller the truth, with
  exactly one opening. 18 tests.
- Still telephony/product work (not code-complete): multiple handoff numbers, SMS/push
  accept/decline on the owner phone, retry/second number, and a real carrier SIP
  end-to-end test.

### K. Speech pacing
- Root cause: the Azure HD voice ran at full expressive style with no sentence breaks on
  long utterances. Fix: bounded slow-down past 180 chars (`TTS_PACING_RATE` 0.92, clamped
  0.85-1.0, never faster), 220ms sentence / 110ms clause breaks, style degree 0.9
  (capped), per-utterance restore so short replies are untouched. Prompt now asks for
  short punctuated sentences. Env: `TTS_RATE`, `TTS_STYLE_DEGREE`, `TTS_PACING_THRESHOLD`,
  `TTS_PACING_RATE`.

### L. Suggested prompts reframed
- Chips, prefills and feedback templates now address the assistant ("Hjælp mig med at gøre
  dig bedre: ... hvad kunne du have håndteret bedre ... det spørgsmål du burde have stillet")
  instead of the owner's "I". New vocabulary test enforces no `Jeg`/`I ` starts and DA/EN
  parity.

### M. Copilot truth + media paths + language lock
- The contact-scoped copilot now loads `contractor_quotes` state (status, accepted_at,
  withdrawn_at, ...) so it cannot deny an acceptance that exists; withdrawal is reported
  alongside the earlier acceptance. Unknown vs absent is explicit.
- `recordContactMediaFile` stores `data/media/...` relative to the app root instead of the
  developer's `/Users/...` path. 4 existing rows with absolute paths were REPORTED, not
  mutated.
- Language lock: prompt "never switch back" + sentence-incremental `rewrite_reply_language`
  in `tts_node`; mid-sentence clamps now trim at sentence/word boundaries.

### N. Pricing session idempotency
- An identical re-ask within 10 minutes reuses the existing estimate (`[ask:<fp>]` marker)
  instead of inserting a new one; widget uses `[visitor:<id>]`, showcase `[session:<id>]`
  so one session maps to one contact; `calculation_id` is always linked; the web chat gets
  `customerFacts` instead of a raw knowledge blob so knowledge-prose DKK never reaches an
  estimate (catalog 95-165k wins over a 241-477k knowledge figure). This was driven by
  real data: three identical asks had created three contacts/projects/estimates and
  inflated pipeline value from 2.2M to 2.9M DKK in a day.

### O. Demo pipeline mission (workstreams A-D)
- **A. Seed endpoint:** `POST /api/agency/demo-seed` (agency-only, `{tenantId}` or
  `{slug}`) idempotently seeds hours, a price catalogue, one lead, one estimate with 25%
  moms, one reviewed+published offer, one completed service job and one review invitation,
  returning `{tenantId, slug, leadId, jobId, estimateQuoteId, offerQuoteId, offerPath,
  reviewPath, demoUrl, showcaseUrl}`. Second call proven identical/no new rows.
- **B. Whole-site knowledge ingestion:** crawler (robots, sitemap, BFS), normalizer,
  atomic fact ledger with source URL + verbatim quote, 12-way classification, retention
  rules (`docs/knowledge-ingestion-retention.md`), conflict detection -> uncertainties,
  guardrail audit and a 20-50 question coverage self-check.
- **C. Captures via the client demo path:** `customize_prospect_ui.py` enters through
  `/api/demo/<slug>?next=/portal`, asserts the demo cookie and no preview cookie, and
  FAILS LOUDLY if any agency chrome is in the DOM (the old display:none scrub was removed).
- **D. Board wiring:** `_stage_demo` calls the seed endpoint, fills only empty fields
  (manual overrides win), falls back cleanly on 404, and the YouTube description can never
  use an agency-preview URL. 20 offline tests.

### P. Demo link parity
- `/showcase/<slug>` redirects into the real `/portal` for the workspace in read-only demo
  mode (no agency banner), backed by a signed 4-hour workspace-scoped `omni_demo_tenant`
  capability honored only for active demo workspaces; mutations are rejected (chat API
  403). `/c/<slug>` demo workspaces open the same portal; real clients keep login.

### Q. Client-facing claims aligned with reality
- Rewrote overstated copy in the feature list, welcome bento, showcase cards, customer
  journey, settings preview, lead page, demo playbook and handoff: DA/EN only (not "any
  language"), indicative ranges (not instant quotes), unconfirmed visit requests (no
  calendar booking), owner-reviewed pricing lessons (no autonomous learning), 112 safety
  guidance + escalation (not dispatch), link delivery needs a provider.

### R. Other verified fixes
- Phone Today stat tiles link into the Kanban (`?stage=booked` focuses the column;
  unfiltered for callers; no auto-sorting), stage boxes in Leads are clickable, pipeline
  value is live (derived from contacts), and "Lead score" became "Lead quality" /
  "Kundekvalitet" with the number first.
- Image uploads no longer pretend: images run through the existing EU+ZDR scrubbed
  inspector and the reply states what was really read (or honestly says it could not be
  read and is saved for the owner).
- The "simulator" was replaced on Today by the full AI receptionist tab (the separate
  Today test card was removed); links and the guide were updated.

## 4. Verification evidence (test counts at the time of each report)

- Web suite: 610 -> 618 -> 629 -> 635 -> 638 -> 655 -> 671 -> 675 -> 680 -> 682 -> 698 ->
  717 -> 720 -> 726 -> 729 -> 735 -> 736 -> 741 -> 751 -> 758 -> **767/767 at the end**
  (counts grew as agents added tests; the final local run passed 767/767).
- Worker suite: 163 -> 167 -> 186 -> 196 -> 204 -> 207 -> **213 passed, 5 skipped**.
- `npx tsc --noEmit` clean, and the production `npm run build` passed immediately before
  the deploy.
- Independent hosted audit (at 390/375/320/1440, DA+EN): 7/10 confirmed; 2 refuted and
  both fixed afterwards (cost-ledger enum, review-link ask-first, emergency row).
- E2E on the VM: **the run aborted with a connection reset** (infrastructure) and has NOT
  been completed. It is resumable: task id `ses_d769eff9dffeFdWclsNqhWRLhz`.

## 5. What is NOT done (next steps, in order)

1. **Resume the end-to-end demo pipeline run** on the new build (task id above): create a
   demo workspace, seed it twice (idempotency), assert no agency chrome on the demo link,
   capture all 11 screens (offer + review now possible with the seeded tokens), quiz the
   receptionist.
2. **Repeatability mission** (operator's definition of done): THREE consecutive green
   runs, a frozen knowledge quiz of 30-50 questions scored grounded/correctly-unknown/
   invented, every failure mode (VM unreachable, expired login, compile timeout, missing
   tokens, duplicate slug, partial capture, disk full, concurrent jobs, missing YouTube
   creds) producing a readable error without a half-created demo, teardown for seeded
   demo tenants, and one real board run from Windows (dry-run publish if no YouTube creds).
3. **20 recommendations** for where to work next - requested by the operator; the scouts
   were not completed in this session, so this must be produced next (the material is in
   sections 3 and 5 here plus the audit findings).
4. Optional follow-ups already identified:
   - A direct "mark job completed" control on the customer profile (review link path).
   - A real send channel for review invites (SMS/email provider) - today copy/WhatsApp.
   - Telephony: multiple handoff numbers, accept/decline on the owner phone, retry.
   - The 4 `contact_media` rows with absolute Mac paths (needs an authorized data fix).
   - 33 open escalations in the demo DB pending triage.
   - Screenshot-based page context (needs the EU+ZDR multimodal path).
   - `resolved_by` on escalations (needs a migration).

## 6. Gotchas discovered (do not relearn these)

- Inside the Next container `req.url` is `http://localhost:3000` - never build redirects
  from it; use `appUrl()`.
- `NEXT_PUBLIC_*` is inlined at build time; the Dockerfile now fails the build on a
  localhost/missing `NEXT_PUBLIC_APP_URL`.
- The rsync-over-gcloud command in the deploy README does NOT work; ship with
  `tar czf - ... | gcloud compute ssh nordic-omni --zone=europe-west1-b --command 'tar xzf - -C /opt/nordic-omni'`.
- Exclude from every ship: `node_modules`, `.venv`, `.next*`, `__pycache__`, `.git`,
  `web/data`, `.env*`, `generated_images`, `qa-screenshots`, `library-read-*`, `.kilo`,
  `loom-engine/video/out`.
- Calls without recording consent keep NO transcript (only the AI disclosure + greeting);
  audio recordings cannot be read by the agent.
- The demo tenant is `11111111-1111-4111-8111-111111111111`; every workspace in the VM DB
  is a demo workspace.
- Two DB guard triggers protect tenant controls; 0051 narrows only `reception_mode` and
  handoff phone for the owner.
- Concurrent agents must own disjoint files; serialize deploys and port 3111.

## 7. Key files touched today (grouped)

- Shell/nav: `web/src/components/shell/AppShell.tsx`, `web/src/app/(client)/portal/layout.tsx`
- Today/leads: `web/src/components/portal/PortalOverview.tsx`,
  `web/src/components/portal/CallerDirectory.tsx`, `web/src/app/(client)/portal/leads/page.tsx`,
  `web/src/app/(client)/portal/leads/[id]/page.tsx`, `web/src/app/(client)/portal/escalation-actions.ts`
- Assistant/chat: `web/src/components/portal/ClientDirectChatPanel.tsx`,
  `web/src/components/portal/GlobalPortalAiDock.tsx`, `web/src/app/api/portal/chat/route.ts`,
  `web/src/app/api/portal/chat/upload/route.ts`, `web/src/lib/ai/page-context.ts`,
  `web/src/contracts/schemas.ts`, `web/src/lib/copilot/{context,tenant-actions}.ts`
- Guide/demo: `web/src/components/portal/PortalGuide.tsx`,
  `web/src/components/portal/CustomerJourneyTheater.tsx`,
  `web/src/components/portal/CustomerJourneyVideoStage.tsx`,
  `web/src/components/portal/{TheaterPrimitives,usePhoneLayout}.tsx`
- Reception toggle: `web/src/lib/db/telephony.ts`, `web/src/app/(client)/portal/reception-actions.ts`,
  `web/src/components/portal/ReceptionistToggle.tsx`, `web/src/lib/auth/guard.ts`,
  `db/migrations/0051_owner_reception_toggle.sql`
- Worker: `agent-worker/main.py`, `agent-worker/agents/{customer_agent,azure_tts,reply_language}.py`,
  `agent-worker/services/{db,phone,recordings,call_memory}.py`
- AI/brain: `web/src/lib/ai/{brain,site-crawl,site-normalize,knowledge-ledger,coverage-check,knowledge-audit,customer-chat,receptionist-text-turn}.ts`,
  `web/src/app/(agency)/agency/clients/[id]/{brain-actions,AiBrainPanel}.tsx`
- Quotes/pricing: `web/src/lib/quotes/quote-assistant.ts`, `web/src/app/api/quotes/offers/route.ts`,
  `web/src/components/portal/QuoteDraftForm.tsx`, `web/src/lib/db/chat.ts`
- Demo: `web/src/app/api/agency/demo-seed/route.ts`, `web/src/lib/db/mutations.ts`,
  `web/src/app/api/demo/[slug]/route.ts`, `web/src/lib/auth/demo-access.ts`,
  `web/src/app/showcase/[slug]/page.tsx`, `web/src/app/c/[slug]/page.tsx`
- Widget: `web/public/widget.js`, `web/src/lib/theme/embed-theme.ts`,
  `web/src/app/embed/[slug]/page.tsx`, `web/next.config.mjs`
- Pipeline kit: `loom-engine/video/scripts/customize_prospect_ui.py`,
  `loom-engine/windows-kit/{lead_pipeline,youtube_stage}.py`
- Docs: `docs/knowledge-ingestion-retention.md`, `docs/feature-list-agency-and-client.md`,
  `docs/CALL2_DEMO_PLAYBOOK.md`, `CHATGPT_HANDOFF.md`

## 8. Useful commands

```sh
# deploy current tree to the VM (after local gates)
export CLOUDSDK_PYTHON=$HOME/.local/bin/python3.12 PATH="$HOME/google-cloud-sdk/bin:$PATH"
tar czf - --exclude='node_modules' --exclude='.venv' --exclude='.next*' --exclude='__pycache__' \
  --exclude='.git' --exclude='web/data' --exclude='.env' --exclude='.env.*' --exclude='generated_images' \
  --exclude='qa-screenshots' --exclude='library-read-*' --exclude='.kilo' --exclude='loom-engine/video/out' . \
  | gcloud compute ssh nordic-omni --zone=europe-west1-b --command 'tar xzf - -C /opt/nordic-omni'
gcloud compute ssh nordic-omni --zone=europe-west1-b --command \
  'cd /opt/nordic-omni/deploy/gce && docker compose build web worker && docker compose up -d --no-deps web worker'

# health
curl -fsS https://34.53.211.94.sslip.io/api/health

# local gates
export PATH="$HOME/.nvm/versions/node/v24.16.0/bin:$PATH"
cd web && npx tsc --noEmit -p tsconfig.json && npm run test && npm run build
agent-worker/.venv/bin/python -m pytest -q agent-worker/tests
```

## 9. Open decisions for the operator

- YouTube credentials are not available - the publish stage stays a dry run until provided.
- A real send channel for review invites does not exist (copy/WhatsApp only).
- The demo DB has 33 open escalations and 4 media rows with absolute Mac paths awaiting an
  authorized data fix.
- The 20-recommendation list still needs to be produced.
