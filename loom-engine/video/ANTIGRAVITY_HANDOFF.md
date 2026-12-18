# Antigravity Engineering Handoff — Scalix Elite V2 (`ScalixMasterLoomV2`)

**Last Updated:** 2026-12-13  
**Workspace Root:** `/Users/gaganrajput11/the final form/loom-engine/video`  
**Active Composition:** `ScalixMasterLoomV2` (`1920x1080`, `30 fps`, `8705` frames / `4:50.17`)  
**Pilot Prospect:** **Heide ApS** (`https://www.heide-aps.dk/`, Odense, CVR `35239197`, Mon–Fri `07:00–17:00`)  
**Master Voice/Video Source:** `/Users/gaganrajput11/Downloads/videooo/Scalix_Elite_Master_Edited.mp4` (staged at `public/video/Scalix_Elite_Master_Edited.mp4`, `290.17s`, `1620x1080`, `30 fps`)  
**NotebookLM Architecture Reference:** *Deterministic Video and SaaS Demo Engine Architecture* (`notebook://notebooks/c5c946f3-cc0b-4fd1-a7e2-b6a6d3b61194`, 11 sources)

---

## 1. Mission & Non-Negotiable Constraints

This project is a **Zero-GenAI, deterministic Remotion v4 + Three.js outreach video engine** for **Scalix Elite** (`Nordic-Omni` Danish trades/håndværker platform). Every frame must be deterministically rendered in code—no generative video/image models, no `Math.random()`, no CSS `transition` or `@keyframes`.

### Why V1 (`ScalixMasterLoom`) Was Rejected
1. **Felt like PowerPoint slides:** Flat 2D cards with hard cuts and no real 3D camera transitions or depth.
2. **Unreadable app UI:** Screenshots of `Nordic-Omni` were boxed too small to read Danish labels, toggles, or VAT figures.
3. **Broken Loom speaker behavior:** The speaker popped back to full screen between beats instead of letting the viewer watch the animated story.
4. **Harsh background audio:** The V1 procedural synth pad (`public/audio/ambient_bed.wav`) sounded tense/weird.

### Locked V2 Rules (DO NOT VIOLATE)
- **Strict Two-Mode Speaker Rule (`SpeakerMode`):**
  - `HIDDEN_STORY`: Used on **all narrative/story beats** (Google visibility, `19:15`/`11:00` missed calls, AI core, `40-min` wasted drive, `16:00` site vs. `20:00` kitchen table, GBP monolith, killing software bloat, CTA vault). The speaker `<OffthreadVideo>` is mounted `1x1` offscreen (`opacity: 0`) so narration audio plays continuously while the 3D animation owns 100% of the frame.
  - `LOOM_BUBBLE_MACRO_UI`: Used on **all real `Nordic-Omni` app walkthroughs**. The speaker is locked inside a **224x224 circular brass-ringed Loom bubble** at bottom-left (`bottom: 34px, left: 34px`) while the real app screenshot fills **86–90% of the 1920x1080 frame** with a tilted 3D macro camera zooming onto readable buttons/text.
  - **ZERO full-screen talking-head frames anywhere in `ScalixMasterLoomV2`.**
- **Iman Gadzhi 2025–2026 Tactile 3D Style DNA:**
  - Deep obsidian architectural stage (`#0A0C11`) with warm brass (`#D4A853`), muted steel blue (`#3B6EA5`), and crimson alert accents (`#C85A4B`).
  - Infinite 90-degree perspective 3D floor grid + exponential fog (`fogExp2`) + directional spotlights.
  - 10–15 fps `posterizeFrame()` tactile boil (`feTurbulence` + `feDisplacementMap`), subtle 35mm film grain + vignette, frosted-glass HUD panels, `evolvePath()` glowing SVG underlines/highlights, and velocity-driven directional whip-blur on transitions.
