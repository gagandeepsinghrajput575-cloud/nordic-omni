# VAL-LIVE-001 - Live outreach front half on a real Danish contractor site

**Mode:** B (inline; Zenith runtime not installed on this machine)
**Date:** 2026-12-19
**Surface:** production VM `https://34.53.211.94.sslip.io` (agency session) + public showcase/demo endpoints
**Workspace:** demo only - `Tømrer & Snedker Bjarne Kirkegaard`, slug `toemrer-snedker-bjarne-kirkegaard`, tenant `0ccb64b7-a37f-4a9d-a671-0fe58ba9a56f`
**Constraints honoured:** no call/telephony change, nothing sent to the prospect (no SMS, no email, no contact form), demo workspace only, nothing committed.

## Chosen site

| Field | Value |
| --- | --- |
| Company | Tømrer & Snedker Bjarne Kirkegaard |
| URL | https://bjarnekirkegaard.dk/ |
| Address (from site footer) | Rosenhaven 10, 2500 Valby |
| Phone / email (from site) | 61 71 77 55 / mail@bjarnekirkegaard.dk |
| Trade | Tømrer og snedker (small one-man firm) |
| Contacted? | **No.** The site was only read by the scraper and the app crawler. |

## Per-stage result

| # | Stage | Verdict | Time |
| --- | --- | --- | --- |
| 1 | Pick real site | PASS | n/a |
| 2 | Scraper `scrape_prospect.py` (website only, no GBP URL) | PASS after 1 fix | 25.4s first run, **12.8s** after the fix |
| 3a | Create demo workspace (`POST /api/agency/command` `/new ...`) | PASS | ~2s (not precisely timed) |
| 3b | `POST /api/agency/demo-seed` | PASS | **1.1s** (second call 1.1s, `idempotent: true`) |
| 3c | Compile + approve knowledge in agency UI | **FAIL - BLOCKED by VM inference** | 3 attempts, all ended in the un-approvable `fallback` draft |
| 4 | 11-screen capture `customize_prospect_ui.py` | PASS 11/11 | **39.2s** |
| 5 | 5 grounded receptionist questions | **PARTIAL / FAIL** - 1 local answer, 4 provider failures | 0.9-1.8s per turn |

### Stage 2 - scraper

Ran without a Google Business Profile link (none was trivially available from the site), so only the website branch was exercised:

```
.venv/bin/python scrape_prospect.py --name "Tømrer & Snedker Bjarne Kirkegaard" \
  --city Valby --trade "Tømrer og snedker" --website https://bjarnekirkegaard.dk/ --out /tmp/prospect-out
```

Result: `homepage=True, profile=[], usable photos=3`. Extracted phone `61 71 77 55`, email `mail@bjarnekirkegaard.dk`, 8 service headings, accent `#106040`, fonts Montserrat/Arial. `site_hero.png` and (after the fix) `site_contact.png` plus 3 EXIF-safe webp photos were written. Pydantic validation passed - no schema errors.

Observations (not fixed, low-confidence extraction): `address`, `business_hours` and `knowledge_items` are never populated by the website branch even though the schema has them (address is never assigned anywhere in `scrape_prospect.py`); the footer address is visible on the site. CVR is genuinely absent from the homepage.

### Stage 3 - workspace, seed, knowledge

- Workspace created through the agency command API; the `tenants.workspace_type` default is `demo` (migration `0034`), so the demo-seed accepted it.
- Seed returned `leadId 9b5d6f7c…`, `jobId 5ec75813…`, `estimateQuoteId 00988b65…`, `offerQuoteId 33190b0b…`, `offerPath /offer/…`, `reviewPath /review/…`. A second call returned identical ids and `idempotent: true`.
- Knowledge compile was attempted three times on the Knowledge tab with website `https://bjarnekirkegaard.dk/`. Every attempt produced a `fallback` draft that the UI refuses to approve:
  1. `inference_failed` - "Inference returned no content."
  2. `inference_failed` - "The model returned malformed JSON."
  3. `inference_failed` - "Inference is unavailable."
- The VM provider is configured: `GET /api/provider?workspace=toemrer-snedker-bjarne-kirkegaard` -> `configured: true`, `OpenRouter / Alibaba`, model `deepseek/deepseek-v4.1-flash-1214`, key hint `sk-o•••0761`. So this is an upstream/model failure, not a missing key. This code lives in `web/`, outside the directories this mission allows me to patch.

### Stage 4 - capture

```
LOOM_OFFER_PATH=/offer/... LOOM_REVIEW_PATH=/review/... LOOM_LEAD=9b5d6f7c-... \
  python customize_prospect_ui.py --bundle /tmp/prospect-out/toemrer-snedker-bjarne-kirkegaard/prospect_bundle.json \
  --base-url https://34.53.211.94.sslip.io --source-slug toemrer-snedker-bjarne-kirkegaard
```

11/11 screens: `today, inbox, ai_assistant, detail, setup, typed, receptionist_toggle, gbp_upload, draft_quote_vat (via documented #quote-draft form fallback), formal_quote_vat, review`. Every screenshot passed the agency-chrome assertion and the placeholder/previous-prospect-name checks.

