# Animator Loom — Master Workflow & Production Architecture

> **Purpose:** Turn one `4:50` Danish-contractor outreach recording (`Scalix_Elite_Master_Edited.mp4`) into an endlessly reusable, high-retention **Iman Gadzhi-caliber personalized Loom engine** for Scalix Elite (`Nordic-Omni`) — where every visual cue snaps to the narrator's exact spoken words, every prospect gets fresh 2x screenshots of the live app showing *their* company name, and zero frames look like sterile PowerPoint slides or plastic AI stock.

---

## 1. What We Are Actually Building (Core Vision)

Danish residential construction owners (*tømrere, murere, tagdækkere, renovering*) are practical, skeptical of marketing hype, and watch outreach videos on mobile between jobs or at the kitchen table.

To hold their attention for 4 minutes and 50 seconds:
1. **The story must feel visceral, human, and familiar — not abstract.** When you talk about a homeowner searching Google at `19:15`, a carpenter on scaffolding at `11:00`, a wasted `40-minute` van drive, or quoting at the kitchen table at `20:00`, the viewer must immediately *feel* that moment on screen.
2. **Never use glossy plastic AI stock humans.** Following our analysis of authentic Iman Gadzhi edits (`Xin0XtqXzys`, `87LtRTPkFXs`, `UH4l4QjHDOQ`), story beats use **moody dark-obsidian + warm-amber graphic-novel illustrations** isolated in radial vignettes with **40% pure-black negative space** — paired with crisp 3D-tilted frosted glass cards, curved `evolvePath()` arrows, synthetic cursor clicks, and editorial serif + geometric sans typography.
3. **Speaker presence follows emotional rhythm (`Story` vs. `Proof` vs. `Human Trust`).**
   - **`HIDDEN_STORY` (Immersion):** When painting a pain or story vignette, the speaker slides/cuts off-screen completely so the visual story owns 100% of the frame.
   - **`A_ROLL_RETURN` (Trust & Empathy):** When finishing a story or making a blunt founder promise (*"We're not an SEO agency"*, *"You're still running the business"*, *"What it won't do on its own"*), the speaker returns cleanly in full/framed A-roll with subtle lower-third amber glass callouts.
   - **`LOOM_BUBBLE_MACRO_UI` (Proof):** When demonstrating `Nordic-Omni`, the speaker sits locked inside a `224x224` brass-ringed circular Loom bubble (bottom-left) while the real 2x Retina app fills ~88% of the screen and a macro camera zooms straight onto the exact Danish button, call summary, toggle, or `25% moms` VAT line spoken about.
4. **Build it once, customize per prospect in 15 seconds.** The 8 illustrated story plates and recurring leather field-book prop work for **every** residential construction business in Denmark. Only the company metadata and the **5 live Nordic-Omni 2x screenshots** swap per prospect via `scripts/customize_prospect_ui.py`.

---

## 2. Three Creative Approaches Evaluated (Why Hybrid V3 Wins)

| Approach | How It Works | Strengths | Fatal Flaws | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **A. Pure Coded Three.js (`V2`)** | Procedural cubes, cylinders, and wireframes in `@remotion/three` | 100% deterministic, fast to tweak | Looks like sterile programmer geometry ("V2 felt lifeless & cheap") | **Rejected** for story characters/scenes |
| **B. Full AI Video Everything (`Veo`/`Seedance` only)** | Generate full 4:50 video clips for every sentence | Organic character movement | Uncontrollable text hallucinations, incompatible with live app UI, expensive/slow to customize per prospect | **Rejected** as standalone |
| **C. Hybrid Animator Loom (`V3` Selected)** | **8 reference-chained dark graphic-novel plates** (optionally 2–3 short Veo hero loops with no music) + **Word-Synced Remotion V3 Engine** + **Per-Prospect Live 2x App Screenshots** | Cohesive single-studio Iman look; razor-sharp typography & UI buttons; instant per-prospect branding; exact millisecond sync to spoken words | Requires 1 clean batch of reference-chained illustrations upfront | **Selected Production Standard** |