- **Calm Documentary Music:** Real commercial-safe music (`public/audio/calm_documentary_bed.wav`), never tense synths.

---

## 2. Architecture Decision Record (ADR)

Three rendering paths were evaluated:
- **Path A (Pure WebGL / Three.js for everything):** Rejected—rendering SaaS UI screenshots as WebGL textures causes subpixel aliasing and unreadable small Danish UI copy.
- **Path B (Pure CSS-3D / DOM):** Rejected—lacks true 3D lighting, perspective grids, fog, and architectural depth (recreates the V1 PowerPoint look).
- **Path C (SELECTED — Hybrid Synchronized `<ThreeCanvas>` + 2x CSS-3D Macro UI):**
  - Every `HIDDEN_STORY` beat renders a procedural Three.js 3D world via `@remotion/three` (`<ThreeCanvas>`) driven by `computeNullCamera()`.
  - Every `LOOM_BUBBLE_MACRO_UI` beat transitions via velocity whip-blur into a crisp 2x-authored DOM/CSS-3D `MacroUIWalkthrough` stage with synthetic cursor, `evolvePath()` spotlight rings, and the locked 224x224 Loom bubble.

---

## 3. Environment & Toolchain

### Local Binaries (Already Installed on This MacBook)
```bash
export PATH="$HOME/.gemini/users/user1/.local/node-v22.14.0-darwin-arm64/bin:$HOME/.gemini/users/user1/bin:$PATH"
```
- **Node.js:** `v22.14.0` (`darwin-arm64`) at `$HOME/.gemini/users/user1/.local/node-v22.14.0-darwin-arm64/bin`
- **FFmpeg:** Static ARM64 **FFmpeg 9.1** at `$HOME/.gemini/users/user1/bin/ffmpeg` (includes `libx264`, `aac`, `loudnorm`, `ebur128`, `blackdetect`, `freezedetect`, `silencedetect`).

### Exact Pinned Dependencies (`package.json`)
All `@remotion/*` packages are pinned with **no `^` carets** to avoid version-mismatch crashes:
- `remotion@4.0.242`, `@remotion/cli@4.0.242`, `@remotion/three@4.0.242`, `@remotion/paths@4.0.242`, `@remotion/transitions@4.0.242`, `@remotion/zod-types@4.0.242`, `@remotion/google-fonts@4.0.242`, `@remotion/layout-utils@4.0.242`
- `react@18.3.1`, `react-dom@18.3.1`, `typescript@5.6.3`, `zod@3.22.3`
- `three@0.170.0`, `@types/three@0.170.0`, `@react-three/fiber@8.17.10`, `@react-three/drei@9.121.3`, `@phosphor-icons/react@2.1.7`

### Critical Chromium / WebGL Operational Caveats
1. **Seatbelt Sandbox Crash (`EXIT=139`):** Running headless Chromium inside a restricted macOS Seatbelt sandbox segfaults due to blocked Mach-port IPC. Always execute `npx remotion render` / `scripts/render_v2_mac.sh` in an unrestricted MacBook Terminal or Antigravity shell with full macOS GPU/Mach-port access.
2. **Mandatory `--gl=angle` Flag:** Remotion 4.0 + Three.js on Apple Silicon requires `--gl=angle` to avoid blank/black WebGL frames.
3. **Chunked Rendering (`7 chunks`, `--concurrency=2`):** Rendering 8,705 Three.js WebGL frames in a single Chromium process risks memory leaks; `scripts/render_v2_mac.sh` splits the render into 7 safe chunks and concatenates them losslessly with FFmpeg (`-c copy`).

---

## 4. Complete File Map & Core Exports

