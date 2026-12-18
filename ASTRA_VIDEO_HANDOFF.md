# Master Video Handoff for GPT Astra 6.3 — Scalix Elite (`Nordic-Omni`)

> **TL;DR Mission:** Turn one single-webcam `4:50` (`290.17s`) founder Loom recording ([Scalix_Elite_Master_Edited.mp4](loom-engine/video/public/video/Scalix_Elite_Master_Edited.mp4)) into **one reusable, broadcast-grade personalized outreach video engine** for Danish residential construction contractors (`tømrere, murere, tagdækkere, VVS, malere, renovering`) — built to feel like a **$5,000+ Hormozi + Iman Gadzhi documentary edit** fused seamlessly with live **`Nordic-Omni` app proof**.

---

## 1. Core Goal & Dynamic Per-Prospect System (Upper Layer)

Never treat this as a one-off edit for one company. Every contractor prospect gets a **personalized 4:50 film** from one single codebase where **only 3 dynamic slots swap per prospect** (in seconds, with zero AI re-generation per client):

1. **Live 2x App UI Screenshots (`customize_prospect_ui.py`):**
   - Already built (`loom-engine/video/scripts/customize_prospect_ui.py`). Launches Playwright against the running app, strips floating demo modals, injects the prospect’s `--company` name + 2-letter initials, and saves 5 crisp 2x Retina screenshots (`inbox.png`, `receptionist_toggle.png`, `draft_quote_vat.png`, `gbp_upload.png`, `ai_assistant.png`) + `render_props.json` into `loom-engine/video/public/prospect/<slug>/`.
2. **Prospect's Own 3 Real Project Photos (`shot_02` & `shot_08`):**
   - **Critical insight:** Do *not* bake static roofing/brickwork photos permanently into `"1. Project Photos"` (`shot_02`) or `"You do the real work. Let Google show it."` (`shot_08`). Non-roofers (painters, plumbers, bathroom/kitchen remodelers) will feel *"this wasn't built for my trade."*
   - Instead, treat `shot_02` and `shot_08` as **visual style & layout targets** while Remotion swaps in **3 real photos from that prospect's own website or Google Business Profile** (placed under `public/prospect/<slug>/projects/` and auto-cropped/styled cleanly to B&W 35mm halftone/grain Polaroids fanned in 2.5D Z-space behind the frosted `Google 5.0 ★★★★★` badge, with default Nordic construction craft photos as automatic fallback).
3. **Dynamic Chrome Google Search Opener (`shot_00` → `shot_01` at `~0:03.5–0:07`):**
   - Whip-zoom from the 2-neighbor Chrome frame (`shot_00`) into the iPhone screen where **code (not AI video)** types that prospect’s actual `[Company Name]` into the Chrome search bar before landing on their `5.0 ★★★★★` Google Business preview (`shot_01`).
4. **Prospect's Real Website Homepage Scan (`~3:43` inside `UI-06`):**
   - Use Playwright inside `customize_prospect_ui.py` to capture the prospect's actual live homepage (`website_home.png`) so the video visibly shows *"we already started with the information from your website"* feeding into their pre-loaded `Nordic-Omni` assistant.

### Strictly Use REAL Screenshots & Images of Our Actual `Nordic-Omni` App (NO Fake/Invented UI)
- **Do NOT redesign, redraw, or fake app UI cards inside the video.** Whenever the script demonstrates features (`0:28`, `1:08`, `1:49`, `2:22`, `2:53`, `3:37`), show **real 2x Playwright screenshots/images of our actual live `Nordic-Omni` (`web/`) app** customized with the prospect's name and initials via `customize_prospect_ui.py`.
- **Fix capture accuracy & full day-to-day company personalization (`customize_prospect_ui.py`):** Write/upgrade scripts so EVERY live `Nordic-Omni` screenshot replaces **all** placeholder tenant data (`Dansk Byg`, initials `DB`, city/services/day-to-day details) with the prospect's **actual company name** (`Heide ApS`), initials (`HA`), and realistic Danish trade context—and captures the **exact real app screens/drawers** they will actually use day-to-day (`I dag`, `Kunder & Pipeline`, actual receptionist on/off switch, full `inkl. 25% moms` quote screen, GBP photo upload, `Hør din receptionist`), so it unmistakably feels made personally for them.
- **Keep the real screenshots looking cinematic:** Frame the real app captures cleanly with crisp 2.5D perspective/depth and smooth macro camera zoom/pan onto the exact real buttons & numbers (`Ring op`, `25% moms`, `Test stemmen`) inside the Loom bubble layout.