---

## 3. How a Real Editor Paces This Video (Motion & Timing Grammar)

A human retention editor does **not** drop one graphic every 15 seconds. Every second obeys 6 rules:

1. **The Pre-Roll Rule (`-0.18s` / `5 frames`):** Never trigger a popup *after* the narrator already said the number. Trigger animations `4–6 frames` *before* the spoken word lands so the visual snaps into readable rest right as the ear hears `"19:15"`, `"40 minutes"`, or `"25% moms"`.
2. **Every 2–4 Seconds Must Shift State:** Even inside a 15-second story scene, never sit still on a static image:
   - `t + 0.0s`: Velocity whip-blur + illustrated scene enters with continuous slow Z push-in.
   - `t + 2.5s`: Key spoken word fires a squircle icon or frosted stat pill (`fast-start, heavy ease-out`).
   - `t + 5.5s`: Spotlight/bloom shifts + curved white `evolvePath()` arrow draws toward handwritten script callout.
   - `t + 8.5s`: Old cards push back into shallow DOF blur (`rack focus`) as the punchline locks sharp.
3. **Micro-Breath Before Impact:** Leave `0.3s–0.5s` of clean A-roll or quiet contrast right before a major pivot (`"Now here's another one"`, `"You're still running the business"`).
4. **Overlapping-Speed Match Cuts:** Never let a camera ease to zero velocity before cutting. Overlap the acceleration tail of Beat A with the deceleration head of Beat B across a `3–4 frame` directional motion blur (`0px -> 12px -> 0px`).
5. **Tactile Dual-Framerate Contrast:** Run camera pans, zooms, and rack-focus smoothly at `30 fps`, while quantizing hand-drawn arrow wobble (`feTurbulence`), paper jitter, and 35mm grain/dust overlays to `12 fps` (`posterizeFrame(frame, 2)` or `3`).
6. **One Soundtrack Rule (`-14 LUFS`, 2 kHz Vocal Pocket):** Calm documentary music (`calm_documentary_bed.wav`) ducks smoothly underneath voiceover; SFX (`whoosh`, `click`, `phone buzz`, `paper flip`) hit only on intentional state transitions; zero competing music from video clips.

---

## 4. Word-Synced Narrative Cue Map (Verified Against `timeline_words.json`)

Timestamps below come directly from the Whisper alignment of `Scalix_Elite_Master_Edited.mp4` (`928 words`, `290.17s`).  
**Locked Palette (60/30/10 Amber/Brass):** `60% #0B0906` obsidian-amber · `30% #F2E8DF` warm parchment/white · `10% #D4A853 / #E59A24` luminous amber glow.  
**Recurring Chapter Constant:** Dark leather contractor field book (`CH-00` closed -> opens cleanly -> `CH-01..CH-06` unscrambling chapters).

### INTRO (High Density: 6 Visual Shifts in First 38s)
- **`0.00s – 2.80s` | `CH-00` Fieldbook Reveal (`HIDDEN_STORY`)**
  - *Audio:* *"See, even when someone recommends your business to a friend or neighbor..."*
  - *Visual:* Top-down closed dark leather contractor book (`00_fieldbook_closed.png`) snaps open (`00_fieldbook_open.png`) on the first cadence beat; dust motes drift through warm amber desk light.
- **`2.80s – 15.80s` | `ILL-01` Google Search Vignette (`HIDDEN_STORY`)**
  - *Audio:* *"...they are still going to search you on **Google (`6.48s`)**... whether looking for work or more selective..."*
  - *Visual:* Graphic-novel homeowner on sofa with phone (`01_homeowner_search.png`). At **`6.30s`**, a glowing amber Search pill + `94%` frosted glass card snaps in on the right black negative space (`word-by-word` blur reveal).
