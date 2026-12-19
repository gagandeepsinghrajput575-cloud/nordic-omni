# Scalix Elite | Contractor outreach from first call to live demo

Operator guide · 16 December 2026 · Mac · Nordic-Omni · 1080p30

**One prospect, one workspace, one verified public link.** The contractor should recognize their business immediately, understand the missed-call and quoting workflows, then test the assistant without booking a sales call. Send the showcase link so the interactive demo is available alongside the film.

## Start here · guided Mac run

Use [run_outreach.py](run_outreach.py) from the repository root. This is the default path. Sections 4–8 explain manual recovery and the underlying scripts. Do not run both paths in parallel. The CLI does not send SMS.

**Before starting** check the shared app at http://localhost:3111, its database target and the selected environment. A local server can write to a remote database. Only use write flags for an explicitly authorized target. Install dependencies in §4 once. Keep secrets in the operator environment, never in a prompt, manifest or handoff.

```sh
python3 run_outreach.py --company "Example Firma ApS" --phone "+45 20 11 22 33" \
  --website "https://example.org" --gbp "REPLACE_WITH_MAPS_URL" \
  --city "Odense" --trade "Tømrer"
```

Replace the example values. Omit an unavailable link, but include at least one. City and trade must be verified. If you start with four fields, the job pauses for those two details in its private job.json. Use `--workspace actual-demo-slug` at creation when it differs from the generated asset slug. The published domain is scalixelite.com. Never invent missing details.

**Resume the same slug.** Read the printed next step or use the status command. Exit 2 indicates a blocked stage. A completed run returns 0 and a draft. Use the exact review token printed for the current inputs only after examining the files. A token records the operator's judgment. An agent must not auto-accept every token.

```sh
python3 run_outreach.py --resume example-firma-aps --status
python3 run_outreach.py --resume example-firma-aps
python3 run_outreach.py --resume example-firma-aps --review REPLACE_WITH_CURRENT_TOKEN
```

The working folder is `loom-engine/video/out/outreach/<asset-slug>/`. Keep it private. It contains contact details and draft text. The runner rechecks earlier inputs, skips verified work, and discards draft status when a rerun hits a blocker. A status read is a snapshot. Reverify after changes.

| Stage | What happens | What to do if blocked |
|---|---|---|
| assets | The scraper saves `sources/<slug>/prospect_bundle.json` and `assets.jpg`. | Check the homepage, listing and all three jobs. Correct the manifest and files together if replacing a photo. If a page failed, retry with `--refresh`. If no verified projects are available, stop for a neutral edit. |
| demo | The runner logs in using LOOM_EMAIL and LOOM_PASSWORD and matches both name and slug in Agency's demo list. | Check the UUID and demo badge. See the optional actions below. Review hours, claims and pricing before approving knowledge in Agency. |
| screens | The runner supplies the verified tenant ID and uses LOOM_LEAD, LOOM_OFFER_PATH and LOOM_REVIEW_PATH. | Inspect `screens.jpg` and full captures. Public walkthrough screens use the standard demo with personalized text. Private captures need matching sample records. Correct them and use `--recapture`. |
| film | Cached rendering, format and timing checks, full decoding, black-frame check and a 21-frame `film.jpg`. | Watch the MP4. Look for old branding, wrong projects, bad framing and audio cuts. Use `--rerender` to rerun assembly and QA with the existing shot cache. |
| publication | An approved copy named after the actual workspace is staged inside the job folder. | Publish via the configured host or authorized signed upload. Run `--verify-live`. The mobile browser checks the title, video duration, matching slug and close-to-chat path. The hosted MP4 must match the local SHA-256 byte for byte. A transcoding host requires separate review. |
| conversation | Operator tests live Danish voice and chat. | Follow §5. Verify the human messaging route. Use `--verify-live --review CURRENT_TOKEN` after testing. |
| sms | A Danish message, normalized phone and GSM segment count appear in `status.json`. | Verify the actual recipient and authorization. Sending is a separate action in §9. No automatic retry or dispatch. |

**Optional write actions** can be combined with the current review token. Omit them when resuming normal checks.

