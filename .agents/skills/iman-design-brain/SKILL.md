---
name: iman-design-brain
description: Designs Iman Gadzhi-style visual frames, color palettes, typography layouts, and image-generation prompts (for Gemini / GPT Image 2 or Higgsfield) from an edit plan. Use whenever the user asks to design scenes, extract the 60/30/10 video color palette, generate static keyframes, or convert planned video beats into image prompts.
---

# Iman Gadzhi Design Brain (Visual & Prompt Architect)

## Goal
Translate every planned `Scene ID` from `iman-editor-brain` into cohesive, brand-locked visual designs and exact image-generation prompts that look like a single studio production team created the entire video.

## Required Reference
Always consult `references/visual-design-system.md` for exact 60/30/10 color formulas, the 4 Figma design categories, lighting/glow rules, and prompt templates.

## Step-by-Step Execution Workflow
1. **Lock the Master Video Color Palette (60/30/10 Rule)**:
   - Ask for (or inspect) the raw footage background lighting/practical accent color (e.g., red LED tube, cobalt blue rim light, amber lamp).
   - Generate the locked 3-tier palette:
     - **60% Dark Dominant Base**: Deep dark tinted charcoal/shadow derived from the accent.
     - **30% Light Neutral Variant**: Warm off-white / textured cream for paper, primary typography, and soft specular highlights.
     - **10% Vibrant Accent Color**: Saturated luminous accent for rim lights, focal point glows, underlines, and active UI indicators.
   - Never deviate from this palette across any scene in the project.
2. **Classify Each Scene Into Its Sub-Layout**:
   - **Type 1 — On-Screen Overlay** (Bottom text+icon, Side-by-side objects, Bottom graph/progress bar, Half-screen graphic, Lower-third gauge)
   - **Type 2 — Full-Screen UI / Dynamic Design** (Text-focus w/ 1 highlighted word, 2-object comparison, 1-object + text, Complex concentric geometry / dark VFX concept)
   - **Type 3 — Illustrated Cinematic Art** (Single character close-up, Environmental crowd/group scene, Character + Edge Text on black negative space, Physical chapter prop)
   - **Type 4 — 3D Animation Scene** (Minimalist studio sweep + single 3D hero + rounded dark pill caption)
3. **Enforce Visual Continuity (Reference Chaining)**:
   - For **multi-shot sequences** (e.g., `ILL-01A` -> `ILL-01B` -> `ILL-01C`), explicitly instruct the image tool to attach the **first generated image as a style reference** for every subsequent shot.
   - For **transformational animations** (e.g., `CH-00` closed -> open notebook, `CH-01` scribbled -> unscrambled), generate **Start Keyframe (Frame A)** AND **End Keyframe (Frame B)** using Frame A as the strict image reference.
4. **Draft Production Prompts**:
   Output `Scene ID`, `Archetype / Sub-Layout`, `Reference Image Input`, `Aspect Ratio` (`16:9`), and `Exact Image Generation Prompt`.

## Guardrails & Constraints
- **Text Legibility**: Specify exact spelling in quotation marks, font style, and exact placement on pure dark negative space.
- **Depth Framing**: On top-down/tabletop or room scenes, include subtle darkened foreground/edge objects for depth of field.
- **No Cluttered Midtones**: Keep backgrounds deep dark (60% rule) so the 10% glowing accent and 30% warm light pop instantly.