- **`15.80s – 21.10s` | `ILL-01-LIST` 3 Rapid Proof Triggers (`HIDDEN_STORY` / Dynamic Overlay)**
  - *Audio:* *"An active profile of **real project photos (`16.46s`)**, **genuine reviews (`17.42s`)**, and **being responsive (`18.68s`)**."*
  - *Visual:* Three glossy amber-bordered squircle icon cards pop in sequence at **`16.25s`** (Camera), **`17.25s`** (5 Stars), **`18.50s`** (Bolt) with synthetic cursor glints and subtle click SFX — identical to `87LtRTPkFXs` card choreography!
- **`21.10s – 29.00s` | `A-ROLL-01` Founder Reality Check (`A_ROLL_RETURN`)**
  - *Audio:* *"Really it's just finding the time... we are **not any SEO company (`25.12s`)** or marketing agency trying to sell you ads or leads."*
  - *Visual:* Clean speaker A-roll cut-in (`motion-blurred` slide entry); at **`24.90s`**, a frosted crimson-amber lower-third pill slides across reading `NO SEO AGENCY FLUFF`.
- **`29.00s – 38.08s` | `UI-01` Live Enquiry Command (`LOOM_BUBBLE_MACRO_UI`)**
  - *Audio:* *"...make better use of inquiries you are already getting, while making things easier for you and your **team (`37.12s`)**."*
  - *Visual:* Speaker docks smoothly into `224px` brass Loom bubble; 2x **`inbox.png`** (`[COMPANY]` customized) zooms in 3D macro perspective onto live qualified cards.

### BODY — SECTION 02: MISSED CALLS (`38.08s – 92.15s`)
- **`38.08s – 40.20s` | `CH-02` Fieldbook Chapter (`HIDDEN_STORY`)**
  - *Audio:* *"Now imagine a homeowner at **7:15 (`39.86s`)** **tonight (`40.62s`)**..."*
  - *Visual:* Macro parchment book flips/unscrambles line `02 · 19:15 & 11:00 MISSED CALLS` (`0.2s` pen-scratch SFX).
- **`40.20s – 50.80s` | `ILL-02` The 19:15 Homeowner (`HIDDEN_STORY`)**
  - *Audio:* *"...finally have time to sort out their roof/renovation... most contractors already finished for the day."*
  - *Visual:* Illustrated homeowner at oak dining table at twilight (`02_evening_1915.png`) sliding toward camera; bold **`19:15`** amber display badge + curved arrow pointing to ringing smartphone on the table (`40.4s`); fades to crimson tint at `47.5s` (*"already finished"*).
- **`50.80s – 67.80s` | `ILL-03` The 11:00 Rooftop Job (`HIDDEN_STORY`)**
  - *Audio:* *"And if they call you at **11 (`51.74s`)** in the morning... **site (`55.02s`)** inspection or tools in hands... spoken to another contractor."*
  - *Visual:* Carpenter on timber roof framing (`03_onsite_1100.png`). At **`51.55s`**, **`11:00 · ON SITE`** pops in; at **`57.7s`**, subtle amber buzz-ring radiates from pocket phone; at **`62.4s`**, rack-focus blurs illustration and pops a clean frosted pill: `MISSED CALL -> COMPETITOR`.
- **`67.80s – 92.15s` | `UI-02` 24/7 Danish Receptionist (`LOOM_BUBBLE_MACRO_UI`)**
  - *Audio:* *"...**24/7 (`73.02s`)**... **website (`78.16s`)**... handle **interruption (`79.48s`)**... **budget (`88.80s`)**..."*
  - *Visual:* Macro `inbox.png` (`[COMPANY]`). Sequential feature pills dock alongside the Loom bubble right on each spoken noun: `24/7 DANISH` (`72.8s`) -> `PHONE + WEB` (`78.0s`) -> `INTERRUPTION-PROOF` (`79.3s`) -> `SCOPE · POSTCODE · BUDGET` (`88.6s`).

