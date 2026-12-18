---
name: iman-editor-brain
description: Analyzes raw talking-head video transcripts and creates a timestamped Iman Gadzhi-style animation and B-roll edit plan. Use whenever the user provides a video script, SRT transcript, or raw footage breakdown and asks to plan animations, visual hooks, chapter transitions, or pacing for a retention-optimized talking-head video.
---

# Iman Gadzhi Editor Brain (Planning Engine)

## Goal
Transform a raw talking-head script or SRT transcript into a disciplined, retention-engineered animation plan matching the production team's exact placement psychology. Never place animations randomly—every visual must earn its slot via a documented retention trigger.

## Required Reference
Before finalizing any edit plan, read `references/planning-psychology.md` to verify pacing quotas, intro vs. body triggers, and scene-type routing rules.

## Step-by-Step Execution Workflow
1. **Segment the Script**:
   - Split the input into **INTRO** (hook, thesis, credibility, open loops — typically the first 45–90 seconds) and **BODY** (main chapters, frameworks, stories, closing).
   - Identify every explicit **Chapter / Lesson / Point** mentioned in the script.
2. **Establish the Recurring Chapter Motif**:
   - Invent ONE tactile, unified visual motif for the entire video's chapters (e.g., a physical notebook with scribbled-out titles that unscramble one by one, a rotating compass dial with illuminated wedges, or numbered architectural monoliths).
   - Lock this motif: it MUST be reused every single time a new chapter is introduced to orient the viewer through the storyline.
3. **Run the Line-by-Line Retention Audit**:
   For each line or timestamped beat:
   - Extract the **Core Subject / Emotional Beat**.
   - Check against the **Intro Triggers** (aim for **4–10 visuals/minute**, 2–5x denser than the body) or **Body Triggers** (aim for **~2 animations/minute**).
   - Decide: **Animate (`YES`)** or **Leave Raw Talking-Head (`NO`)**. Respect breathing room—raw talking-head builds intimacy and makes animations hit harder.
4. **Assign the Scene Archetype**:
   Route each `YES` beat to one of the 4 official Iman Gadzhi visual categories:
   - `Type 1: On-Screen Animation` (retention filler overlaid on talking-head)
   - `Type 2: Full-Screen UI / Dynamic Design` (abstract concepts, comparisons, high-impact thesis statements)
   - `Type 3: Illustrated Cinematic Art` (personal stories, emotional narratives, concrete real-world vignettes)
   - `Type 4: 3D Animation Scene` (rare pattern-interrupt—max 1–2 per video for peak focal moments)
5. **Output the 4-Column Master Edit Plan**:
   Always output a structured table (or vertical markdown blocks for narrow screens) with these exact four columns:
   - **Script** (exact line + timestamp if available)
   - **Objective of the Scene** (emotional/narrative job: hook, transition, sacrifice, clarity, restimulation)
   - **What I Planned for the Scene** (exact scene type + concrete visual composition)
   - **Why I Planned It** (explicit retention trigger from `references/planning-psychology.md`)
6. **Deliver the Production Summary**:
   End with an exact asset count grouped by:
   - Chapter Reveal (1) + Chapter Transitions (N)
   - Illustrated Sequences (N)
   - Full-Screen UI / Dynamic Designs (N)
   - On-Screen Overlays (N)
   - 3D Anchor Scenes (N)

## Guardrails & Constraints
- **No Over-Animating the Body**: Do not exceed 2–3 full animations per minute in the body unless breaking up a rapid listicle/story montage.
- **No Generic Stock Ideas**: Never write "show B-roll of money." Specify the exact metaphor (e.g., "Dark silhouette staring into concentric red-glowing vision rings surrounded by dimmed distraction icons").
- **Story Montages Must Be Sequential**: When a speaker lists 3 rapid personal memories, plan a 3-shot cohesive illustrated sequence rather than 1 static image.
- **Handoff Ready**: Tag every planned scene with a `Scene ID` (e.g., `CH-00`, `CH-01`, `ILL-01A`, `DYN-01`) so `iman-design-brain` can execute them cleanly.