| File | Lines | Role & Key Exports |
| :--- | ---: | :--- |
| `src/Root.tsx` | 76 | Registers `ScalixMasterLoomV2` (primary) and `ScalixMasterLoom` (V1 legacy); wires `defaultProps` including `calm_documentary_bed.wav` and `appScreenshots`. |
| `src/scenes/MasterV2.tsx` | 584 | `buildV2Beats(companyName)`, `ScalixMasterLoomV2`. Orchestrates all 15 beats synced to measured speech pauses, audio ducking, SFX triggers, 3D worlds, Macro UI, and `StrictLoomBubbleLayer`. |
| `src/camera/useNullCamera.ts` | 152 | `NullCameraState`, `posterizeFrame(frame, step)`, `computeNullCamera(opts)`, `macroSpring(frame, fps, delay)`. Null-stacked camera (`DriftNull` + `FocusNull` + `WhipNull`) outputting 3D `pos`/`lookAt` + directional `blurX`/`blurY`. |
| `src/three/Iman3DWorlds.tsx` | 458 | `WorldSceneId`, `Iman3DWorldLayer`. `<ThreeCanvas>` + `CameraSync` + `ArchitecturalFloorAndLights` + 8 procedural Three.js architectural worlds. |
| `src/components/TactileStage.tsx` | 562 | `SpeakerMode`, `ImanFilterDefs` (10 fps `feTurbulence` boil + directional blur), `FilmGrainAndVignette`, `ImanKineticHeadline`, `FrostedGlassPanel`, `MacroUIWalkthrough`, `StrictLoomBubbleLayer`. |
| `src/theme.ts` | ~80 | `THEMES`, `SPRINGS`, `VIDEO_FPS=30`, `VIDEO_WIDTH=1920`, `VIDEO_HEIGHT=1080`, `resolveAccent()`. |
| `src/types.ts` | ~120 | Zod schemas: `ProspectBundleSchema`, `TimelineAlignmentSchema`, `MasterVideoPropsSchema`. |
| `scripts/render_v2_mac.sh` | 87 | End-to-end MacBook pipeline: `tsc --noEmit` -> `preview` (30s) or `full` (7 chunks) -> lossless concat -> two-pass linear EBU R128 (`-14 LUFS`) -> Zenith QA (`ebur128`, `blackdetect`, `freezedetect`, 6x5 contact sheet). |

### Staged Public Assets (All Verified on Disk)
- `public/video/Scalix_Elite_Master_Edited.mp4` (`113 MB`, master narration + webcam)
- `public/audio/calm_documentary_bed.wav` (`53 MB`, `48 kHz` stereo, `4:50.44`)
- `public/audio/piano_magic_motive.mp3` (`1.5 MB`, CC0 1.0 Kevin MacLeod — Act 1 source)
- `public/audio/sweet_september.mp3` (`3.0 MB`, Mixkit Free License Arulo — Act 2 source)
- `public/audio/sfx_card_slide.wav` (`36 KB`), `sfx_phone_buzz.wav` (`61 KB`), `sfx_sub_whoosh.wav` (`52 KB`), `sfx_ui_click.wav` (`6.6 KB`)
- `public/app-ui/`: `inbox.png` (`93 KB`), `receptionist_toggle.png` (`154 KB`), `draft_quote_vat.png` (`108 KB`), `gbp_upload.png` (`377 KB`), `ai_assistant.png` (`98 KB`) (sourced from `/Users/gaganrajput11/the final form/qa-screenshots/zenith-2026-12-13/`)
- `public/prospect/heide-aps/prospect_bundle.json` & `public/timeline_words.json`

---

## 5. V2 15-Beat Timeline (Snapped to Speech Pauses)

Beat boundaries were snapped to exact natural pauses measured via FFmpeg `silencedetect` on `Scalix_Elite_Master_Edited.mp4` (`0.68s`, `38.08s`, `68.49s`, `92.15s`, `109.70s`, `126.63s`, `142.16s`, `160.68s`, `190.72s`, `207.68s`, `229.70s`, `251.06s`, `266.88s`, `289.86s`).

