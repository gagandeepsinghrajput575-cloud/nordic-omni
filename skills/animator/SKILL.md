---
name: animator
description: Use for deterministic programmatic product demos, launch films, kinetic typography, procedural sound and render QA.
---

# Animator (Zero-GenAI Programmatic Video & Personalized SaaS Demo Engine)

Apply this workflow to the video deliverable. Follow the project Git and working-tree safeguards in AGENTS.md when running experiments. Verify engine licensing before selecting a renderer.

Build, iterate, and verify broadcast-grade personalized SaaS product demos, launch films, and kinetic-typography explainers 100% deterministically in code without a single generative AI image, video, avatar, voice, or music model. Treat video production as a pure deterministic function `f(frame, props, seed) -> pixels` plus mathematical DSP audio synthesis.

## When to Use

- Building personalized prospect demo videos that fuse personal photos, crawled website brand tokens, and live 2x Retina product UI captures.
- Creating studio-caliber SaaS launch films, feature walkthroughs, CLI demos, or data-driven kinetic-typography explainers in Remotion v4, HyperFrames, Motion Canvas, or Playwright + CDP + FFmpeg.
- Converting interactive React/Tailwind UI libraries (shadcn/ui, Magic UI, Aceternity UI, Motion Primitives, Recharts, Three.js, Rive) into flicker-free, frame-driven video components.
- Generating zero-GenAI procedural UI sound effects, beat-synced scores, two-pass FFmpeg EBU R128 masters, or running automated visual/audio QA gates.
- Rescuing generic, flat, or "vibe-coded" programmatic videos through autonomous experimentation and visual verification.

## 1. Engine Selection & Licensing Matrix

Choose the deterministic renderer before scaffolding. All four engines share the identical Playwright ingestion, Sharp/smartcrop photo pipeline, and FFmpeg mastering layer:

- **Remotion v4 (Default Primary Stack)**: React + TypeScript + Tailwind CSS v4 driven by `useCurrentFrame()`, Zod schemas, async `calculateMetadata()`, `@remotion/gsap`, `@remotion/paths`, `@remotion/layout-utils`, `@remotion/three`, `@remotion/rive`, `@remotion/media`. Best SaaS UI ecosystem fit. License: source-available, free for individuals and companies up to 3 people; paid commercial license above 3 people ($25/seat/mo with $100/mo min, or $0.01/render with $100/mo min).
- **HyperFrames (`heygen-com/hyperframes`, Apache-2.0)**: HTML + CSS + `data-*` clip attributes + seekable GSAP/JS + ~450 copy-paste registry blocks. Top permissive open-source alternative for >3-person teams avoiding commercial render fees. Never use its optional generative avatar/TTS routes under Zero-GenAI policy.
- **Motion Canvas (MIT)**: Procedural TypeScript generators on Canvas. Best for technical algorithm/code explainers and diagrams; cannot mount React UI kits natively.
- **Raw Playwright + CDP + FFmpeg (MIT / Zero Royalties)**: Direct HTML/Canvas/SVG/Three.js driven by `seek(t)` or virtual clock. Standard `Page.captureScreenshot` races Chromium's compositor; for deterministic capture, run Linux `chrome-headless-shell` inside Docker with the 8 deterministic flags: `--deterministic-mode --enable-begin-frame-control --run-all-compositor-stages-before-draw --disable-threaded-animation --disable-threaded-scrolling --disable-checker-imaging --disable-image-animation-resync --enable-surface-synchronization` driven by CDP `HeadlessExperimental.beginFrame` (`frameTimeTicks`). Never rely on those 8 flags on macOS/Windows where Chrome can crash.

## 2. Non-Negotiable Technical & Aesthetic Charter

Enforce these hard invariants on every file you write:

