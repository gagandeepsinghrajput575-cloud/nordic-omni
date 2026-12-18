# Reverse-Engineered Editing Style Spec (`Seen` / `Inferred` / `Unknown`)

**Source Analyzed:** `media_1797194995311_f2907131.mp4` (`27.97s`, `720x1280`, `30 fps`)  
**Main Production Skill Installed:** `.agents/skills/cinema-skill/SKILL.md` (with `references/blender-playbook.md` & recipe library)

---

## 1. Measured Evidence (`Seen`)
- **Speaking Pace:** `76` words in `27.97s` = **`163.0 WPM`** (no dead air).
- **Cut Cadence (`ffmpeg` scene-change > `0.22`):** `13` cuts at `0.00s`, `4.90s`, `6.13s`, `8.87s`, `11.70s`, `14.93s`, `17.47s`, `20.57s`, `21.90s`, `23.27s`, `24.07s`, `25.00s`, `25.73s` -> **avg `2.15s` per shot**, accelerating to **`0.8s–1.3s`** rapid cuts in the final 7 seconds.
- **Audio Mix (`ebur128`):** Integrated **`-14.8 LUFS`**, **`LRA: 2.3 LU`** (tight, compressed voiceover + crisp SFX hits).
- **Color Worlds (alternating Light vs. Dark):**
  - **Light Paper Grid Canvas:** `#BEBEBE` – `#C3C3C3` background, `#908F8F` grid/shadow, `#2B2324` dark ink type, vivid **crimson red** highlight bar/marker accent.
  - **Dark Studio / Charcoal Canvas:** `#161717` – `#222222` charcoal backdrop, `#FFFFFF` glowing script/sans type, **crimson red** impact words (`"It is a pacing"`).
- **Typography & Effects:**
  - Zero text wobble/twitch; every letter is razor-sharp.
  - Combines **3 font roles**: flowing script (`"Alex Hormozi's"`, `"It's not decoration"`), heavy geometric sans (`"$100 million hook"`, `"You see the bold text"`), and dense small supporting paragraph text (`f_014.png`) creating "information density".
  - Subtle **RGB chromatic aberration** on foreground 3D edges/cards + soft vignette + blurred foreground shapes passing the lens.

## 2. Reasoned Design Principles (`Inferred`)
1. **Visual Pre-Roll Rule:** Visual enters `~0.15s–0.25s` *before* the spoken word (*"The visual hits your eye before the word hits your ear"*).
2. **2-Signal Stacking:** Pairs a physical/3D visual metaphor (metallic hook dropping, puzzle pieces held by hands, spinning diamond) alongside crisp on-screen text simultaneously.
3. **Never Stay in One Dark Void:** Alternates **bright textured paper** -> **dark charcoal studio** -> **bright collage** -> **pure black kinetic typography** so the viewer's eye resets every 3–5 seconds.

## 3. Unknowns (`Unknown` from MP4 pixels alone)
- Exact NLE/3D software used for the original clip (After Effects vs. Blender + AE) and exact proprietary font filenames.

---

## 4. How We Pair This With `cinema-skill` + Colab T4
1. **Agree on 1 reference frame first** (via Gemini / Nano Banana) before building any 3D shot.
2. **Write the `cinema-skill` Shot Brief** matching our target recipe (`recipes-case-file-series.md`, `recipes-ui-widgets.md`, `recipes-product-and-brand.md`, `recipes-maps-and-data.md`).
3. **Build in Blender Cycles (Colab T4 GPU)** with alternating **bright architectural paper/desk worlds** and **moody dark studio worlds**, crisp `0.15s` pre-roll word sync, subtle lens DOF, and **zero twitching text**.
4. **Render 1 test still -> approve -> render PNG sequence -> assemble final edit with subtitles.**