### Stage 5 - receptionist questions

Asked through the real text receptionist path (`POST /api/showcases/prospect-session` -> `POST /api/showcases/receptionist-message`, Danish, no setup answers), grounded in the scraped site:

| # | Question | Reply | Delivery |
| --- | --- | --- | --- |
| 1 | Hvilke slags opgaver løser I? Jeg skal have ny terrasse og måske indbygningsskabe. | Jeg kunne ikke hente et sikkert svar. Din besked er med i testen. Prøv igen. | provider, degraded |
| 2 | Dækker I også Frederiksberg og Hvidovre, eller kun Valby? | Jeg kunne ikke hente et sikkert svar. Din besked er med i testen. Prøv igen. | provider, degraded |
| 3 | Hvornår har I åbent i hverdagen? | Jeg kunne ikke hente et sikkert svar. Din besked er med i testen. Prøv igen. | provider, degraded |
| 4 | Hvad koster en ny terrasse cirka? | Hvilken ydelse skal jeg slå op i prislisten? | local (deterministic price path) |
| 5 | Hvordan kan jeg kontakte jer - telefon og mail? | Jeg kunne ikke hente et sikkert svar. Din besked er med i testen. Prøv igen. | provider, degraded |

A sixth retry ("Dækker I også Frederiksberg?") after a 20s wait was still `provider, degraded`. Question 4 was answered by the local price lookup, not the model, and its catalog came from the workspace defaults rather than the scraped site's services.

## Bugs found

### BUG-1 (fixed) - contact-link heuristic matched a skip-link

- **Where:** `loom-engine/scraper/scrape_prospect.py:173` (old lines 173-175, `EXTRACT_SITE_BRAND_JS`)
- **Symptom:** `site_contact.png` was silently missing. The first same-origin link matching `/(kontakt|contact|tilbud|ring|book)/i` was `https://www.bjarnekirkegaard.dk/#main` ("Spring til indhold") because `ring` is a substring of `Spring`. The scraper then "navigated" to the fragment and never captured the real `/kontakt/` page.
- **Fix:** word-boundary matching (`\bkontakt\b`, `\bring\b`, ...) and preferring candidates whose path is not `/` over same-page anchors.
- **Test:** `loom-engine/scraper/test_scraper.py:31` `test_contact_link_prefers_page_over_skip_anchor` (fixture with a skip link and a `/kontakt/` link). Scraper suite: **6/6 pass**.

### BUG-2 (blocker, not fixed - outside the allowed fix scope) - knowledge compile inference fails on the VM

- **Where:** `web/src/lib/ai/brain.ts:432` (fallback), `web/src/lib/ai/inference.ts:460,702,716`
- **Symptom:** three compiles, three fallback drafts ("no content", "malformed JSON", "unavailable"); the draft cannot be approved, so no scraped knowledge reaches the receptionist.
- **Why not fixed:** `web/` is not one of the outreach directories this mission authorises (`loom-engine/scraper`, `loom-engine/video/scripts`, `loom-engine/windows-kit`), and the provider is external.

### BUG-3 (blocker, same root cause) - receptionist model calls fail on the VM

- **Where:** `web/src/lib/ai/inference.ts` via `web/src/app/api/showcases/receptionist-message/route.ts`
- **Symptom:** 4 of 5 questions returned the degraded provider fallback; the deterministic price path still answered one.
- **Why not fixed:** same scope/provider reason. A retry after 20s did not recover.

**Environment note (not a code bug):** the scraper venv's Playwright wanted Chromium build 1260, which was not installed; `playwright install chromium` was run in the venv before the tests.

## Artifacts

- `evidence/VAL-LIVE-001/scraper-bundle/` - `prospect_bundle.json`, `site_hero.png`, `site_contact.png`, `photos/photo_01..03.webp`
- `evidence/VAL-LIVE-001/demo-seed.json` - first seed response (tokens, ids, demo/showcase URLs)
- `evidence/VAL-LIVE-001/demo-seed-idempotent.json` - second seed response (`idempotent: true`)
- `evidence/VAL-LIVE-001/knowledge-compile-fallback-draft.png` - the un-approvable fallback draft
- `evidence/VAL-LIVE-001/receptionist-qa.json` - verbatim 5-question transcript with status, seconds, delivery
- `evidence/VAL-LIVE-001/compile-brain.mjs`, `evidence/VAL-LIVE-001/ask-receptionist.py` - the drivers used
- `loom-engine/video/public/prospect/toemrer-snedker-bjarne-kirkegaard/app-ui/` - 11 capture PNGs
- `loom-engine/video/public/prospect/toemrer-snedker-bjarne-kirkegaard/render_props.json` - capture props

## Summary

The scraped-to-captured front half works end to end on a real public Danish contractor site: the scraper produced a valid bundle (one real contact-link bug found and fixed with a test), a demo workspace was created and seeded idempotently, and all 11 UI screens captured in 39s. The knowledge-compile/approval and the AI receptionist answers are blocked on the VM's inference provider (OpenRouter/DeepSeek) returning no usable output; that path is in `web/`, outside this mission's permitted fix scope, so it is recorded here rather than patched.