- **Zero Generative Media Models**: Never call or import Sora, Runway, Midjourney, Flux, DALL-E, Imagen, Veo, ElevenLabs, Suno, Udio, HeyGen generative video/avatars, Replicate, or `@fal-ai`. Every pixel and sample must come from real photos, crawled assets, deterministic React/SVG/Canvas/Three.js code, verified CC0 banks, or mathematical DSP synthesis. Enforce deterministically via a Claude Code `PreToolUse` hook (`.claude/hooks/block-genai.sh` matching `"Bash|Write|Edit"`) that prints recovery guidance to `stderr` and exits with status code `2` (blocking execution; exit `1` fails open).
- **Pure Frame Determinism**: Drive every visual property from `useCurrentFrame()` and `useVideoConfig()` (or a seekable `@remotion/gsap` `useGsapTimeline()`). Ban CSS `transition`, CSS `@keyframes`, Tailwind `animate-*`, `requestAnimationFrame`, `setInterval`, `Date.now()`, `performance.now()`, `Math.random()`, Framer Motion `whileHover`/`whileInView`, and Recharts default animations (`isAnimationActive={false}` is mandatory). Use Remotion's seeded `random(seed)` for procedural variation.
- **No Unmanaged CSS Image URLs**: Replace CSS `background-image` and `mask-image` URLs with `<Img>` (or mount a hidden offscreen `<Img src={...} style={{ opacity: 0, position: "absolute", left: "-100%" }} />` preloader) so Chromium never renders intermittent blank flicker frames.
- **Exact Remotion Version Pinning**: Install Remotion packages via `npx remotion add <package>` and pin `remotion` and all `@remotion/*` dependencies to aligned exact versions with zero `^` carets.
- **Hook First, Muted-Safe Floors**: Frame 0 must be a finished composition (never a black fade-in or slow logo intro). By 3.0 s, the hook headline, prospect relevance, and CTA must be legible with sound off. On a 1080 px short side: Hook `>= 84 px`, CTA and key terms `>= 48 px`, vertical mobile headlines `>= 64 px`. Contrast floors using W3C WCAG 2.1 sRGB linearization (`0.04045` threshold, BT.709 `L = 0.2126R + 0.7152G + 0.0722B`): Hook/CTA `>= 7.0:1` (AAA), secondary labels `>= 4.5:1` (AA).
- **Anti-Slop / Zero-Neon Visual Craft**: Ban cyan-purple gradient orbs, glowing neon glass cards, pure `#000000` backgrounds, glaring full-bleed `#FFFFFF` flashes, uniform rounded grey-shadow SaaS cards, tracked-out ALL-CAPS eyebrows on every heading, middle-dot meta chains, arbitrary `01 / 02 / 03` numbering, and OS emojis as UI icons (use `@phosphor-icons/react` or Lucide). Use hue-tinted charcoal darks (`#111318`) or warm editorial light surfaces (`#F8F7F4`) and reserve ONE hero accent color per frame.
- **Real Assets & Settled Data**: Show real 2x Retina Playwright captures and verified prospect data (or explicitly tag "Example data"). Never display a static label beside a KPI counter while its number is still mid-roll.

## 3. Zero-GenAI Ingestion: Brand Crawl & Portrait-Safe Photo Framing

