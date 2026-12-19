# changebysubq

Every change made in this chat (2026-12-13), by SubQ (Kilo), on branch `feature/check-2`.
Final state: pushed to origin at `5e1b970`. Zenith: 6/8 assertions pass. Web 569 tests / 567 pass (2 known environment-only), worker 143 pass / 5 skip / 74 subtests, root 30/30, `tsc` 0.

## 1. Deep bug hunt (analysis)

- Switched to Zenith **Mode B (inline)** via `scripts/zenith-inline.mjs` (runtime not installed).
- Mission: `.zenith/missions/client-experience-deep-bug-hunt/` with 8 contract assertions (`VAL-CE-01..08`).
- Ran six read-only analysis lanes in parallel (chat, identity/scope, quoting, portal/auth, voice/public routes, redundancy) → ~105 findings.
- Consolidated report: `.zenith/missions/client-experience-deep-bug-hunt/BUG_REPORT.md`.

## 2. First-pass fixes (orchestrator, verified)

- `web/src/lib/ai/customer-chat.ts`
  - "brand-new kitchen" / "fire pit" no longer trigger a false 112 life-safety emergency (`brand[\s-]+new|ny|nyt`, `fire (pit|place|wood)` exclusions).
  - English emergency vocabulary added to the language signals ("Gas leak!", "Fire!", "Burst pipe!" now answer in English).
  - Unbacked-price guard now catches bare/shorthand amounts ("5000 kr.", "800 kr.", "950 kroner", "12.500,-").
- `web/src/lib/db/trusted-records.ts`
  - Unverified visitor input can no longer overwrite an established contact's phone/email (`coalesce(nullif(field,''), incoming)`).
  - Showcase call save no longer overwrites an existing phone.
- `web/src/app/api/calls/route.ts`: unauthenticated call save restricted to demo workspaces (`workspace.kind !== 'demo'` → 403).
- `web/src/lib/ai/receptionist-text-turn.ts`: persisted `scopeReviewRequired` / `materialInspectionRequired` now enforced on every turn, not only the detecting one.
- `web/src/app/api/portal/quote-preferences/route.ts` (+ `QuotePreferencesPanel.tsx`, settings page): tenant resolved from session/preview instead of `apiRequireTenant('')` (which always 403'd real client users).
- `web/src/app/(client)/portal/settings/PricingForm.tsx` + `actions.ts`: save preserves catalog `id`, `estimate_model`, min/max brackets, `vat_included`, and free-text units.
- `web/src/lib/estimation.ts`: VAT inference unified (owner decision: unlabeled = VAT-included) with the chat prompt and Python estimator.
- `web/src/lib/db/chat.ts` + `trusted-records.ts`: memory summary keeps the newest facts (`right(...)`) and skips exact duplicates.
- `web/src/app/(client)/portal/leads/[id]/page.tsx`: malformed lead id → 404 instead of a Postgres 500.
- New regression suite: `web/test/client-experience-deep-fixes-2026-12-13.test.ts` (11 tests).

## 3. Checkpoint

- `68bc397` "checkpoint: client-experience remediation waves 0-2" (user authorized commits; 432 files; screenshots excluded). Includes the wave-2 visible local sessions (identity/races, portal/auth, public routes) and their reviewed owner-pool boundaries.

## 4. Wave-3 worktree sessions (audited + merged)

- `19ebefc` **web chat turn**: clamps bounded model fields, logs inference failures, localized API errors, emergency check before takeover returns, LLM escalation clears estimate/inspection, shared pure `chat-language.ts`, untrusted-data framing, catalog cap, stored contact language preferred, `maxDuration`, no 500 after partial writes, follow-up cancel on reply, binding-language guard, nullable project id.
- `0f94c41` / merge `f7d59d6` **worker**: DTMF consent gated on the finished prompt (buffered digits replay), live decline honoured (recorder stopped, verbatim dropped), recorder-attach failure restores audio forwarding, phone numbers redacted from setup errors, single preview-cleanup owner, real `dire_reason`, refusal-key parity with web, voice estimates linked to the project, newest-fact memory, duplicate DID fails closed. Phone-normalization parity deliberately not changed (would break the 0009 index) and reported.
- `7d3164b` **quoting/legal**: withdrawal month math, offer total reconciliation, § 8 address requirement, explicit review step, `formal_offers`→`contractor_quotes`, approve-all transparency, opt-out endpoint binding, consent channel binding, line-item sanitizing, COGS floor, contingency/min-charge/lead-time math, offer TTL and expired-offer rendering.
- `6342a17` **parity repair**: the quoting lane changed TS unit-economics formulas without the Python mirror (VAL-VERIFY-002 broke); mirrored min-charge floor, lead time in calendar-days-min, contingency pct.

## 5. Wave V4–V6 (audited + merged)

- `c567a87` **redundancy cleanup**: deleted unreachable client-facing components (ShowcaseExperience, OwnerSetupAssistant, ProspectReceptionistPreview, useBrowserVoice, OwnerStoryStage + data, PipelineIntelligenceHeader, ui/motion) = −3,127 lines; orphan CSS; unused `@livekit/components-react`; write-only `client_chat_messages` mirror removed; tests that pinned ShowcaseExperience updated.
- `bb96d1c` **scope/estimate parity**: hours never stored as m²; prose prices outside the Template-A card range stripped; TS/Python area-postcode parity with a shared fixture (`agent-worker/tests/fixtures/scope_parity_v5.json`); active scope passed to the parser; stage list shared.
- `3bab512` **quoting remainder**: explicit `action:'review'` required before publish (409 otherwise); personalized-pricing disclosure gate derived from line items; review marketing opt-in separated from feedback text with length validation (grant persistence blocked by the consent schema).
- `bd11c2c`: call-UI contract test follows the abandon helper indirection.

## 6. Guard/test updates (reviewed, not weakened)

- `web/test/bug-audit-regressions.test.ts` and `web/test/rls-contract.test.ts`: owner-pool transaction count 5→6 and allowlist entries for the reviewed retention-purge and token-authenticated webcal feed.
- `test/call_ui_contract.test.ts`: asserts the helper (`/api/livekit/abandon` + keepalive) and that both call surfaces use it.

## 7. Mission records

- `5482874`, `38f48f2`, `5e1b970`: Zenith verdicts, closeout, decision on the VAT default (`decisions/002-vat-default.md`) and the shared handoff log entries.
- Final verdicts: `VAL-CE-01/02/03/04/05/07` pass; `VAL-CE-06` fails (review-marketing consent grant needs a consent-schema migration); `VAL-CE-08` fails (documented redundancy debt: prompt duplication, two chat clients).

## 8. Live browser pass

Started the shared dev preview on `localhost:3111` and clicked through the portal (overview, pipeline, AI assistant, settings/Prisliste, simulator, lead detail) and the public embed. Only a favicon 404 in the console; malformed lead id renders 404; Prisliste shows 7 rows with all 35 metadata hidden inputs and no blank unit selects.

## 9. Git

- Pushed `feature/check-2` to `origin` (`2f996e1..5e1b970`).
- No resets, cleans or discarded work at any point; a pre-dispatch diff snapshot was saved outside the repo.