| # | Beat ID | Time (s) | Speaker Mode | 3D World / Macro UI Screenshot |
| :-: | :--- | :---: | :--- | :--- |
| 01 | `b01_google_hook` | `0.00 – 18.50` | `HIDDEN_STORY` | 3D World: `google_visibility` (Top 3 Map Pack monoliths vs. wireframe prospect) |
| 02 | `b01_visibility_ui` | `18.50 – 38.08` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `inbox.png` |
| 03 | `b02_missed_1915` | `38.08 – 55.50` | `HIDDEN_STORY` | 3D World: `missed_calls_clock` (`19:15`/`11:00` 3D clock + vibrating crimson phone) |
| 04 | `b02_ai_core` | `55.50 – 68.49` | `HIDDEN_STORY` | 3D World: `ai_receptionist_core` (Pulsating acoustic icosahedron + orbital rings) |
| 05 | `b02_receptionist_ui` | `68.49 – 92.15` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `inbox.png` |
| 06 | `b03_wasted_drive` | `92.15 – 109.70` | `HIDDEN_STORY` | 3D World: `wasted_drive_highway` (3D CatmullRom highway spline + van beacon) |
| 07 | `b03_toggle_ui` | `109.70 – 126.63` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `receptionist_toggle.png` |
| 08 | `b04_kitchen_vs_site` | `126.63 – 142.16` | `HIDDEN_STORY` | 3D World: `kitchen_vs_site` (`20:00` cold-blue stack vs. `16:00` brass quote monolith) |
| 09 | `b04_vat_quote_ui` | `142.16 – 160.68` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `draft_quote_vat.png` |
| 10 | `b05_gbp_3d` | `160.68 – 174.50` | `HIDDEN_STORY` | 3D World: `gbp_photo_monolith` (Orbiting job-site photo slabs + 5 glowing 3D stars) |
| 11 | `b05_gbp_ui` | `174.50 – 190.72` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `gbp_upload.png` |
| 12 | `b06_kill_bloat` | `190.72 – 207.68` | `HIDDEN_STORY` | 3D World: `kill_bloat_implode` (7 spinning app shards imploding into 1 obsidian cube) |
| 13 | `b06_assistant_ui` | `207.68 – 229.70` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `ai_assistant.png` |
| 14 | `b07_sandbox_ui` | `229.70 – 266.88` | `LOOM_BUBBLE_MACRO_UI` | Macro UI: `ai_assistant.png` |
| 15 | `b07_cta_vault` | `266.88 – 290.17` | `HIDDEN_STORY` | 3D World: `cta_vault_dial` (7-segment mechanical vault dial + CTA pedestal) |

---

## 6. Audio Architecture & Mastering

- **Music Bed (`public/audio/calm_documentary_bed.wav`):**
  - Act 1 (`0:00–1:16`): *Piano Magic Motive* (Kevin MacLeod, CC0 1.0)
  - Crossfade: `3.5s` smooth equal-power transition around `1:13–1:16`
  - Act 2 (`1:13–4:50`): *Sweet September* (Arulo, Mixkit Free License)
  - Pre-EQ: High-pass at `90 Hz` + `-3.5 dB` vocal clarity dip at `2 kHz` so the narrator's voice sits cleanly in front.
- **Mastering (`scripts/render_v2_mac.sh` Step 4):**
  - Two-pass linear FFmpeg `loudnorm` (`I=-14:TP=-1.5:LRA=11:linear=true`), `AAC 192k`, `48 kHz`, `-movflags +faststart`.

---

## 7. Verification Status (Honest Ground Truth)

### Already Verified & Passing
- `npx tsc --noEmit` -> **PASS (`exit 0`)**
- `npx remotion bundle src/index.ts` -> **PASS (`exit 0`)**
- `bash -n scripts/render_v2_mac.sh` -> **PASS (`exit 0`)**
- Zenith Static Anti-Slop Audit:
  - `0` occurrences of `Math.random()` in V2 files
  - `0` CSS `transition:` / `@keyframes` / `animate-` rules in V2 files
  - `0` `full_speaker` states in `MasterV2.tsx`
  - All 11 referenced video, music, SFX, and `Nordic-Omni` PNG assets verified on disk