- `--create-demo` submits the local Agency new-workspace form only when the matching demo is absent. Set DEMO_OWNER_NAME, DEMO_OWNER_PHONE, DEMO_OWNER_EMAIL and DEMO_INITIAL_PASSWORD for a controlled account. Keep the password at least 12 characters. No DID is assigned. On timeout check Agency before retrying. This creates persistent workspace and login records.
- `--compile-draft` submits the verified website to AI brain if neither an approved bundle nor an approvable draft exists. It does not approve knowledge or make a live test call. A Maps-only lead needs manually verified knowledge.
- `--upload` uses OUTREACH_SIGNED_PUT for a single HTTPS PUT to the specific workspace MP4. Use a provider supporting conditional create with If-None-Match * and Content-Type video/mp4. Sign those headers as needed. Never paste the URL into chat. If the object already exists, inspect it and try `--verify-live` before any separate replacement. Publishing a file does not change the deployed player configuration.

**Limits.** Name checks cover saved prospect metadata and visible page text during capture. They do not read every word inside images. Duplicate checks compare exact hashes and cannot certify ownership. Human review of claims, image contents, playback and conversations remains necessary. No production account, publication or message was used for the offline test suite. Run `python3 test_outreach.py -v` and `python3 loom-engine/scraper/test_scraper.py -v` for local checks.

## 1. What to do on a normal outreach day

1. Before calling, check for an existing demo in Agency. Confirm the company, city, trade, website and Maps listing refer to the same business. Prepare first if you promise immediate delivery.
2. Ask where to send the demo. Record the confirmed number and whether the prospect asked for the link. Keep this number separate from a published business phone and the system's outbound sender.
3. Prepare the visual assets in section 4 and the demo knowledge in section 5. These are independent tasks. The Python scraper does not populate the live receptionist.
4. Inspect the prospect photos, verify the workspace, render the necessary shots and upload the finished file. Follow sections 6–8.
5. Open the public link on a phone outside the agency session. Test the actual conversation. Only send after the checks in section 9. Record the result and follow up on any human handoff.

**Automation boundary.** Pasting links into the SMS builder does not run the CLI. Use the guided workflow above before preparing delivery.

## 2. Which project references govern each decision

Start with this guide for operations. Use [the production handoff](docs/handoffs/ASTRA_VIDEO_HANDOFF.md) §2 for the six creative and engineering references in priority order. The following paths are relative to `.agents/skills/`. Consult the relevant entry when changing the template. A routine prospect swap should keep the approved edit.

| Order | Reference | Consult when deciding |
|---|---|---|
| 1 | `hormozi-edit-style/SKILL.md` | Type hierarchy, visual emphasis and timing against the narration |
| 2 | `iman-editor-brain/SKILL.md` and its `references/planning-psychology.md` | What the viewer needs to understand, chapter pacing and cuts |
| 3 | `iman-animator-brain/SKILL.md` and its `references/motion-and-seedance-guide.md` | Camera moves, entrances, stagger and easing |
| 4 | `iman-design-brain/SKILL.md` | Visual continuity, legibility and contrast |
| 5 | `personalized-saas-demo/SKILL.md` | Real UI capture, deterministic rendering and media verification |
| 6 | `cinema-skill/SKILL.md` and its `references/craft-and-techniques.md` | Lighting, lens and depth for new illustrative material |

The handoff's original 4:50 map predates the new opening and chat close. For frame decisions use [render_prospect.py](loom-engine/video/scripts/render_prospect.py), [Opening.tsx](loom-engine/video/src/Opening.tsx), [Continuation.tsx](loom-engine/video/src/Continuation.tsx) and the two Loom scripts. For offers check [prospect-offer.ts](web/src/lib/showcase/prospect-offer.ts), [sales knowledge](web/src/lib/showcase/kb/scalix-sales-kb.md) and [assistant playbook](web/src/lib/showcase/owner-assistant-playbook.md). For the original link and SMS notes see [sms.md](web/docs/sms.md). Its 10-second text describes the intro only.

## 3. What stays fixed and what gets swapped

**Baseline for every fully personalized video and every render estimate.** Use the current Heide-format edit, 5:05.90 at 1080p30. Keep the approved narration, chapter timing, captions, camera takes, sound, motion, and transitions. Apply the swap map below throughout the video, including the scenes after 0:33.67. The rendered tail contains prospect photos, website, and app captures that must be updated for a different company.