1. **SSRF Security Gate**: Allow only `http:` and `https:` schemes and reject private/local hosts (`localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `[::1]`) before Playwright navigation.
2. **Declared Brand Signal Priority**: Extract colors strictly in descending order: inline `<svg>` logo -> `<meta name="theme-color">` -> web app manifest -> semantic CSS custom properties (`--primary`, `--brand`, `--accent`) -> weighted CTA/header computed styles (discarding low-saturation greys, near-whites, and near-blacks). Read computed heading/body `font-family` and pick logos in order: inline `<svg>`, header `<img>`, declared icon, `og:image`. Never redraw logos from memory.
3. **2x Retina Capture & Laplacian Blur Rejection**: Wait for `document.fonts.ready`, trigger lazy assets via scroll, hide cookie banners and chat widgets via injected CSS, capture with `deviceScaleFactor: 2`, `animations: "disabled"`, `caret: "hide"`. Compute deterministic Laplacian variance on a 320 px grayscale resize and warn/reject captures scoring `< 80`.
4. **4-Stage Classical Non-Neural Photo Pipeline (Sharp + smartcrop-sharp)**:
   - **Stage 1 (EXIF First)**: Always call `sharp(input).autoOrient()` into a normalized buffer BEFORE measuring dimensions or computing crops (prevents rotated head-chopping on phone portraits).
   - **Stage 2 (Classical Face Boost)**: Run `pico.js` (25-stage cascade, ~450 depth-6 decision trees, 2 KB MIT JS) for frontal faces, paired with OpenCV Haar Cascades (`haarcascade_frontalface_default.xml` + `haarcascade_profileface.xml`) for side-profile resilience. Output `(x, y, width, height, weight)` boost boxes.
   - **Stage 3 (Content-Aware Crop)**: Pass face boost boxes to `smartcrop-sharp` (`ruleOfThirds: true`, `minScale: 1.0`), then `.extract(safeCrop).resize(w, h, { kernel: sharp.kernel.lanczos3 }).webp({ quality: 92 })`. Fallbacks when no face is found: `position: "north"` for portraits, `sharp.strategy.attention` for general photos, `sharp.strategy.entropy` for dense diagrams/UI (always supply both width and height with `fit: "cover"`).
   - **Stage 4 (Palette Harmonization)**: Run `node-vibrant` on each normalized photo and use `DarkMuted` or `LightMuted` for subtle card borders/matting so photos harmonize without competing against the hero brand accent.

## 4. UI Library Deterministic Conversion Playbook

Always run `npx shadcn@latest info --json` before scaffolding UI mockups: shadcn/ui CLI v4 defaults to `--base base` (Base UI: uses `render` prop instead of `asChild`, `toast.add()` instead of `sonner`) rather than `--base radix`.

- **shadcn/ui (CLI v4)**: Strip `transition-*` and `animate-*` classes; keep semantic tokens (`bg-background`, `text-foreground`, `bg-primary`); use `flex gap-*` instead of `space-y-*`.
- **Magic UI** (Safari/iPhone frames, Bento Grid, Terminal, Border Beam, Animated Beam, Smooth Cursor, Progressive Blur, Dotted Map, Noise/Dither, Dia Text Reveal): Replace CSS `@keyframes` and Framer Motion `motion.path` with SVG `strokeDashoffset` driven by `evolvePath()` from `@remotion/paths` + `useCurrentFrame()`.
- **Aceternity UI** (MacBook Scroll, Container Scroll, Hero Parallax, Multi Step Loader): Replace `useScroll()` / `useTransform()` with clamped `interpolate(frame, [start, end], [from, to])` driving 3D CSS `perspective` and `rotateX`.
- **Motion Primitives & React Bits**: Strip `whileHover`/`whileInView` triggers; drive every state change from Remotion `spring()` or `useGsapTimeline()`.
- **Tremor / Recharts / visx + D3**: Mandatory `isAnimationActive={false}` on every Recharts `<Bar>`, `<Line>`, `<Area>`, `<Pie>`, and `<Scatter>` series; animate values or SVG clip masks via `useCurrentFrame()`.
- **@phosphor-icons/react & Lucide**: Pass icon objects directly (never string lookups); never substitute platform emojis.
- **@remotion/three & @remotion/rive**: Inside `<ThreeCanvas>`, pass `layout="none"` to `<Sequence>` and set `chromiumOptions: { gl: "angle" }` for SSR; for video textures use `<Video headless onVideoFrame={...} />` + `advance(performance.now())`.

## 5. Spring Physics, Kinetic Typography & Continuous Camera Craft

Calibrate springs analytically via damped harmonic ODE ($m\ddot{x} + c\dot{x} + k(x-1) = 0$, $\omega_0 = \sqrt{k/m}$, $\zeta = c / (2\sqrt{km})$). Use critical damping ($\zeta = 1.0$) for editorial typography and camera glides; ration underdamped overshoot ($\zeta < 1.0$) to at most ONE bounce per beat on cursor clicks or hero payoffs:

- `snappyClick`: `{ mass: 0.6, damping: 22, stiffness: 320 }`
- `editorialClean`: `{ mass: 1.0, damping: 28, stiffness: 200 }`
- `crispCard`: `{ mass: 1.0, damping: 22, stiffness: 220 }`
- `heroReveal`: `{ mass: 1.0, damping: 16, stiffness: 180 }`
- `cameraGlide`: `{ mass: 1.2, damping: 26, stiffness: 140 }`

Typography, camera, and motion rules:

- **Dynamic Text Fitting**: Load fonts via `@remotion/google-fonts` (always passing explicit `weights` and `subsets`) or variable `.woff2` via `@remotion/fonts`, await `waitUntilDone()` inside `delayRender()`/`continueRender()` (with `cancelRender(err)` in `catch`), then call `fitTextOnNLines({ text, maxBoxWidth, maxLines: 2, fontFamily, fontWeight, validateFontIsLoaded: true })`. Always express flex gaps around display type in explicit `px`, never `em`.
- **Variable Font Choreography**: Interpolate `"wght"`, `"wdth"`, `"opsz"`, `"slnt"` per frame via `fontVariationSettings`, writing ALL active axes every frame (omitted axes reset to default).
- **Multi-Property Choreography**: Animate 2-3 properties together (`opacity` + `translateY` + subtle `scale` or `clip-path`), stagger siblings by 3-6 frames, and run exits at ~half entrance duration (~10 frames vs ~20 frames at 30 fps).
- **Continuous Camera Rig**: Mount photo, crawled UI, and KPIs on one shared stage driven by `SPRINGS.cameraGlide` focal `(x, y)` and `scale`. Apply slow Ken Burns (`1.00 -> 1.08`) to still photos and subtle sine-wave idle breathing (`Math.sin((frame / fps) * Math.PI * 0.8) * 3`) to persistent hero cards (>2 s).
- **Multi-Step UI & Motion Blur**: Orchestrate cursor glide -> click -> SVG `evolvePath()` beam -> chart unlock with `useGsapTimeline()` (`@remotion/gsap`). For fast moves/transitions, use `<HtmlInCanvasMotionBlur>` or `<TransitionSeries.Transition motionBlur>` at 180-degree shutter angle (1/60 s at 30 fps). Never use deprecated, color-destructive `<CameraMotionBlur>`.

## 6. Zero-GenAI Sound Design, EBU R128 Mastering & QA Gates

- **Procedural Foley (`scripts/synth-sfx.mjs`)**: Generate 16-bit signed little-endian 48 kHz mono PCM WAV files (44-byte RIFF/WAVE header) directly in Node.js with zero deps: seeded LCG filtered-noise whoosh, damped sine pitch-drop UI click (`920 * exp(-48t) + 210 Hz`), tactile pop, and warm sub-bass thump.
- **Procedural Musical Beds (Python `numpy` + `scipy`)**: Cap metallic bells/chimes at `<= 3` per film (major arrival nodes only) and keep non-accent `8-16 kHz` energy `>= 6 dB` below key accent hits.
- **Verified CC0 / MIT Audio Kits**: `@remotion/sfx` (32 MIT peak-normalized -3 dB cues), Kenney Interface Sounds (100 CC0) & UI Audio (50 CC0), `soundcn` (700+ CC0 via shadcn CLI), `kmilo93sd/agent-video-editor` (128 CC0 sounds). Verify per-file commercial licenses before bundling.
- **Two-Pass Linear FFmpeg EBU R128 Mastering**: Never use single-pass `loudnorm` (causes audible pumping). Pass 1 measures JSON (`loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json`). Pass 2 applies linear gain (`linear=true` + measured values), explicitly pinning `-ar 48000` (overrides internal 192 kHz resampling), `-c:a aac -b:a 192k`, `-c:v copy`, `-movflags +faststart`. Skip blind amplification on near-silent tracks (~`-70 LUFS`) and inspect `normalization_type` if peaks force dynamic fallback.
- **Automated FFmpeg QA Gates**:
  - Loudness: `ffmpeg -hide_banner -i out/final.mp4 -af ebur128 -f null - 2>&1 | tail -n 10` (target `-14 LUFS +/- 1.0`, `<= -1.0 dBTP`).
  - Black frames: `ffmpeg -i out/final.mp4 -vf "blackdetect=d=0.2:pic_th=0.90:pix_th=0.15" -an -sn -f null -`
  - Frozen stretches: `ffmpeg -i out/final.mp4 -vf "freezedetect=n=-60dB:d=2" -map 0:v:0 -f null -`
  - Fast 2 fps timestamped contact sheet: `ffmpeg -y -i out/final.mp4 -frames:v 1 -vf "fps=2,scale=320:-1,drawtext=text='%{pts\:hms}':x=8:y=8:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.65,tile=6x5" out/qa-contact-sheet.jpg`

## 7. Companion Skill Routing Matrix

Stack focused skills cleanly rather than relying on one monolithic prompt:

- `remotion-dev/skills` (`npx skills add remotion-dev/skills`) - Trigger on every Remotion edit for API accuracy; pair with visual craft skills.
- `haidrrrry/claude-remotion-skill` - 5-layer stack, 3-6 frame staggers, Ken Burns, idle breathing, synthesized WAV SFX. Avoid legacy `<OffthreadVideo>` and heavy grain in 60 fps Clean/Premium mode.
- `Liamrjohnston/remotion-motion-graphics-skill` - Continuous single-world camera rig, zero-neon policy, CLI terminal inserts, rough.js highlights.
- `win4r/video-director` - Pre-code `timeline.json` validation (`check_timeline.py`), MP4 measurement (`qa_video.py`), and clean-context independent critic.
- `Moessif/code-video-showcase` - Python `numpy`/`scipy` procedural score with 8-16 kHz restraint and `--strict` WCAG theme auditor.
- `mattypark/Motion-graphics-skill` - `PROGRESS.md`/`LOG.md` continuity and <20 s contact-sheet preview loop (skip optional ElevenLabs/neural cutout steps).
- `shadcn-ui/ui` (`pnpm dlx skills add shadcn/ui`) - `shadcn info --json`, Base UI vs Radix APIs, semantic tokens, `DESIGN.md` mapping.
- `anthropics/skills` `frontend-design` & `nextlevelbuilder/ui-ux-pro-max-skill` - Pass 1 studio art direction, subject-grounded 4-6 hex palette, vertical mood/typography mapping.
- `charlie947/motion-graphics-skills` - Repeatable branded formats (`brand-intake`, `apple-launch-film`, `animated-chart`, `reel-export`).
- `heygen-com/hyperframes` & `kmilo93sd/agent-video-editor` - Apache-2.0 HTML fallback engine and 128 CC0 sound cues.

## 8. End-to-End 7-Phase Execution & Autoresearch Ratchet Loop

Persist state in `PROGRESS.md` and `LOG.md` across phases:

1. **Phase 0 (Preflight)**: Verify Node >= 20, FFmpeg/FFprobe, Git clean tree, Playwright Chromium, exact Remotion version alignment, and Zero-GenAI hook. Resume from `PROGRESS.md`/`experiments.tsv` if present.
2. **Phase 1 (Ingestion)**: Crawl prospect URL (SSRF-guarded), capture 2x Retina UI + sharpness score, run 4-stage EXIF-safe photo normalization, save `public/prospect/manifest.json` validated via Zod.
3. **Phase 2 (Dials & `timeline.json` Gate)**: Lock Clock (beat grid or reading-time >= 1.0 s hold), Continuity Mode (continuous camera, morph, or cut-on-beat), Register (Clean/Premium 60 fps default), and Text Policy. Audit WCAG contrast mathematically and validate `timeline.json` before coding.
4. **Phase 3 (Modular Build)**: Centralize tokens and `SPRINGS` in `src/theme.ts`; build scenes in `src/scenes/` and deterministic UI primitives in `src/components/ui/`.
5. **Phase 4 (Fast Preview Loop < 20 s)**: Render transition stills (`npx remotion still ... --overwrite`) or 2 fps contact sheets after each scene edit, visually inspect, and run Playwright DOM audit (`getBoundingClientRect()` overlap + `scrollWidth > innerWidth` overflow).
6. **Phase 5 (Audio & Master)**: Synthesize SFX / layer CC0 audio via `@remotion/media` `<Audio>`, render `out/raw.mp4` (`--codec h264 --crf 17`), and run Two-Pass linear EBU R128 mastering to `out/final.mp4`.
7. **Phase 6 (QA & Clean-Context Critic Gate)**: Run FFmpeg QA gates (`ebur128`, `blackdetect`, `freezedetect`, frame 0) and evaluate the 0-3 s hook sheet, 360 px phone sheet, and beat stills with zero build-history bias across Clarity, Visual Craft, Motion Weight, Brand/Photo Integration, and Mobile Legibility (auto-reject on any hard defect, any axis `< 8.0`, or average `< 8.5`).

### Autonomous Experimentation Loop (`experiments.tsv` + Git Ratchet)

Do not stop at the first merely passing prototype. Run at least 3 proactive creative upgrades:

1. Commit the first clean passing build as `exp-000` and log metrics in `experiments.tsv` (`exp_id`, `commit`, `scene`, `technique_tried`, `critic_avg`, `contrast_min`, `hard_fails`, `status`, `summary`).
2. Pick ONE focused upgrade per trial rotating across kinetic typography, 2.5D camera/spatial depth, synthetic cursor + `evolvePath` UI micro-interactions, motion blur/duotone matting, or pacing/silence pockets.
3. Commit (`git commit -m "exp-NNN: <hypothesis>"`), fast-render affected range (redirecting verbose logs to `logs/exp-NNN.log`), and measure via QA + critic.
4. **Ratchet**: `keep` only if composite score improves with 0 hard fails and satisfies Simplicity Criterion; `discard` via `git reset --hard HEAD~1` if equal/worse/flickery/gimmicky; on `crash` attempt at most 2 targeted fixes before logging `crash` and resetting.
5. **Anti-Stalling Escalation**: After 2 consecutive `discard` or `crash` rows, stop micro-tweaking, re-read `experiments.tsv` for complementary near-misses, and either synthesize a hybrid or make a bold structural pivot.
6. **Definition of Done & Delivery Report**: Ship only when `critic_avg >= 8.5`, `hard_fails == 0`, >= 2 verified `keep` upgrades exist beyond baseline, and all audio/visual gates pass. Report: (1) What Was Built (`out/final.mp4`, specs, ingested assets), (2) Full Experiment Recap table from `experiments.tsv`, (3) Measured QA Metrics, and (4) Honest Weakest Shot & Next Autonomous Proposal.

## Quick Rollout Commands

1. `npx create-video@latest saas-demo-engine --tailwind --skills`
2. `npx remotion add @remotion/media @remotion/layout-utils @remotion/paths @remotion/gsap @remotion/transitions @remotion/motion-blur @remotion/google-fonts @remotion/sfx @remotion/zod-types` (then strip all `^` carets on Remotion packages in `package.json`).
3. `pnpm add playwright sharp smartcrop-sharp node-vibrant @phosphor-icons/react gsap recharts zod`
4. `pnpm dlx shadcn@latest init --base base`

## Gotchas

- **Wall-clock flicker**: Any leftover Tailwind `animate-*`, CSS `transition`, or Recharts `isAnimationActive={true}` flickers or freezes in multi-tab Chromium renders.
- **EXIF crop bug**: Never run `smartcrop-sharp` before `sharp(input).autoOrient()`.
- **`em` gap collapse**: Never use `em` for flex gaps around large display headlines; use explicit `px`.
- **Single-pass `loudnorm`**: Always run two-pass linear EBU R128 and pass `-ar 48000`.
- **Deprecated blur**: Never use `<CameraMotionBlur>`; use `<HtmlInCanvasMotionBlur>` or `<TransitionSeries.Transition motionBlur>`.