### NOT YET Run (Must Be Executed by Antigravity / MacBook Terminal)
- **Actual WebGL Chromium Render (`preview` and `full`):** Blocked inside the prior agent's Seatbelt sandbox; ready to run immediately in Antigravity's unrestricted MacBook shell.
- **Visual Frame Inspection & Polish Loop:** Inspect `v2_sec02_preview.mp4` and `v2_qa_contact_sheet.jpg` once rendered.

---

## 8. Immediate Next Steps for Antigravity

### Step 1: Render the 30-Second Proof Slice First (~1–2 min)
Tests `b02_missed_1915` (3D world) -> `b02_ai_core` -> `b02_receptionist_ui` (Macro UI + Loom bubble):
```bash
bash "/Users/gaganrajput11/the final form/loom-engine/video/scripts/render_v2_mac.sh" preview
```
Output: `out/heide-aps/v2_sec02_preview.mp4`

### Step 2: Visually Inspect Keyframes Before Full Render
Extract 6–9 frames from `v2_sec02_preview.mp4` and inspect them visually to verify:
1. **WebGL 3D renders cleanly** (no blank/black `<ThreeCanvas>` frames, crisp floor grid & lighting).
2. **Macro UI text is razor-sharp & readable** (`inbox.png` fills ~88% of frame, highlight ring lands accurately on the target UI area, Loom bubble does not cover critical Danish UI text).
3. **Speaker rule holds 100%** (speaker is completely invisible in `b02_missed_1915` & `b02_ai_core`, and cleanly framed in the bottom-left 224x224 brass circle in `b02_receptionist_ui`).
4. **Audio balance feels calm & cinematic** (piano/lo-fi sits gently under voice, SFX hits on transitions without clipping).

### Step 3: Tune via `experiments.tsv` Ratchet Loop (If Needed)
Common high-leverage polish targets if Step 2 reveals any imperfections:
- **Camera zoom/pan coordinates on `MacroUIWalkthrough`:** Adjust `focusX`, `focusY`, `zoom` per beat in `src/scenes/MasterV2.tsx` so the macro camera lands dead-center on the exact Danish button/VAT figure mentioned at that timestamp.
- **Exact Word-Level Script Alignment:** `public/timeline_words.json` is already loaded in `Root.tsx`—if any beat drifts 1–2s early/late against the spoken line in `Scalix_Elite_Master_Edited.mp4`, snap `startSec`/`endSec` in `buildV2Beats()` to the exact word timestamp.
- **3D Lighting / Contrast:** Tune `spotLight` intensity or `fogExp2` density in `src/three/Iman3DWorlds.tsx` if any 3D world looks too dark or too bright on the contact sheet.
- **Loom Bubble Crop:** If the narrator's face in `Scalix_Elite_Master_Edited.mp4` is slightly off-center inside the 224x224 circle, adjust `objectPosition` / `scale` inside `StrictLoomBubbleLayer` in `src/components/TactileStage.tsx`.

### Step 4: Full 4:50 Chunked Render + Two-Pass Mastering + Zenith QA Gates
```bash
bash "/Users/gaganrajput11/the final form/loom-engine/video/scripts/render_v2_mac.sh" full
```
Outputs:
- `out/heide-aps/Scalix_Elite_V2_Iman3D_Mastered.mp4` (final `-14 LUFS` H.264 master)
- `out/heide-aps/v2_qa_contact_sheet.jpg` (6x5 visual audit grid across all 4:50)
- Automated gate logs: `ebur128` (`-14 ± 0.5 LUFS`, `TP <= -1.0 dBTP`), `blackdetect` (`0` black frames), `freezedetect` (`0` frozen stretches).
