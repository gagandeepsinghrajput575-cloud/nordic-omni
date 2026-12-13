# Client-experience deep bug hunt — consolidated report (2026-12-13)

Method: Zenith Mode B inline. Six parallel read-only analysis lanes (A–F) over the client-facing product, plus an independent read of the core files and fresh executable probes by the orchestrator. Agency console excluded by request (user drives it through AI tooling). Every finding below was either executed/observed or traced through the exact code path; nothing is passed on style alone.

Baselines: `tsc --noEmit` exit 0 · web suite 489 tests / 487 pass / 2 environment-only fails · worker 120 pass / 5 skip / 66 subtests · root 30/30 · RLS probe as `omni_app` behaves as documented.

## A. Fixed in this session

All covered by `web/test/client-experience-deep-fixes-2026-12-13.test.ts` (8/8 pass) and the full suites above.

| # | Sev | Bug | Where |
|---|---|---|---|
| 1 | P1 | "brand-new kitchen" / "fire pit" triggered a false urgency-5 life-safety emergency with a 112 instruction (spaced "brand new" was excluded, hyphenated was not) | `web/src/lib/ai/customer-chat.ts` |
| 2 | P2 | Short English emergencies ("Gas leak!", "Fire!", "Burst pipe!") were answered in Danish because the English signal vocabulary lacked emergency words | `web/src/lib/ai/customer-chat.ts` |
| 3 | P2 | Unbacked price guard missed bare amounts and Danish shorthand ("5000 kr.", "800 kr.", "950 kroner", "12.500,-") | `web/src/lib/ai/customer-chat.ts` |
| 4 | P1 | Unverified widget input overwrote an established contact's phone/email (`coalesce(new, old)` in reverse) | `web/src/lib/db/trusted-records.ts` |
| 5 | P1 | Unauthenticated `POST /api/calls` could overwrite any tenant's contact memory/stage by slug+phone; now demo-workspace-only, and phone is fill-only-when-empty | `web/src/app/api/calls/route.ts`, `trusted-records.ts` |
| 6 | P2 | Persisted `scopeReviewRequired` / `materialInspectionRequired` were only enforced on the turn that detected them; later turns could price a like-for-like estimate | `web/src/lib/ai/receptionist-text-turn.ts` |
| 7 | P1 | Quote-preference add/delete always returned 403 for real client users (`apiRequireTenant('')` can never pass for a client) | `web/src/app/api/portal/quote-preferences/route.ts`, `QuotePreferencesPanel.tsx`, settings page |
| 8 | P1 | Saving the portal price list rebuilt the catalog from service/price/unit only, destroying catalog `id`s, `estimate_model`, min/max brackets, `vat_included` and free-text units (breaks trade templates, lessons and VAT inference) | `web/src/app/(client)/portal/settings/PricingForm.tsx`, `actions.ts` |

## B. Confirmed open — P0/P1 (not fixed)

