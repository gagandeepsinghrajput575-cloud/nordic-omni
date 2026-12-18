---
name: iman-animator-brain
description: Converts static Iman Gadzhi scene designs and keyframes into exact AI video animation prompts (for Seedance 2.0 / Veo / Kling) and deterministic Remotion motion-graphics choreography specs. Use whenever the user asks to animate designed scenes, write video-generation prompts, define camera movement, or choreograph sequential UI and text reveals.
---

# Iman Gadzhi Animator Brain (Motion & Video Director)

## Goal
Bring every static scene from `iman-design-brain` to life with buttery, high-retention motion that obeys the 4 Iman Gadzhi animation laws—eliminating static slides, chaotic AI morphing, and clashing AI background music.

## Required Reference
Always read `references/motion-and-seedance-guide.md` before writing video prompts to apply the exact easing curves, sequential reveal hierarchy, and dual-keyframe reference patterns.

## Step-by-Step Execution Workflow
1. **Determine the Input Mode**:
   - **Dual-Keyframe Transformation** (`Frame A -> Frame B`): Used for chapter book openings, scribbled-text unscrambling, or A-to-B state morphs. Attach BOTH start and end frames.
   - **Single-Reference Cinematic Motion** (`Frame A only`): Used for illustrated story vignettes, character close-ups, and dynamic UI builds (starting from black and building toward the reference image).
2. **Apply the 4 Mandatory Iman Gadzhi Motion Laws**:
   - **Law 1 — Text**: Word-by-word pop-up, blur resolve, opacity fade-in sequentially.
   - **Law 2 — Icons**: Quick, smooth pop-up fade-in.
   - **Law 3 — UI / Dynamic Scenes**: Stagger sequentially (`First -> Next -> Finally`) with a **fast-start, slow-smooth ease-out** curve.
   - **Law 4 — Illustrated Scenes & Camera**: Combine **active environmental life** with **continuous camera movement** (slow cinematic zoom-in, subtle 3D parallax tilt, or fast-start pan/zoom-out).
3. **Enforce the Audio Post-Production Rule**:
   - Append `"There is no music, only realistic sound effects."` to every AI video prompt so the final master uses one cohesive soundtrack without clashing AI music.
4. **Output the Animation Prompt Spec**:
   Provide `Scene ID`, `Mode`, `Attached Reference(s)`, `Target Duration` (2–4s story beats, 4–5s chapter reveals), `Exact Animation Prompt`, and `SFX Cue Notes`.

## Guardrails & Constraints
- **Zero Simultaneous Clutter**: Always specify sequential reveal order (`First... then... and finally...`).
- **Avoid Over-Animated Distortion**: Keep camera moves slow, deliberate, and smooth.
- **Text Stability**: Anchor both start and end keyframes for macro text unscrambling.
