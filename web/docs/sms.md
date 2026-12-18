# Scalix Elite — SMS & Personalized Link Playbook (`sms.md`)

> Paste this file directly into GPT (or any agent) whenever you want to generate a prospect's personalized `/showcase/<slug>` link and write or send their outreach SMS.

---

For the guided run and exact approval steps, use [SCALIX_OUTREACH.md](../../SCALIX_OUTREACH.md) first. Never send a guessed or unverified URL.

## 1. How to Generate the Personalized Link
Given a prospect's **Company Name** (and optional custom domain `APP_URL`, default `https://scalixelite.com` or your active `.vercel.app` URL):

1. **Build `<slug>`:**
   - Lowercase the company name.
   - Replace Danish letters: `æ -> ae`, `ø -> oe`, `å -> aa`.
   - Replace spaces/punctuation with `-`, trim leading/trailing hyphens (max 60 chars).
   - *Example:* `"Heide Tag & Facade ApS"` -> `heide-tag-facade-aps` (or your existing demo slug in `/agency`).
2. **Generate the personalized URL:**
   ```text
   {{APP_URL}}/showcase/<slug>
   ```
3. **Matching Video File:**
   - Upload the prospect's 10-second personalized intro + master video as `<slug>.mp4` so `NEXT_PUBLIC_SHOWCASE_VIDEO_URL` (`https://.../videos/{slug}.mp4`) loads it automatically when they open the link.

---

## 2. Danish & English SMS Rules (Zero Corny Phrasing)
- **Keep it short & GSM 7-bit clean:** Target `<= 160` characters (1 segment) or max `<= 306` characters (2 segments). Avoid emojis (emojis force UCS-2 encoding and cut character limits in half).
- **Sound like a direct Danish colleague:** No *"Hej ven!"*, no *"fantastisk"*, no pushy hype.
- **Always include:** Their company name + the personalized `{{APP_URL}}/showcase/<slug>` link.

### Approved Danish Templates
- **Template 1 — Video + Live Demo Drop (1–2 segments):**
  > `Hej {{company_name}}, tak for snakken. Her er videoen og jeres AI-demo fra Scalix Elite: {{showcase_link}}`
- **Template 2 — Follow-Up / "Test as Customer" Challenge:**
  > `Hej {{company_name}}, prøv at ringe eller skrive til jeres demo-receptionist som den mest besværlige kunde, I får i røret: {{showcase_link}}`
- **Template 3 — Direct Callback Follow-Up:**
  > `Hej {{company_name}}, her er linket til jeres opsætning og prisoversigt (450 €/md, 0 kr. opstart): {{showcase_link}}`

### Approved English Template (Only if prospect prefers English)
- > `Hi {{company_name}}, thanks for speaking with me. Here is your video and live AI demo from Scalix Elite: {{showcase_link}}`

---

## 3. Sending Live SMS via `/api/telephony/sms` (Telnyx v2)
- **Endpoint:** `POST {{APP_URL}}/api/telephony/sms`
- **Carrier config (shared with Pulse Dialer):**
  - `TELNYX_API_KEY` (Telnyx v2 API key)
  - `TELNYX_CALLER_ID` (or `TELNYX_SMS_FROM`, E.164 `+45...` sender number)
  - When both are set, `/api/telephony/sms` sends live via `https://api.telnyx.com/v2/messages`. Without them, it logs cleanly in preview mode (`simulated: true`).
- **JSON Payload:**
  ```json
  {
    "workspaceId": "<tenant-uuid>",
    "recipient": "+4520112233",
    "messageType": "custom",
    "body": "Hej Heide Tag, tak for snakken. Her er videoen og jeres AI-demo fra Scalix Elite: https://your-domain/showcase/heide-tag"
  }
  ```

---

## 4. Quick GPT Prompt Behavior
Whenever the user gives you a **Company Name**, **Website**, **Google Business Profile link**, or **Phone**:
1. Generate the exact `<slug>` and `{{APP_URL}}/showcase/<slug>` link immediately.
2. Output the ready-to-send Danish SMS (under 306 chars, zero emojis).
3. Remind them of the matching video filename (`<slug>.mp4`) if uploading a new video.

---