1. **P1 · False/missed escalation edge cases remain.** The deterministic emergency check runs after the human-takeover early returns, so a gas/fire message while `ai_auto_reply_enabled=false` or `reception_mode='human_forward'` gets no 112 guidance and no escalation (`receptionist-text-turn.ts:79-99`). An LLM-detected escalation does not clear `estimate`/`inspection_request` the way the forced path does (`:126-129` vs `:161-318`). (Lane A #8, #12)
2. **P1 · Consent before the prompt.** DTMF "1" is accepted as recording consent before the consent sentence finishes playing; the listener is registered before `session.say` and there is no "prompt played" gate. Probe: `early-1 -> should_record = True`. A mid-call decline (0/*/#) is also ignored once the snapshot is taken, so recording/transcript continue. (Lane E #1, #5)
3. **P1 · Withdrawal window hard-capped at 14 days.** `recordCustomerWithdrawalRecord` enforces `<= accepted_at + 14 days`; the § 19(4) extension evaluator is dead code only referenced by tests, and the UI keeps offering the withdrawal button after the deadline. (Lane C #2)
4. **P1 · VAT inference exists three times and disagrees.** `estimation.ts` defaults to ex-VAT, `customer-chat.ts` defaults to inc-VAT, `agent-worker/agents/estimation.py` defaults to inc-VAT for the same item; voice and chat can quote ~25 % apart. (Lane F #1, Lane C #4)
5. **P1 · Cross-channel scope vocabulary mismatch.** Voice stores `square_meters`/`job_type` (snake_case) while chat reads/writes `squareMeters`/`projectType`; both merge into the same `current_scope_json`, so a stale voice value can sit beside a corrected chat value and voice facts are invisible to chat. (Lane B #3)

## C. Confirmed open — P2 (selected, highest impact)

- **Memory truncation drops the newest facts:** `left(concat_ws(...), 12000)` keeps the oldest text; at the cap new notes (including refusals and the visitor tag) are silently discarded. Same pattern in web and worker. (Lane B #2)
- **Second job attaches to the wrong project:** voice always picks the latest active project; the widget re-sends a stale `projectId`; `upsertCustomerProjectRecord` does not require `status='active'` for an explicit id. (Lane B #4)
- **Read-modify-write races:** concurrent turns lose scope patches; two concurrent first turns can insert two active projects (no unique constraint). Visitor resolution is select-then-insert with no lock, so it can duplicate contacts or 500 on a unique violation. (Lane B #5, #6)
- **Returning English visitor gets Danish replies:** the widget route sends a detected tenant-default language that overrides the stored contact language; the embed client also resets to the tenant default on load. (Lane A #3)
- **Non-transactional chat turn:** estimate commits, then a later DB error returns 500 and a resend duplicates message/estimate/escalation. No `maxDuration` on `/api/chat/[contactId]` despite up to 2×25 s inference. (Lane A #4, #15)
- **Hours stored as square meters:** hourly templates return `scopeValue` hours which are written into `project_estimates.square_meters` and `current_scope_json.squareMeters`, poisoning later m² pricing. (Lane A #5, Lane C #5)
- **Prompt injection surface:** customer text and model-written memory are interpolated into the system prompt without untrusted-data framing; forged `Assistant [...]` lines are possible. (Lane A #7)
- **Calendar/booking:** a claimed hold is not checked against the booked interval (overlap race); the `webcal://` ICS feed requires a session cookie and can never authenticate from a calendar client. (Lane E #9, #10)
- **Manual SIP transfer reports "confirmed" without checking the transfer status** (JS SDK discards the response); call marked merged when the owner never answered. (Lane E #4)
- **DID collisions route arbitrarily:** `get_tenant_by_did` ORs `tenants.flynumber_did` and `telephony_numbers` then `LIMIT 1` with no tie-break. (Lane E #3)
- **Cancelled call attempts stay `ringing` forever** (no abandon on cancel, no server sweeper). (Lane E #12)
- **Upload endpoint buffers the whole body before checking the token/size** and has no rate limit; 7-day tokens are replayable. (Lane E #8)
- **90-day purge leaves verbatim transcript in `messages`** while anonymizing `call_logs` only. (Lane E #11)
- **Pre-session failures are dead air** and the caller's phone number is embedded in the raised exception/logs. (Lane E #7)
- **Follow-ups:** a customer reply does not cancel pending follow-up steps (documented behaviour, no caller exists). (Lane C #11)
- **Offer integrity:** `total_inc_vat` is trusted independently of base × VAT and line items; § 8 trader address can be the contact string or the literal "Danmark"; publish self-certifies human review and the personalized-pricing check is unreachable. (Lane C #7, #8, #9)
- **Copilot lists offers from a non-existent `formal_offers` table** (silently empty). (Lane C #10)
- **Cost ledger:** stored payroll percentages ignored (static OK25 presets used) while the UI shows a different rate. (Lane C #12)
- **Offline chat queue loses context:** queued messages are re-sent to whatever contact is selected when connectivity returns, and the queue is not actually persisted despite "saved locally". (Lane D #3)
- **Password change does not revoke other sessions**; magic links are replayable for up to 7 days and clear `must_change_password`. (Lane D #5, #6)
- **Review consent is text-only:** the marketing opt-in is concatenated into review feedback, no consent row exists, and a long feedback text overflows the 2000-char schema (400). Review-token opt-out does not bind the endpoint to the token contact. (Lane C #14, #15)
- **DAWA address resolver narrows only by postcode** and can silently return a different street/house number; ambiguity is collapsed to null. (Lane C #6)
- **`client_chat_messages` is a write-only shadow** of `agency_client_messages` (0 readers). (Lane F #8)

## D. Confirmed open — P3 (grouped)

- Chat: over-long optional model field discards the whole turn; English API errors shown in the Danish UI; voice `dire_reason` mislabelled; client/server language detectors drift; measurement stored as postcode ("1200 Sq ft" → postcode 1200); whole catalog serialized into every prompt without a cap. (Lane A)
- Identity/voice: refusal vocabulary and area/postcode parsing diverge between TS and Python; phone normalization differs (`20112233` → `+20112233` vs `+4520112233`); verified-link token is replayable with a long TTL and no revocation; re-parenting omits `call_logs` and CRM value; `recordChatEstimate` lacks the pre-0042 savepoint fallback; voice estimates never link to a project. (Lane B)
- Quoting: consent-link token does not bind the channel; extended deadline uses 360 days; `overrunPct` unit inconsistency; lessons can push a quote below COGS; contingency min/max mix percentages; range minimum can dip below the min charge; calendar min excludes lead time; offer token TTL vs validity can diverge and expired offers still show accept; copilot claims Google auto-copies review text. (Lane C)
- Portal: Copenhagen timezone missing in server-rendered timestamps; translate button nested in a link; non-UUID lead id 500s; LOCAL_VIEWER_NO_AUTH can still write through some portal paths; clearing owner phone/email silently does not save; archive dialog stays open with a stale stage; unhandled rejection in CostLedgerPanel; modal focus management; English route titles on a Danish UI. (Lane D)
- Public surfaces: media id validation lets 36 dashes through and 500s; invitation tokens never expire on the durable path; preview DB pools can leak; in-memory slot-hold store grows unbounded. (Lane E)
- Redundancy/dead code: `ShowcaseExperience` and ~3,148 lines of client-facing components unreachable; `ShowcaseSettingsPreview` reimplements the real settings forms; two chat clients have already drifted; pipeline stage vocabulary copied 8+ times; media-upload token minted twice with no parity test; `Language`/`TelephonyMode` name collisions; `@livekit/components-react` unused; orphan CSS classes and dead exports. (Lane F)

## E. Redundancy verdict (the user's explicit question)

Yes, there is real redundancy. The ones that can change money or behavior:
1. VAT inference ×3 (P1, above).
2. Scope/refusal extraction ×2 (TS/Python) writing the same project row.
3. Four language detectors with different vocabularies.
4. Customer prompt maintained twice (TS + Python) plus three more live copies.
5. Skabelon A / AI disclosures duplicated between TS and Python; the TS voice disclosure is dead.
6. Emergency keyword lists ×4 with visible drift ("gaslugt" is not in the live chat gate; "gnister" only in the showcase path).
7. Two chat clients, two settings implementations, two `appendChatMessage`, two `Language` types.
8. 3,148 lines of unreachable client-facing components, plus orphan CSS and one unused dependency.

## F. Not verified (needs runtime/host)

- Real LiveKit SIP/PSTN call audio, interruption, transfer failover.
- Live browser click-through of the portal fixes (no restarted preview in this pass; 3111 left as found).
- Concurrent DB races (needs a disposable DB with 0041/0042 applied).
- Human judgement of Danish voice accent.
- Whether the LLM actually complies with prompt-injection attempts.