1. Match company name, workspace slug, website, city, and trade across the source bundle, render props, and demo. Use verified Google Business Profile captures if available. The intro can fall back to the website and can show the contact page when the manifest supplies it.
2. Select three verified project photos in display order. The current outreach runner holds the job for review when it cannot find three. The homepage thumbnail is a separate asset.
3. Replace all eleven matching app captures, including the assistant, setup, and formal quote used in the regenerated close. Use sample jobs with the correct demo identity. Check for old names, prices, initials, and contact details.
4. Make the separate thumbnail from the real homepage capture with the bigger alternate narrator circle in the lower-right corner. Omit the added green headline banner.
5. Review the opening, recurring photos, app screens, late website cut, close, and thumbnail against the prospect and public showcase link.

Three clocks matter. The raw talking-head recording lasts 290.17 seconds. The approved edited body at `loom-engine/video/out/master/intro/body.mp4` lasts 295.70 seconds and starts with the search sequence. The finished film prepends 306 frames of Loom. Convert body frame F to finished seconds with `(F + 306) / 30`. Do not prepend the intro twice.

| Finished time | Swap or inspect | What stays |
|---|---|---|
| 0:00–0:10.20 | Website under the presenter. If available, real Maps capture appears around 0:04.44–0:08.92. Without Maps hold the site. With Maps alone use it as the background. | Reusable Tanishka take, bubble, English captions and handoff |
| 0:10.20–0:17.50 | Company name typed into search | Search animation. Final ten frames overlap the photos |
| 0:17.17–0:33.67 | Three real projects, best recognizable work first | Photo choreography and copy |
| 0:33.67–0:38.70 | Shared transition | No company input |
| 0:38.70–0:48.30 | Inbox | Loom framing and highlights |
| 0:53.90–0:57.80 and 1:33.83–1:42.10 | Second project photo, preferably roof work if available | After-hours and qualification examples |
| 1:59.47–2:19.70 | Inbox, lead detail, receptionist toggle, Today | Owner-control explanation |
| 2:32.07–2:50.60 | Assistant upload, draft and formal VAT quote | Measurement narration and approval sequence |
| 2:50.60–3:20.70 | Three project photos, upload and review screen | Profile upkeep and review explanation |
| 3:47.10–4:11.90 | Assistant, homepage at 3:53.23–3:56.87, setup and typed example | Walkthrough and pointer motion |
| 4:20.87–4:25.70 and 4:30.57–4:36.20 | Assistant UI | Transition into the close |
| 4:36.20–5:05.90 | Assistant, setup and formal quote behind the bubble | Closing take, @human and chat invitation |

Intervals outside the table use the shared body. The last 15 transition frames blend into the closing take. The renderer's cut map in loom-engine/video/scripts/render_prospect.py is the source for exact render boundaries. It has 31 body cuts. Eight are master-only and 23 have at least one prospect-specific input. Project photo 2 alone affects seven body cuts. Multiple cuts can change when updating a single file.

**Two production choices.** Today use selective rendering. For a future intro-only workflow, make one neutral master with clearly labeled sample jobs, neutral app identity, no prospect-specific website in the later walkthrough and neutral chat text. Review the entire tail once before locking it. No neutral tail has been certified yet.

**Creative checks.** Keep the narrator off screen during “you're still running the business” and “that's not changing.” Keep the NO ADS stamp, real laptop code, voice-only measurements and crisp English subtitles. Use crimson for pain, gold for proof and mint for AI voice. Never invent ratings, opening hours, prices, projects or software controls. Show photo upload through the real assistant and the real review flow. No dedicated GBP dashboard. Explain @human messaging without promising a direct call from chat.

## 4. Gather assets once

Run shell examples from the repository root in the same terminal. Substitute real values. Never paste credentials into the guide or prospect JSON.

```sh
cd "/Users/gaganrajput11/the final form"
NAME='Example Firma ApS'
CITY='Odense'
TRADE='Tømrer'
SITE='https://example.org'
MAPS='REPLACE_WITH_VERIFIED_MAPS_LINK'
SLUG='example-firma-aps'
V=loom-engine/video
S=loom-engine/scraper
B="$S/out/$SLUG/prospect_bundle.json"
```

Check Python, FFmpeg, ffprobe, Node and local dependencies. On a fresh environment install the scraper requirements and Chromium. Use the repository's existing Node lockfiles for the web and video apps. The archived body, recorded takes and audio bed must also be present locally.

```sh
python3 -m pip install -r "$S/requirements.txt"
python3 -m playwright install chromium
python3 "$S/test_scraper.py" -v
test -x "$V/node_modules/.bin/remotion" && test -f "$V/out/master/intro/body.mp4"
test -f "$V/public/audio/calm_documentary_bed.wav"
ffmpeg -version | head -1
ffprobe -version | head -1
```