## 5. Personalized 10–12s Intro & Parallel Partner Workflow
Use the company name and at least one source, either a website or a Google Business Profile (GBP) link.

### Website-only prospects

Keep the same narration, body and SMS. Omit `--gbp` when you have no confirmed listing. Run from the repo root.

```sh
python3 loom-engine/video/scripts/render_prospect.py --name "<company>" --city "<city>" --trade "<trade>" --website "<website>" --preview
```

The Mac renderer selects the visual from the current capture list. With both screenshots, show the website then the listing. Without a usable listing, show the website then its distinct contact page if available, otherwise stay on the homepage. With only a listing, show it full-screen. If neither is usable, stop and request a screenshot. Check the selected mode and the preview before sharing. Remove `--preview` for the full video.

For a saved mixed-source bundle, use `--bundle loom-engine/scraper/out/<slug>/prospect_bundle.json --no-gbp` to exclude Maps screenshots and keep only photos explicitly sourced from the website. Use the original bundle because rendered props lack photo provenance. The flag also works with fresh website-only input.

A missing link, failed capture or missing hours does not establish that a business lacks a profile. Avoid claims about missing listings, hours, ratings or reviews. Verify any listing belongs to the prospect before using it. The app photo upload and review walkthrough stays in the master.

### Step A — Automated Prep (Run While Partner Shoots 10s Clip)
1. **Scrape Website & GBP Screenshots (`scrape_prospect.py`):**
   - Run `python3 loom-engine/scraper/scrape_prospect.py` with the prospect's `website` and `gbp_url`.
   - Captures `site_hero.png` (cookie banners hidden), `gbp_card_da.png`, `hours_bbox` (Google Maps closing-time coordinates), brand colors, and photos into `prospect_bundle.json`.
2. **Create Live Demo Workspace:**
   - Spin up the demo tenant in `/agency` with `<slug>` so `{{APP_URL}}/showcase/<slug>` is live immediately.

### Step B — Shoot 10–12s Intro (Two Options)
- **Option 1 — Custom 10s Face Clip (Highest reply rate):** Partner records a 10–12s clip saying their company name (*"Hej [Company Name]..."*) while looking at the camera. Composite the narrator face bubble over `site_hero.png` + `gbp_card_da.png` and stitch (`ffmpeg -c copy`) onto the pre-rendered master video (`Scalix_Elite_Chat.mp4`).
- **Option 2 — Automated 10–12s Name-Swap Intro (Fastest for high volume):** Skip shooting a new clip—overlay their company name + `site_hero.png` + `gbp_card_da.png` with your reusable narrator clip for 10–12 seconds, then cut straight into the master video.

### Step C — Upload & Send
- Upload the stitched video as `<slug>.mp4` (so `NEXT_PUBLIC_SHOWCASE_VIDEO_URL` loads it automatically on `/showcase/<slug>`).
- Send the Danish SMS from Section 2 with `{{APP_URL}}/showcase/<slug>`.

---

## 6. In-Depth Execution SOP (For Any Coding Agent / SubQ Savant)

### A. Files & Playbooks to Refer To
- **Sales Closer Rules:** `web/src/lib/showcase/owner-assistant-playbook.md`
- **Verified Product & Pricing KB:** `web/src/lib/showcase/kb/scalix-sales-kb.md`
- **SMS & Video Workflow:** `web/docs/sms.md` (this file)