### What Is Already Done on Disk (Do Not Recreate From Scratch)
- **Raw Master Video / Voiceover:** `loom-engine/video/public/video/Scalix_Elite_Master_Edited.mp4` (`290.17s`, `1620x1080`, `30 fps`, single webcam angle — NOT a multi-cam studio).
- **Word-Level Timestamps:** `loom-engine/video/public/timeline_words.json` (`928` Whisper-aligned words) + `loom-engine/video/src/timeline/wordSync.ts`.
  - ⚠️ **Whisper Mishear Warnings (`timeline_words.json`):** Never display raw Whisper artifacts on screen! Correct them in any captions/callouts:
    - `38.12s`: Whisper wrote `"759 tonight"` -> spoken **`"7:15 tonight"` (`19:15`)**
    - `43.20s`: `"true for innovation"` -> **`"roof renovation"`**
    - `71.00s`: `"damage speaking"` -> **`"Danish speaking"`**
    - `129.70s` / `139.00s` / `269.00s`: `"coding"` -> **`"quoting"`**
    - `155.36s`: `"Tanish V8E"` -> **`"Danish VAT"` (`25% moms`)**
    - `174.50s`: `"people and after"` -> **`"before and after"`**
- **Audio Assets:** `loom-engine/video/public/audio/calm_documentary_bed.wav` (vocal-pocket EQ'd solo piano -> mellow lo-fi bed) + `sfx_*.wav`.
- **Example Customized Prospect Bundle:** `loom-engine/video/public/prospect/heide-aps/`.

---

## 2. Where Skills Live & Exact Precedence ("What Skill to Follow When")

All skills live inside **`.agents/skills/`** at repo root. Several skills have overlapping rules—follow this **strict priority hierarchy** so there is zero confusion:

| Skill File | Exact Role in This Project | When to Use It & Explicit Overrides |
| :--- | :--- | :--- |
| **[`.agents/skills/hormozi-edit-style/SKILL.md`](.agents/skills/hormozi-edit-style/SKILL.md)** *(Primary Aesthetic — 80%)* | **Visual Worlds, Typography, Pre-Roll & Tactile 2.5D Depth** | **Use for EVERY story card & typographic overlay:** Alternating Light/Dark architectural drafting grid worlds, B&W 35mm halftone real-photo cutouts in 2.5D Z-space, `f/2.8` blurred foreground shapes, 3 font roles (flowing brush script + heavy geometric bold sans + painted marker highlight bar), **zero text wobble/glitch**, `~2.15s` visual shifts, `0.15s–0.25s` **pre-roll** before spoken keywords, `-14.8 LUFS` / `LRA ~2.3 LU` audio. |
| **[`.agents/skills/iman-editor-brain/SKILL.md`](.agents/skills/iman-editor-brain/SKILL.md)** + `references/planning-psychology.md` *(Structure — 20%)* | **Macro Pacing & Retention Architecture** | **Use for timeline pacing & chapter rhythm:** (1) **`~3x` denser intro (`0:00–0:55`, ~7–8 shifts/min)** vs. calmer body breathing room; (2) **1 Recurring Color-Coded Chapter Anchor** returning cleanly on each new chapter so a 4:50 film stays oriented; (3) **Zero-Graphic Human Outro (`4:27–4:50`)**; (4) `HIDDEN_STORY` vs. `LOOM_BUBBLE_MACRO_UI` vs. `A_ROLL_RETURN` gating. |
| **[`.agents/skills/iman-animator-brain/SKILL.md`](.agents/skills/iman-animator-brain/SKILL.md)** + `references/motion-and-seedance-guide.md` | **Motion Curves, Staggering & Video Prompts** | **Use whenever animating elements or writing Veo/Seedance prompts:** Apply **fast-start, heavy smooth ease-out** curves, strict sequential reveal order (`First -> Next -> Finally`, never simultaneous wall-of-stuff), subtle `1–2s` living micro-motion (zero plastic distortion), and **mute / zero competing music** in any generated clips. |
| **[`.agents/skills/iman-design-brain/SKILL.md`](.agents/skills/iman-design-brain/SKILL.md)** + `references/visual-design-system.md` | **Contrast & Reference-Chaining Rules** | **Use for contrast balance & multi-shot continuity.** **OVERRIDE:** Do *not* use its all-dark comic/obsidian monochrome look (user rejected dark-amber slides). Use our Hormozi Grid + App-Matched Palette below. |
| **[`.agents/skills/personalized-saas-demo/SKILL.md`](.agents/skills/personalized-saas-demo/SKILL.md)** | **Remotion Engineering, UI Choreography & Automated QA** | **Use for all Remotion v4 / React / audio / QA execution:** Frame-pure `useCurrentFrame()` / `@remotion/gsap` determinism (BAN CSS `transition`, `@keyframes`, Tailwind `animate-*`, `Math.random()`, `requestAnimationFrame`), Frame 0 finished composition, WCAG AAA/AA contrast floors (`Hook >= 84px`, `CTA >= 48px`), `sharp` / `smartcrop` photo prep, 2x Macro UI focus (`evolvePath()` beams + cursor clicks), two-pass FFmpeg `-14 LUFS` `loudnorm`, `ebur128` / `blackdetect` / `freezedetect`, 2fps `tile=6x5` contact sheets. **OVERRIDE:** Ignore its `"Zero Generative Media"` rule—**2026 generative AI IS explicitly approved and wanted** for story art & micro-clips. |
| **[`.agents/skills/cinema-skill/SKILL.md`](.agents/skills/cinema-skill/SKILL.md)** + `references/craft-and-techniques.md` | **Camera/Lens Craft & Anti-Slop Art Direction** | **Use when generating/splitting visual layers or optional Blender props:** Reference-first contract, back-to-front concrete material/light prompting (`50mm–85mm f/2.8`, upper-left soft studio daylight, real paper drop shadows), max 1 camera move per shot, strict anti-slop ban (zero neon glow, zero cyan/purple, zero waxy AI faces). |

*(Ignore unrelated workspace skills such as `argon-prompt`, `agent-browser`, `design-inspiration`, etc. unless explicitly needed.)*

---

## 3. Master Palette & Anti-Slop Aesthetic Contract (App-Matched)

Never blast bright danger red across every slide for 5 minutes. Color-code every frame to match the user's real **`Nordic-Omni` UI tabs** (`loom-engine/video/public/prospect/heide-aps/app-ui/`):

1. **Pain / Lost Lead Beats → Crimson (`#D62024`) on `#F2EFE9` Light Paper or `#161717` Dark Charcoal:**
   - Used *strictly* for friction/loss moments (`WE ARE NOT an SEO/ad agency`, `7:15 PM · No Answer`, `11:04 · Missed Call`, `4:30 PM: Job already booked`, `40 MIN · NO DEAL`, `8:00 PM · SKIP THIS`).
2. **Proof, Reviews & Craftsmanship (`shot_02`, `shot_08`) → Nordic Amber-Gold / Copper (`#E59A24` / `#C47A4B`) on Warm Obsidian (`#12100E`) or Warm Linen (`#F5F2EB`):**
   - Matches `Nordic-Omni`'s `I dag` / `Kunder & Pipeline` buttons (`+ Ny kunde`, `Ring op`, `Kvalificeringsscore`).
3. **AI Solution & Simplicity (`shot_09`) → Nordic Emerald-Mint (`#0E9F6E` / `#34D399`) on Cool Sage-Mist Paper (`#EEF4F1`):**
   - Matches `Nordic-Omni`'s `AI Assistant` (`Test stemmen`, `• AI aktiv`) tab—giving a refreshing green reset right before entering the live AI demo at `3:37`.

### Non-Negotiable Quality Guardrails (What Failed in V2/V3 — NEVER Repeat)
- **NO text twitch/wobble:** Remove SVG `feTurbulence` / displacement filters on typography completely (`Animator_Loom` / V3 failed hard on jittering letters). Only subtle grain/paper overlays or `12fps` hand-drawn arrow textures are allowed if razor-clean.
- **NO dead 10-second static image holds:** Every visual state shifts every **`2–3.5s`** (Z-space layer drift, Polaroid/card fan-out, blurred foreground pass-by, marker underline reveal, focus pull, or Loom bubble UI focus zoom).
- **NO repetitive identical templates:** Vary geometry across consecutive story beats (overhead route map vs. 50/50 split screen vs. 3-column horizontal filmstrip vs. right-flipped timeline vs. fanned Polaroids vs. 70% calm open-space reset).
- **NO plastic/cartoon AI humans:** Use B&W 35mm halftone real documentary photo cutouts, cropped hands/action, or clean over-the-shoulder/everyday candid grain—zero waxy smooth AI portraits and zero dark-muddy-yellow cartoons (`public/stories/*.png` are legacy only).
- **Clean English Subtitles (Audited & Fixed):** Add crisp, readable, word-synced **English subtitles** matching the spoken English narration (zero text wobble/twitch, restrained styling so they never collide with lower-third UI or the bottom-left Loom bubble). **Fix every Whisper mishear in `timeline_words.json` first** (`"is an"` -> **`"isn't"`** on the privacy line at `~244s`, `"759"` -> `"7:15"`, `"Tanish V8E"` -> `"Danish VAT"`, `"coding"` -> `"quoting"`, `"damage"` -> `"Danish"`, `"true for innovation"` -> `"roof renovation"`).
- **REMOVE ALL GEMINI WATERMARKS:** Every Gemini-generated image (`shot_02`, `shot_02b`, `shot_05a..09b`, `shot_11`, etc.) carries a small 4-pointed **Gemini sparkle watermark** in the bottom-right corner. Cleanly inpaint/patch or crop out that watermark on **every single image** before rendering—zero AI watermarks may ever appear in the video.
- **Full Image & Video Control:** You have full creative license to **generate new images, edit/restyle existing images to make them even sharper, or split any scene into separated transparent 2.5D PNG layers** whenever doing so makes the animation look more cinematic.

---

## 4. Complete 4:50 (`290.17s`) Storyline & Asset Routing ("When To Use What")

### Speaker & Framing Rules
- **`HIDDEN_STORY`:** Hide the speaker completely when painting story pain/concept beats so 2.5D motion graphics own 100% of the frame.
- **`A_ROLL_RETURN`:** Bring the speaker back cleanly (with subtle lower-third pill if helpful) on blunt founder promises & human resets.
- **`LOOM_BUBBLE_MACRO_UI`:** Lock the speaker into a clean circular Loom bubble (bottom-left) while the real 2x customized `Nordic-Omni` app fills `~86–90%` of the frame with smooth macro camera focus onto the exact feature spoken about.
- **`ZERO_GRAPHIC_OUTRO`:** Final closing (`4:27–4:50`) strips away motion graphics completely—honest A-roll + calm music + single clean CTA cue below player.

### Beat-by-Beat Timeline Map (Exact Cue Anchors from `timeline_words.json`)

| Timecode | Beat ID & Mode | Exact Spoken Cue Summary | Canvas & Accent Color | Visual Hero / Asset & Required Motion Direction |
| :--- | :--- | :--- | :--- | :--- |
| **`0:00 – 0:03.5`** | `CH-00` / `OPENER-A` (`HIDDEN_STORY`) | *"See, even when someone recommends your business to a friend or a neighbor..."* | Dark Charcoal (`#161717`) + Crimson (`#D62024`) | **`shot_00_referral_2char_chrome_dark.jpg`** — 2 candid B&W halftone neighbors talking + foreground iPhone on Chrome (`Search Google`). **Subtle micro-motion:** calm tiny gesture/nod inside photo + search tap glow -> whip-zoom straight into the iPhone screen! |
| **`0:03.5 – 0:15`** | `OPENER-B` (`HIDDEN_STORY`) | *"...they are still going to search you on Google. Whether looking for more work or more selective..."* | Light Grid (`#F2EFE9`) + Crimson (`#D62024`) | **Dynamic transition into `shot_01_hormozi_grid_ref.jpg`** — At `~0:04`, code types `[Prospect Company Name]` in Chrome -> morphs smoothly onto Light Grid `"Even referrals search you on Google first."` with frosted `5.0 ★★★★★` Google card floating in Z-depth. |
| **`0:15 – 0:23.5`** | `PROOF-3COL` (`HIDDEN_STORY`) | *"An active profile of real project photos, genuine reviews and being responsive, very simple things."* | Warm Obsidian (`#12100E`) + **Nordic Amber (`#E59A24`)** | **`shot_02` (3-Column Horizontal Filmstrip)** — Stagger 3 panels in sequentially `0.15s` before each spoken noun: **`1. Project Photos`** *(Dynamic slot: prospect's real photo!)* -> **`2. 5.0 Reviews`** -> **`3. Fast Replies`**. |
| **`0:23.5 – 0:28.6`** | `NO-ADS-STAMP` (`HIDDEN_STORY`) | *"And by the way, we are not any SEO company or marketing agency trying to sell you ads or leads."* | Light Grid (`#F2EFE9`) + Crimson (`#D62024`) | **`shot_02b_not_seo_agency_light.jpg` (`90°` Overhead Collage)** — Torn B&W ad-chart clippings + marker pen + crisp `"Just to be clear, [WE ARE NOT] an SEO or ad agency."` + tilted `"NO ADS"` card snapping down onto the bottom-right corner. |
| **`0:28.6 – 0:38.1`** | `UI-01` (`LOOM_BUBBLE_MACRO_UI`) | *"What we are looking at is how you can make better use of inquiries you are already getting... for you and your team."* | Dark App UI (`#111214`) + Copper/Amber | **Live 2x `inbox.png`** (`Kunder & Pipeline`, customized with `[Company Name]`) — Speaker docks cleanly into bottom-left Loom bubble; macro camera pans across real qualified lead cards. |
| **`0:38.1 – 0:50.8`** | `CH-02` + `HOME-715` (`HIDDEN_STORY`) | *"Now imagine a homeowner at 7:15 tonight... sort out their roof renovation... finished for the day."* | Dark Charcoal (`#161717`) + Crimson (`#D62024`) | **Chapter Anchor (`CH-02`)** flash -> **`shot_04_715pm_homeowner_dark.jpg`** — Evening kitchen table roof blueprints + slate samples + iPhone showing **`"7:15 PM · No Answer"`** + blurred coffee mug foreground parallax. |
| **`0:50.8 – 0:57.7`** | `SITE-1100` (`HIDDEN_STORY`) | *"And if they call you at 11 in the morning instead, you are doing a site inspection or having tools in your hands."* | Light Grid (`#F2EFE9`) + Crimson (`#D62024`) | **`shot_03_11am_tools_halftone_light.jpg`** — Framing hammer/tape cutout + **`"11:04 · Missed Call"`** phone + blurred carpenter square foreground (`f/2.8`). Keep motion punchy (`0.15s` pre-roll on `"11"`). |
| **`0:57.7 – 1:07.8`** | `JOB-GONE` (`HIDDEN_STORY`) | *"You can't drop everything every time... by the time you call them back, spoken to another contractor."* | Dark Charcoal (`#161717`) + Crimson (`#D62024`) | **`shot_05b` (Right-Flipped Asymmetric Timeline)** — Right-side B&W builder cutout by pickup tailgate; left-side horizontal timeline draws dynamically (`"11:00 Missed"` -> dashed crimson arrow -> `"4:30 PM: Job already booked."`). |
| **`1:08.0 – 1:32.0`** | `UI-02` (`LOOM_BUBBLE_MACRO_UI`) | *"Your own Danish speaking receptionist that answers 24/7... handle interruption... budget, postcode..."* | Dark App UI + Copper/Green | **Live 2x `inbox.png` + `receptionist_toggle.png`** — Speaker stays in Loom bubble while crisp sequential UI badges highlight `24/7 DANISH`, `PHONE + WEBSITE`, `HANDLES INTERRUPTIONS`, `NEEDS · LOCATION · BUDGET`. |
| **`1:32.0 – 1:49.4`** | `CH-03` + `DRIVE-40` (`HIDDEN_STORY`) | *"You drive 40 minutes out... homeowner's budget was never going to work... before you get in the van?"* | Light Grid (`#F2EFE9`) + Crimson (`#D62024`) | **Chapter Anchor (`CH-03`)** -> **`shot_06` (Top-Down Blueprint Route Map)** — Dashed red arc animates smoothly from Left Van Cab (`"0 MIN · Leave Yard"`) -> **`"40 MIN DRIVE"`** pill -> Right Driveway Gate stamped **`"NO DEAL"`**, brass van key bottom-left. |
| **`1:49.4 – 2:06.0`** | `UI-03` (`LOOM_BUBBLE_MACRO_UI`) | *"Qualifying enquiries + call recordings + summary... whenever free, switch AI receptionist off..."* | Dark App UI + Amber (`#F5A623`) | **Live 2x `receptionist_toggle.png` & `inbox.png` drawer** — Synthetic cursor glides cleanly to toggle / summary card right on cue with crisp `sfx` click. |
| **`2:06.0 – 2:09.5`** | `TRUST-AROLL` (`A_ROLL_RETURN`) | *"You're still running the business. That's not changing."* | Clean Founder A-Roll | Clean full-frame A-roll human reset (`3.5s` conviction beat, minimal `"YOU'RE IN CONTROL"` lower-third). |
| **`2:09.5 – 2:22.0`** | `CH-04` + `SPLIT-4V8` (`HIDDEN_STORY`) | *"Finishing on site at 4 shouldn't mean starting another shift at kitchen table at 8..."* | **50/50 Split:** `#F2EFE9` Left vs `#161717` Right | **Chapter Anchor (`CH-04`)** -> **`shot_07` (50/50 Vertical Split Screen)** — Left `"4:00 PM · Site work done."` (boots/hammer) vs crimson `VS` divider vs Right `"8:00 PM · Kitchen shift."` crossed out with crimson X slashes (`"SKIP THIS"`). |
| **`2:22.0 – 2:40.5`** | `UI-04` (`LOOM_BUBBLE_MACRO_UI`) | *"Say out loud, type notes, or take a photo... draft quote with Danish VAT ready... nothing sent without your approval."* | Dark App UI + Copper (`#C47A4B`) | **Live 2x `draft_quote_vat.png`** — Sequential chips (`VOICE` / `NOTES` / `PHOTO`) -> macro zoom on `65.000 DKK` / Danish VAT line -> clean `"OWNER APPROVAL REQUIRED"` confirmation pill. |
| **`2:40.5 – 2:53.5`** | `CH-05` + `CRAFT-GBP` (`HIDDEN_STORY`) | *"You're already doing the hard work on site. Shouldn't have to spend your evening making sure people know..."* | Warm Linen (`#F5F2EB`) + **Nordic Amber (`#E59A24`)** | **Chapter Anchor (`CH-05`)** -> **`shot_08` (Left Text + Right Fanned 3-Polaroids)** — **Dynamic slot:** fan the prospect's own 3 real project photos (`1.jpg`, `2.jpg`, `3.jpg` -> B&W Polaroids) behind the floating frosted `Google 5.0 ★★★★★ · Active Profile` badge! |
| **`2:53.5 – 3:10.5`** | `UI-05` (`LOOM_BUBBLE_MACRO_UI`) | *"Drop before and after photos into the app... send homeowner a review link with one tap..."* | Dark App UI + Emerald/Amber | **Live 2x `gbp_upload.png`** — Macro focus on photo upload dropzone & 1-tap review action inside customized `[Company Name]` portal. |
| **`3:10.5 – 3:36.8`** | `CH-06` + `RESET-VOICE` (`HIDDEN_STORY`) | *"Last thing you want is another system to learn... kept things simple... talk to it like someone on your team."* | **Cool Sage-Mist (`#EEF4F1`) + Emerald (`#0E9F6E` / `#34D399`)** | **Chapter Anchor (`CH-06`)** -> **`shot_09` (70% Open Breathing Space Reset)** — Messy binders pushed off left edge, refreshing emerald voice-wave pill **`"Speak Danish"`** pulses gently center-screen, mint brush stroke `"like your team."`. |
| **`3:37.0 – 4:26.5`** | `UI-06` (`LOOM_BUBBLE_MACRO_UI`) | *"Open AI assistant below this video... started from your website... 5–10 min... speak Danish... give receptionist a test call, interrupt halfway..."* | Deep Forest UI (`#0A110E`) + **Emerald (`#34D399`)** | **Live 2x `ai_assistant.png`** — Seamless emerald color match from `shot_09` directly into `Hør din receptionist` / `Test stemmen`! Highlight `PRE-LOADED FROM YOUR SITE`, `5–10 MIN SETUP`, downward cue `TRY IT BELOW`. |
| **`4:26.5 – 4:50.17`** | `OUTRO` (`ZERO_GRAPHIC_OUTRO`) | *"Left a little note about what our quoting system won't do on its own... if you'd like a hand from us, our team can step in..."* | Clean Founder A-Roll | **Iman Takeaway #3:** Strip away all busy graphics. Honest human founder A-roll + calm documentary music swell, ending cleanly so they click right below the player. |

---

## 5. Exact Asset Status & Next Actions Inventory

- **Local Hero Frames (`loom-engine/blender/refs/`):**
  - **10 of 11 varied, app-matched full-res hero frames ARE finalized on disk:**
    - `shot_00_referral_2char_chrome_dark.jpg` (`1344x756`) — 2-neighbor Chrome opener
    - `shot_01_hormozi_grid_ref.jpg` (`1344x756`) — Google search first
    - `shot_02_proof_signals_dark.jpg` (`2720x1530`) — Warm Obsidian + Amber-Gold 3-col filmstrip
    - `shot_02b_not_seo_agency_light.jpg` (`2720x1530`) — `90°` `"WE ARE NOT"` collage
    - `shot_04_715pm_homeowner_dark.jpg` (`1344x756`) — 7:15 PM at home
    - `shot_03_11am_tools_halftone_light.jpg` (`1344x756`) — 11 AM tools in hands
    - `shot_05b_called_another_dark.jpg` (`2720x1530`) — Right-flipped builder + crimson timeline
    - `shot_07_4pm_8pm_kitchen_light.jpg` (`2720x1530`) — 50/50 Light-vs-Dark split screen
    - `shot_08_google_craft_light.jpg` (`2720x1530`) — Warm Linen + Amber-Gold 3-Polaroids
    - `shot_09_no_bloat_team_light.jpg` (`2720x1530`) — Sage-Mist + Emerald `"Speak Danish"` reset
  - **Only 1 still missing on disk:** `shot_06_40min_drive_light.jpg` (`1:34` *"40 minutes out, wrong budget fit."* top-down route map — prompt ready in `loom-engine/blender/refs/VARIED_SHOT_PROMPTS.md`, and generated copy exists in user's Gemini session `46d130a3d0233934`).
- **Separated Layers for 2.5D Motion:** To get true `Z-space` parallax (sliding B&W Polaroids, glowing frosted Google badge, foreground tools gliding faster than grid paper), extract or generate clean separated PNG layers (especially for `shot_00` Chrome screen push-in, `shot_02` 3 cards, and `shot_08` dynamic prospect Polaroids) rather than leaving every scene as a single flat JPEG.
- **Audio Chain:** Two-pass FFmpeg EBU R128 loudnorm targeting **`-14 LUFS`** (`-14.8 LUFS` / `LRA ~2.3 LU`), keeping `calm_documentary_bed.wav` tucked cleanly under speech (`2 kHz` vocal clarity pocket) with crisp subtle `sfx_*.wav` hits on `0.15s` pre-roll transitions.

- **8 Additional Script-Aligned Visual Beats (Close Dead Holds & Highlight Key Claims Inside `0:07–4:25`):**
  - `0:07–0:15` (*"more work vs more selective"* — `shot_01b`): 2-card contrast (small patch job dimmed vs selective high-value build).
  - `1:08–1:18` (*"Danish-speaking receptionist that can answer 24/7"* — `shot_05a`): Dedicated Sage-Mist + Emerald visual explicitly announcing **"speaks fluent Danish"** (`"Taler dansk · 24/7"`) across Business Phone & Website channels.
  - `1:18–1:24` & `4:11–4:24` (*"handle interruption" / "interrupt halfway"* — `shot_05c`): Dual-waveform interruption graphic cutting cleanly mid-sentence.
  - `2:22–2:32` (*"just tell it the measurements and what the job involves... say it out loud"* — `shot_07b`): Voice-first carpenter rule + soundwave capsule (`"Just tell it the job, draft quote ready."` — **NO architectural sketches or diagrams**) flowing straight into the real `draft_quote_vat.png` app screenshot.
  - `2:54–3:06` (*"before and after photos... review link with one tap"* — `shot_08b`): Swappable Before/After wipe into `gbp_upload.png` + 1-tap review link phone pulse.
  - `3:27–3:37` (*"technical team behind the scenes"* — `shot_09b`): Break up the `shot_09` hold with a clean `"our team runs the tech behind it"` dark charcoal desk card showing a software engineer's laptop **visibly running real software code**.
  - `3:43–3:50` (*"information from your website"* — `shot_10`): Real Playwright capture of the prospect's homepage (with `shot_10` fallback) feeding into `ai_assistant.png`.
  - `4:02–4:10` (*"internal info **isn't** passed onto customers"* — `shot_11`): Symmetric `"PRIVATE · Internal Rules"` vs `"SHARED · Approved Only"` privacy firewall card synced with the corrected `"isn't"` subtitle.

---

## 6. Before Building — Ask First
Read the skills in priority order (Section 2), inspect `loom-engine/video/src/` + `loom-engine/blender/refs/`, and **ask the user any open creative or technical questions** (e.g., whether the upgraded Gemini frames have been dropped into `loom-engine/blender/refs/`, whether you should separate transparent layers for Remotion 2.5D rigs vs. short Veo micro-clips, and preferred subtitle positioning) **before writing production code**.