If the app is down, run `cd web && npm run dev -- -p 3111` in a separate terminal from the root. Open [local Agency](http://localhost:3111/agency). Use localhost for capture and the public origin for delivery.

```sh
LOOM_SINGLE=1 python3 "$S/scrape_prospect.py" \
  --name "$NAME" --city "$CITY" --trade "$TRADE" \
  --website "$SITE" --gbp "$MAPS" --gbp-lang da \
  --profile-dir "$V/out/.maps-profile" --out "$S/out"
python3 -m json.tool "$B"
```

Omit an unavailable link flag entirely. Use the output root once. The scraper appends the slug. Check the printed directory, especially for æ → ae, ø → oe and å → aa. If the actual workspace slug differs, use the workspace slug for delivery and record both values.

| Inspect under the bundle folder | Pass condition |
|---|---|
| `prospect_bundle.json` | Company, services, city, URLs and photo origins match the prospect |
| `site_hero.png` | Correct homepage, clear brand, no consent wall |
| `gbp_card_da.png` or English equivalent | Correct business and address, readable listing, no unrelated search results |
| `photos/photo_01.webp` through `photo_03.webp` | Recognizable work, correct orientation, no logos, portraits or repeated crops |

The collector tries website photos first, then eligible visible Maps photos. It filters duplicates, small images and blur. It cannot verify ownership or job type from image quality. Inspect every slot. Defaults may appear when photos are missing. Do not present defaults as the contractor's work. For three hand-picked files use the override in section 6. A closed listing that says “opens at 8” provides no closing time. The current opening shows the listing when supplied. It does not guarantee a zoom on hours or automatically verify a price list.

If a consent screen blocks capture, retry with `--headed` using the same profile directory. If both links fail, use a previously verified bundle or approved captures. Do not substitute another business.

## 5. Create the actual demo

1. In the authenticated Agency dashboard, look up the business first. Reuse the correct demo. For a new workspace use **New Client** at `/agency/clients/new` or the Agency command center's `/new` flow. Creating a workspace writes persistent records. Use verified details and a controlled demo account. Avoid accidentally assigning an active phone line or creating a duplicate.
2. Open the workspace at `/agency/clients/<id>`. Confirm its badge says **Demo**, record its actual UUID and slug, and verify public showcase access. The command flow can suffix a duplicate slug and seed default hours, a catalog and a sample customer. Review those values before showing the demo.
3. Under **Knowledge → AI brain**, enter the website, verified owner notes and available document text. Select **Compile draft**. Review services, coverage, FAQs, policies, qualification questions, prices and exceptions against the sources. Approve only the reviewed draft. A failed fallback draft requires retry or manual knowledge entry. Remove unsupported default rates and hours.
4. Open **Web Voice Showcase**. Ask in Danish about a real service, a postcode outside the area and a price the website does not specify. Expect accurate answers or a request for clarification. Check that new enquiries are screened and draft quotes remain subject to review. Do not send a quote, invitation or real customer notification during testing.
5. Verify the closer separately from the contractor's receptionist. Test a product question, the quote approval limit and the path to @human. Check the published offer before promising GBP management. The current full monthly offer is 450 €/md. The 1.300 € upfront partner offer (3 months) includes GBP management. Keep the smaller receptionist-only offer (250 €/md) for explicit smaller-tier requests.

Implementation references include `web/src/lib/agency/command-engine.ts`, `web/src/app/(agency)/agency/clients/[id]/AiBrainPanel.tsx` and `web/src/app/showcase/[slug]/page.tsx`. A constructed URL alone does not create or enable a showcase.

## 6. Render only what changed

**Preview from the reviewed bundle**

```sh
python3 "$V/scripts/render_prospect.py" --bundle "$B" --preview
open "$V/out/$SLUG-preview.mp4"
```

This gives the first 33.67 seconds. Preview captures live under `public/prospect-preview/<slug>`. Full captures live under `public/prospect/<slug>`. The preview does not validate later UI or chat.

**Full run from the same bundle**

Configure the local demo session outside source control. The runner checks `LOOM_EMAIL`, `LOOM_PASSWORD`, `LOOM_LEAD`, `LOOM_OFFER_PATH` and `LOOM_REVIEW_PATH`. Set `LOOM_TENANT` for agency preview. Use an existing demo lead, a formal `/offer/...` with the 25% VAT breakdown and an unsubmitted `/review/...` record from that demo. Never use a live customer's private quote or review token.

```sh
python3 "$V/scripts/render_prospect.py" --bundle "$B"
```

**Manual photo selection or a specific showcase source**

```sh
python3 "$V/scripts/customize_prospect_ui.py" --bundle "$B" \
  --source-slug "$SLUG" --source-name "$NAME" \
  --photos /path/project1.jpg /path/project2.jpg /path/project3.jpg
P="$V/public/prospect/$SLUG/render_props.json"
python3 "$V/scripts/render_prospect.py" --props "$P"
```

Use the real local showcase slug if different. The customizer defaults to the dansk-byg demo with text substitutions. Verify it can find the expected sample lead and walkthrough controls when changing source. Check all screenshots at 2× for leftover company names, city, initials, email, phone, quote details, chat text and visible placeholders. A successful render alone cannot establish that these facts match. After manual changes, use `--props` to preserve them. Running `--bundle` again recaptures the UI.

**One-command alternative when inputs are already trusted**

```sh
python3 "$V/scripts/render_prospect.py" --name "$NAME" --city "$CITY" \
  --trade "$TRADE" --website "$SITE" --gbp "$MAPS" --preview
```

Omit `--preview` for the configured full run. Use one input mode at a time. The two Dec 15 camera takes are located in Downloads by filename or supplied with `--intro` and `--outro`. The current trims start at 4.20s and 3.766667s respectively. A replacement recording needs new trim, crop and caption checks.

| File | Responsibility |
|---|---|
| `loom-engine/scraper/scrape_prospect.py` | Website, Maps, hours, image candidates and bundle |
| `media_pipeline.py` and `schemas.py` in the scraper | Image processing and manifest fields |
| `loom-engine/video/scripts/customize_prospect_ui.py` | Prepare photos, site and listing captures, real app screenshots and render props |
| `render_prospect.py` in the same scripts directory | Select cached cuts, render misses, assemble audio and picture, check output |
| `loom_intro.py` and `loom_outro.py` | Opening Loom and closing assistant sequence |
| `loom-engine/video/src/PrintKit.tsx`, `public/english.json`, `src/timeline/wordSync.ts` under video | Shared graphics, subtitles and word timing |
| `render-master.sh`, `mix-master.py`, `verify-master.sh` | Template maintenance. Review their inputs before rebuilding an approved master |

Keep `out/.shot-cache` private and intact. A cache hit reuses encoded footage. A changed photo can affect several cuts. The intro is rebuilt each run. The outro depends on the assistant, setup, quote and camera take. Keep one render running at a time on 8 GB. The cache grows as assets change.

## 7. Inspect before upload

```sh
FILM="$V/out/$SLUG.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,duration -of compact "$FILM"
ffmpeg -v error -xerror -threads 2 -i "$FILM" -f null -
open "$FILM"
```

Expect H.264, 1920×1080, 30/1 fps, 9,177 frames, 305.90 seconds and AAC audio within 0.05s. Watch the first 40 seconds with sound. Check the 0:10 and 0:34 joins, the first inbox, roof photo, VAT, review request, later website and closing chat. Look for old names, unexpected changes of company, camera jumps, duplicate captions and a phone CTA inside chat. For master changes also check loudness near −14 LUFS, black frames, freezes and 2 fps contact sheets. Investigate flags visually.

**Measured on the 8 GB Mac.** An unchanged cached run took 39.65s. A name-only search change took 62.69s and reused 29 of 31 body clips. An earlier preview took 2:26. The earlier full saved-props run took 10:33 on Mac and predates the current 31-cut cache. A new prospect using all the swaps in §3 on Windows is unmeasured. Benchmark with the master and shared cache ready and new prospect assets. Time asset collection, capture, render and assembly, thumbnail, publishing and playback checks separately. For click-to-send timing add queue wait and provider submission.

## 8. Publish and verify

1. Use the actual demo slug from Agency. Upload the approved MP4 as `<workspace-slug>.mp4` to the configured public video host. If using local Next.js public assets, the file belongs under `web/public/videos/`. A local file is invisible to the production site until published. Avoid overwriting a shared `demo.mp4`.
2. Verify the deployed showcase's `NEXT_PUBLIC_SHOWCASE_VIDEO_URL` uses a supported template such as `https://YOUR-MEDIA-HOST/videos/{slug}.mp4`. The page replaces the literal token. A fixed URL serves the same video to every tenant. Check poster and subtitle URL templates too. Avoid double subtitles. Changing a shared environment setting can affect every demo. Check existing showcases before a rollout.
3. Open the production page in a private browser on mobile. A disabled or missing showcase returns 404. Confirm the business name, video, voice test and chat match. Seek near the end and close the player. Verify the assistant chat opens. Check the link from outside the logged-in agency session.
4. Use these read-only transport checks with real values. A successful HTTP response alone does not verify identity or playback.

```sh
PUBLIC_SLUG="$SLUG"   # change if the workspace slug differs
LINK="https://scalixelite.com/showcase/$PUBLIC_SLUG"
MEDIA="https://YOUR-MEDIA-HOST/videos/$PUBLIC_SLUG.mp4"
curl -sSL -o /dev/null -w '%{http_code} %{url_effective}\n' "$LINK"
curl -sSL --range 0-1023 -o /dev/null -w '%{http_code} %{content_type}\n' "$MEDIA"
```

Expect the intended public page with 200 and preferably 206 video/mp4 for byte-range playback. HTML from the media URL, a login redirect, an old cached file or another company's video blocks release. Check the media host, deployment and CDN cache.

## 9. Send the correct SMS once

**Check the deployed builder.** The updated component uses scalixelite.com and blocks a name mismatch. Confirm the deployed screen shows the correct workspace, public link and wording. If it still mentions a 10-second video or localhost, do not use that send button. A builder send is independent of runner approval. Verify the draft again before submitting.

Suggested Danish message after the call, with the real name and link substituted:

> Hej [navn], tak for snakken. Her er videoen og demoen til [firma]. I kan selv teste AI-receptionisten her: [link] Mvh Gagan, Scalix Elite

Use the actual caller's name. Aim for one GSM-7 segment where possible. Check the expanded text with the sender's segment counter. Avoid emojis and typographic punctuation. Confirm the recipient, company, UUID, public URL, request for the link and send authorization together.

**Engineering reference.** The authenticated `POST /api/telephony/sms` accepts `workspaceId`, `recipient` in E.164, `messageType` set to `custom` and `body`. The route uses `TELNYX_API_KEY` and `TELNYX_SMS_FROM` or `TELNYX_CALLER_ID`. A configured POST may immediately send. Never use it just to preview. A response with `simulated: true` means no carrier send. With `simulated: false`, save the carrier reference. This implementation labels successful submission delivered before confirming handset receipt. Check carrier evidence before claiming delivery. On timeout check prior activity before retrying.

### GatewayAPI for agency outreach

Set `OUTREACH_SMS_PROVIDER=gatewayapi`, `GATEWAYAPI_TOKEN` and `GATEWAYAPI_SENDER` in the web server's private environment. Use an approved sender ID. The provider applies only to custom texts sent by the agency from a demo workspace. The runner still drafts the message without sending it. After the server restart, send one test to an approved test handset before contacting a prospect. Check the returned message ID in GatewayAPI's Traffic Log and confirm receipt on the handset. An accepted submission appears as queued. Check the Traffic Log before retrying a timeout.

### Unlisted YouTube pilot

Upload the reviewed prospect MP4 in YouTube Studio. Select Unlisted. Use a thumbnail with the contractor's name, a frame from the video and the text “AI-demo til [Firma]”. Put the matching showcase URL at the top of the description. Verify video playback and the description link in a signed-out mobile browser. Keep the current MP4 host for the video player on the showcase page. A YouTube watch URL cannot be used as that player's source.

## 10. Handoff record

Keep the following in the protected outreach tracker. Do not store passwords, tokens or private customer screenshots in this document.

```text
Company / contact / confirmed recipient / requested link date
Website / Maps URL / verified services and service area
Asset slug / workspace slug / workspace ID / demo badge confirmed
Photo sources 1–3 / site and listing checked / missing assets
AI draft approved / defaults corrected / test questions passed
Render file / cache misses / watch-through completed
Public page / actual media URL / mobile and chat checks
SMS copy reviewed / authorized by / sent at / carrier reference / status
Follow-up owner / next action / outstanding issue
```

**Next operator prompt**

> Read SCALIX_OUTREACH.md and the current render cut map. Prepare this prospect using the supplied company, city, trade, links and approved demo access. Identify missing or mismatched assets. Reuse unchanged shots. Report the verified demo slug, changed cuts, runtime, local output and remaining checks. Draft the Danish SMS. Keep publication and sending separate from preparation unless explicitly authorized.