### B. What MUST Stay the Same (Do NOT Break)
- **Pricing & Currency:** Quote the offer in EUR (`450 €/md` full system, `1.300 €` 3-month upfront incl. GBP, `250 €/md` receptionist-only), with the Danish kr. approximation only as "ca.". Never quote USD `$` in Danish copy.
- **Guardrails:** Never trash-talk or compare against competitors/*Svarservice*; never leak `internalStrategy` or `[S0..S5]` tags into replies.
- **Master Audio & Format:** Keep `1920x1080`, `30 FPS`, and the continuous master audio track (`mix.wav` / `master.m4a`) untouched.

### C. Where Per-Prospect Changes Occur
- `loom-engine/scraper/out/<slug>/prospect_bundle.json` (company name, services, `hours_bbox`)
- `loom-engine/scraper/out/<slug>/site_hero.png`, `gbp_card_da.png`, `photos/photo_01..03.webp`
- `loom-engine/video/out/<slug>.mp4` (final stitched video)
- `/agency` -> demo tenant `<slug>` -> `{{APP_URL}}/showcase/<slug>`

### D. Exact Python & Video Commands
1. **Scrape Website & GBP Screenshots:**
   ```bash
   python3 loom-engine/scraper/scrape_prospect.py \
     --name "<Company Name>" \
     --website "<https://website.dk>" \
     --gbp "<https://maps.google.com/...>" \
     --out loom-engine/scraper/out
   ```
2. **Customize App UI Screens (if full 16-moment render):**
   ```bash
   python3 loom-engine/video/scripts/customize_prospect_ui.py --bundle loom-engine/scraper/out/<slug>/prospect_bundle.json
   ```
3. **Render on the Mac.** Use the company-matched props and one renderer at a time. The archived body supplies the approved audio and shared scenes. Rebuild all shots containing the company name, project photos, website or app UI.

```sh
python3 loom-engine/video/scripts/render_prospect.py --props loom-engine/video/public/prospect/<slug>/render_props.json
```

For one command from links, run from the repository root with the local app on port 3111. Use `--preview` for the introduction plus the first two photo scenes. Omit it for the full film.

```sh
python3 loom-engine/video/scripts/render_prospect.py --name "<company>" --city "<city>" --trade "<trade>" --website "<website>" --gbp "<profile URL>" --preview
```

The Mac renderer uses a single worker. Run one prospect at a time. Link-based previews use the public showcase and save their own screenshots under `public/prospect-preview/<slug>`. They leave the full captures in `public/prospect/<slug>` untouched. To reuse downloaded assets after a preview, run the same command with `--bundle loom-engine/scraper/out/<slug>/prospect_bundle.json` in place of the name and links. The preview file is `out/<slug>-preview.mp4`. The full file is `out/<slug>.mp4`.

The full capture uses a demo account via `LOOM_EMAIL`, `LOOM_PASSWORD`, `LOOM_TENANT`, `LOOM_LEAD`, `LOOM_OFFER_PATH` and `LOOM_REVIEW_PATH` or existing complete props. The renderer uses the two Dec 15 camera takes in Downloads, overridable via `--intro` and `--outro`, and the local 295.7-second `out/master/intro/body.mp4`. Times and captions target these recordings. Check the generated preview, photos and Maps listing before sharing. When a page is unavailable, pass a saved scraper bundle with `--bundle` or verified props via `--props`.

### E. Light Pre-Send Self-Tests (Run Before Sending)
1. **Video check:** `ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate -of csv=p=0 loom-engine/video/out/<slug>.mp4` -> must be `1920,1080,30/1`.
2. **Live link check:** `curl -s -o /dev/null -w "%{http_code}" "{{APP_URL}}/showcase/<slug>"` -> must return `200`.
3. **SMS check:** Confirm `<= 306` characters, zero emojis, includes `{{APP_URL}}/showcase/<slug>`.



### Reusing the approved edit on the Mac

Keep `loom-engine/video/out/.shot-cache` between prospects. Run the same Mac command above. It compares the contents of each image, the company name, subtitle settings and source files. A new filename alone does not force a render. The first run after clearing the cache takes longer. Keep the cache local because it contains prospect footage.

Approximate positions in the finished video, including the 10.2-second intro, are below. The exact frame boundaries are in `CUTS` in `render_prospect.py`.

| Finished time | What changes |
| --- | --- |
| 0:00–0:10 | Website and optional Google profile behind the presenter |
| 0:10–0:18 | Company search and transition into project photos |
| 0:17–0:34 | Project photos |
| 0:39–0:48 | Inbox |
| 0:54–0:58 and 1:34–1:42 | Roof project photo |
| 1:59–2:20 | Inbox, lead details, receptionist switch, daily view |
| 2:32–2:51 | Assistant upload, quote and VAT breakdown |
| 2:51–3:21 | Project photos, upload and review invitation |
| 3:47–4:12 | Assistant, website and chat |
| 4:21–4:26 and 4:31–5:06 | Assistant, transition, quote and chat outro |

The intro is rebuilt on each run. Unchanged cached shots are joined by stream copy. Verify the selected website, photos and app screens before sending. A full prospect change can invalidate many more shots than a name correction.