### BODY — SECTION 03: WASTED SITE VISITS (`92.15s – 128.98s`)
- **`92.15s – 109.20s` | `CH-03` + `ILL-04` The 40-Minute Van Drive (`HIDDEN_STORY`)**
  - *Audio:* *"You drive **40 (`94.22s`)** minutes out... homeowner's **budget (`98.62s`)** never going to work... before you get in the **van (`108.74s`)**?"*
  - *Visual:* Macro book `03 · WASTED SITE VISITS` (`92.15s–93.8s`) -> cuts to dark misty van driving scene (`04_van_drive_40min.png`) with slow forward road-parallax push-in. **`40 MIN OUT -> 80 MIN LOST`** counter rolls up at **`94.0s`**; budget warning badge hits at **`98.4s`**.
- **`109.20s – 125.70s` | `UI-03` Instant Inbox & Toggle (`LOOM_BUBBLE_MACRO_UI`)**
  - *Audio:* *"...qualifying enquiries + **call recordings (`116.38s`)**... just **switch (`122.16s`)** AI receptionist off..."*
  - *Visual:* **`receptionist_toggle.png`** (`[COMPANY]`). Synthetic cursor glides to the status card at `116.2s`, then clicks the AI switch toggle right at **`122.0s`** with crisp `sfx_ui_click.wav`.
- **`125.70s – 129.20s` | `A-ROLL-02` Founder Reassurance (`A_ROLL_RETURN`)**
  - *Audio:* *"You're still **running (`126.96s`)** the business. That's not changing."*
  - *Visual:* Clean 3.5-second A-roll cut-in (`"YOU'RE STILL IN CONTROL"` lower-third bar) — human reset before the quoting chapter.

### BODY — SECTION 04: EVENING QUOTING (`129.20s – 160.30s`)
- **`129.20s – 141.90s` | `CH-04` + `ILL-05` 16:00 vs 20:00 Kitchen Table (`HIDDEN_STORY`)**
  - *Audio:* *"Finishing on **site (`132.12s`)** at **4 (`132.80s`)** shouldn't mean another shift at kitchen table at **8 (`135.64s`)**..."*
  - *Visual:* Tired contractor over kitchen table (`05_kitchen_2000.png`). Split metric comparison animates at **`132.6s`** (`16:00 SITE DONE`) vs **`135.4s`** (`20:00 KITCHEN SHIFT`) with curved arrow crossing out the `20:00` shift.
- **`141.90s – 160.30s` | `UI-04` Voice/Photo Quote + 25% Danish VAT (`LOOM_BUBBLE_MACRO_UI`)**
  - *Audio:* *"Say out loud, type **notes (`149.66s`)**, take a **photo (`150.80s`)**... **Danish VAT (`155.36s`)**... without your **approval (`159.42s`)**."*
  - *Visual:* **`draft_quote_vat.png`**. Three rapid squircle input chips (`VOICE`, `NOTES`, `PHOTO`) pop at `147.5s / 149.5s / 150.6s`, followed by zoom on `inkl. 25% moms` (`155.1s`) and amber shield pill `OWNER APPROVAL REQUIRED` (`159.2s`).

### BODY — SECTION 05: GOOGLE BUSINESS PROFILE (`160.30s – 190.20s`)
- **`160.30s – 173.50s` | `CH-05` + `ILL-06` Craftsmanship on Google (`HIDDEN_STORY`)**
  - *Audio:* *"...**Google profile (`162.24s`)**... hard work on **site (`165.40s`)**... **Google Business Profile (`171.66s`)**."*
  - *Visual:* Modern Danish brick & zinc house extension glowing at dusk (`06_finished_extension.png`), slow tilt-pan + `5.0 ★ LIVE PROOF` frosted badge popping in at `171.4s`.
- **`173.50s – 190.20s` | `UI-05` Before/After + 1-Tap Review (`LOOM_BUBBLE_MACRO_UI`)**
  - *Audio:* *"Drop before & after **photos (`175.20s`)**... job **wraps (`179.88s`)**, **1-tap** review link... look you up on **Google (`186.82s`)**."*
  - *Visual:* **`gbp_upload.png`** (`[COMPANY]`). Cursor selects photo-drop area (`175.0s`) and hovers 1-tap review action (`182.8s`).

### BODY — SECTION 06: KEEP IT SIMPLE (`190.20s – 216.80s`)
- **`190.20s – 207.20s` | `CH-06` + `DYN-01` Kill Software Bloat (`HIDDEN_STORY`)**
  - *Audio:* *"Last thing you want is another system... kept things **simple (`196.36s`)**... talk to it like someone on your **team (`206.78s`)**."*
  - *Visual:* Pure `#06070A` canvas **Dynamic Conceptual Design** (built razor-sharp in Remotion + concentric amber glow): 6 muted grey cluttered software cards collapse inward into one glowing **Nordic-Omni Amber Hub**, revealing handwritten script callout `No new dashboard to learn`.

### SECTION 07: LIVE SANDBOX & HONEST CLOSE (`216.80s – 290.17s`)
- **`207.20s – 266.60s` | `UI-06` Pre-Loaded Assistant & Live Test Call (`LOOM_BUBBLE_MACRO_UI`)**
  - *Audio:* *"...**below (`221.88s`)** this video... from your **website (`225.90s`)**... **5 to 10 (`227.94s`)** minutes... tap the **mic (`234.68s`)**, speak **Danish (`235.72s`)**... give your receptionist a **test (`253.26s`)** call..."*
  - *Visual:* **`ai_assistant.png`** (`[COMPANY]` customized). Cursor pulses over mic (`234.5s`), displays `PRE-LOADED FROM YOUR SITE` badge (`225.7s`), `5–10 MIN SETUP` pill (`227.7s`), and downward pointing animated indicator (`TRY IT BELOW`).
- **`266.60s – 290.17s` | `A-ROLL-CTA` Honest Disclaimer + Human Team Handoff (`A_ROLL_RETURN`)**
  - *Audio:* *"...note on what our quoting system **won't (`270.08s`)** do on its own... like a **hand (`279.44s`)** from us, our **team (`281.24s`)** can step in..."*
  - *Visual:* Speaker returns cleanly on warm dark-lit studio A-roll (motion-blur transition out of the UI) with understated serif lower-third card: `TRANSPARENT LIMITS · HUMAN TEAM BEHIND IT`, ending on calm hold with subtle CTA arrow pointing down below the player.

---

## 5. End-to-End Execution Checklist (Every New Prospect)

```text
[1] ONE-TIME ASSET BANK (Reusable Across All Prospects)
    ├── timeline_words.json          <- Generated via Whisper (928 words aligned)
    ├── public/stories/00..06*.png   <- Generated ONCE via Gemini (reference-chained)
    └── public/audio/*.wav           <- Calm documentary bed + click/whoosh/buzz SFX

[2] PER-PROSPECT CUSTOMIZATION (~15s per company)
    python3 scripts/customize_prospect_ui.py \
      --company "<Company Name>" \
      --slug "<prospect-slug>" \
      --city "<City>" \
      --sync-app-ui
    -> Produces public/prospect/<slug>/app-ui/{inbox,receptionist_toggle,draft_quote_vat,gbp_upload,ai_assistant}.png
       with <Company Name> live-injected into your real Nordic-Omni UI!

[3] PREVIEW & MASTER RENDER (Remotion + Two-Pass EBU R128 + Zenith QA)
    bash scripts/render_v2_mac.sh preview   # Fast 30s visual check before full 4:50
    bash scripts/render_v2_mac.sh full      # 7 WebGL/3D chunks -> -14 LUFS master -> 6x5 QA sheet
```
