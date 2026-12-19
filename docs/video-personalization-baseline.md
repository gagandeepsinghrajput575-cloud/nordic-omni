# Video personalization baseline

Status: reference baseline for the Scalix Elite prospect film (1080p30, 5:05.90).
Verified against `loom-engine/video/scripts/render_prospect.py`, `loom_intro.py` and
`loom_outro.py` on **2026-12-19**. This document describes the code that exists in this
checkout; it does not certify a particular rendered file.

## 1. Clocks and frame math

Three clocks are in play:

| Clock | Length | Source |
|---|---|---|
| Raw talking-head take | 290.17 s | approved narration recording |
| Edited body (`loom-engine/video/out/master/intro/body.mp4`) | 295.70 s / 8,871 frames | `render_prospect.py` `assemble()` hardcodes `frames = 8871` |
| Loom opening prepended by `loom_intro.py` | 10.20 s / 306 frames | `FPS = 30`, `FRAMES = 306`, `DURATION = FRAMES / FPS` |
| Finished film | 305.90 s / 9,177 frames | `render_prospect.py` verifies `nb_frames == frames + 306` |

Conversion from a body frame `F` to finished time:

```
seconds = (F + 306) / 30
```

The last cut ends at body frame 7995. The closing sequence is not a normal cut: the
outro is generated at 891 frames and its first 169 frames are a crossfade seeded by the
last 169 frames of the assistant scene. The effective outro render start is therefore
body frame `7811 + 169 = 7980`, i.e. **4:36.20** finished time, while the cut map's last
boundary is **4:36.70** (`7995`). This 0.5 s overlap explains the two nearby numbers in
the owner's table.

Composition split: cuts whose start is `< 1143` render with `Opening.tsx`, the rest with
`Continuation.tsx` (`render_scene()`).

## 2. Shared-body model and presenter rule

The two presenter versions (Tanishka / Gagan) can only differ in the opening. The code
enforces this structurally:

- `render_prospect.py` `assemble()` takes `master`, the `CUTS` map, the prospect props
  and the **outro** take. It never receives the intro take.
- `loom_intro.py` is a separate final step that prepends the 306-frame Loom opening and
  mixes its audio (`clips.txt` = `intro.mp4` duration 10.2 + `body.mp4`).
- Presenter choice exists only in the Windows kit: `lead_pipeline.py`
  `presenter_take()` selects `presenterTakes[presenter]` (defaults
  `takes/intro-tanishka.mp4`, `takes/intro-gagan.mp4`) and passes it as `--intro`.
  The outro is `config['outro']` (`takes/outro.mov`), not presenter-specific.

So for the same prospect and the same outro take, both presenter versions share all
8,871 body frames (including the outro). Only the 306 opening frames change.

Caveat: the opening captions are a single hardcoded `CAPTIONS` list in `loom_intro.py`
(it contains "Hi, Tanishka here." and "Gagan was talking about earlier."). The current
code does **not** swap caption text per presenter. "The opening and its captions" differ
between the two exports only if the captions were edited manually or the exports came
from different versions.

## 3. The 27-point cross-check

Owner table checked against `CUTS` (body frames, exclusive end) and the outro clock.
`MATCHES` means the span's boundaries equal a code boundary. Points 2-23 are `CUTS`
entries; point 1 is `loom_intro.py`; points 24-27 are `loom_outro.py` internal times
(offset 4:36.20).

| # | Owner point | Owner span | Code key / source | Code boundary | Verdict |
|---|---|---|---|---|---|
| 1 | Website | 0:00-0:10.20 | `loom_intro.py` 306 frames; site background | 0-10.20 | MATCHES (intro) |
| 2 | Company typed | 0:10.20-0:17.50 | cuts 1-2 `name`, `name p0 p1` (0-209-219) | 10.20 / 17.17 / 17.50 | MATCHES |
| 3 | 3 photos | 0:17.17-0:33.67 | cut 2 `name p0 p1` (209-219), cut 3 `p0 p1 p2` (219-704) | 17.17 / 17.50 / 33.67 | MATCHES, see note A |
| 4 | Pipeline dashboard | 0:38.70-0:48.30 | cut 5 `inbox` (855-1143) | 38.70 / 48.30 | MATCHES |
| 5 | Project photo | 0:53.90-0:57.80 | cut 7 `p1` (1311-1428) | 53.90 / 57.80 | MATCHES |
| 6 | Project photo | 1:33.83-1:42.10 | cut 9 `p1` (2509-2757) | 1:33.83 / 1:42.10 | MATCHES |
| 7 | Enquiry pipeline | 1:59.47-2:04.63 | cut 11 `inbox` (3278-3433) | 1:59.47 / 2:04.63 | MATCHES |
| 8 | Lead details / call summary | 2:04.63-2:08.63 | cut 12 `detail` (3433-3553) | 2:04.63 / 2:08.63 | MATCHES |
| 9 | Receptionist ON/OFF | 2:08.63-2:16.17 | cut 13 `receptionistToggle` (3553-3779) | 2:08.63 / 2:16.17 | MATCHES |
| 10 | Company name dashboard | 2:16.17-2:19.70 | cut 14 `today` (3779-3885) | 2:16.17 / 2:19.70 | MATCHES |
| 11 | Assistant voice / notes / photos | 2:32.07-2:42.47 | cut 16 `gbpUpload` (4256-4568) | 2:32.07 / 2:42.47 | MATCHES |
| 12 | Draft quote | 2:42.47-2:44.17 | cut 17 `draftQuoteVat` (4568-4619) | 2:42.47 / 2:44.17 | MATCHES |
| 13 | Formal quote / VAT | 2:44.17-2:50.60 | cut 18 `formalQuoteVat` (4619-4812) | 2:44.17 / 2:50.60 | MATCHES |
| 14 | 3 photos GBP | 2:50.60-3:03.70 | cut 19 `p0 p1 p2` (4812-5205) | 2:50.60 / 3:03.70 | MATCHES |
| 15 | Photos added via assistant | 3:03.70-3:09.27 | cut 20 `gbpUpload p0 p1 p2` (5205-5372) | 3:03.70 / 3:09.27 | MATCHES |
| 16 | Review UI | 3:09.27-3:13.87 | cut 21 `review` (5372-5510) | 3:09.27 / 3:13.87 | MATCHES |
| 17 | Completed projects | 3:13.87-3:20.70 | cut 22 `p0 p1 p2` (5510-5715) | 3:13.87 / 3:20.70 | MATCHES |
| 18 | Receptionist test page | 3:47.10-3:53.23 | cut 24 `aiAssistant` (6507-6691) | 3:47.10 / 3:53.23 | MATCHES |
| 19 | Website again | 3:53.23-3:56.87 | cut 25 `site` (6691-6800) | 3:53.23 / 3:56.87 | MATCHES |
| 20 | Assistant greeting | 3:56.87-4:06.67 | cut 26 `setup` (6800-7094) | 3:56.87 / 4:06.67 | MATCHES |
| 21 | Onboarding instruction | 4:06.67-4:11.90 | cut 27 `typed` (7094-7251) | 4:06.67 / 4:11.90 | MATCHES |
| 22 | Voice test | 4:20.87-4:25.70 | cut 29 `aiAssistant` (7520-7665) | 4:20.87 / 4:25.70 | MATCHES |
| 23 | Try-it prompt | 4:30.57-4:36.70 | cut 31 `aiAssistant` (7811-7995) | 4:30.57 / 4:36.70 | MATCHES |
| 24 | Assistant nav, no-sales | 4:36.20-4:41.02 | outro screen 0 (`t < 4.82`) | 4:36.20 / 4:41.02 | MATCHES (outro), see note B |
| 25 | Assistant suggested questions | 4:41.02-4:49.40 | outro screen 1 (`4.82 <= t < 13.2`) | 4:41.02 / 4:49.40 | MATCHES (outro) |
| 26 | Formal quote again | 4:49.40-4:53.13 | outro screen 2 (`13.2 <= t < 16.93`) | 4:49.40 / 4:53.13 | MATCHES (outro) |
| 27 | Chat / @human / final CTA | 4:53.13-5:05.90 | outro screen 3 (`16.93-29.7`) | 4:53.13 / 5:05.90 | MATCHES (outro) |

Counts: **27 MATCHES, 0 DIFFERS, 0 NOT FOUND** - 23 against `CUTS`, 1 against
`loom_intro.py`, 4 against `loom_outro.py`.

Notes:

- **A (point 3):** 0:17.17 is the end of cut 1 / start of cut 2, where only photos `p0`
  and `p1` are present (with the typed name). The third photo (`p2`) enters at 0:17.50
  (cut 3). The end 0:33.67 is exact.
- **B (point 24):** 4:36.20 is the outro render start (body frame 7980), not a `CUTS`
  boundary. The last cut boundary is 4:36.70 (frame 7995); the 15-frame (0.5 s)
  crossfade overlaps them.

The owner's 27 spans are a content decomposition, not 27 `CUTS` entries. The code has
31 body cuts: 8 master-only and 23 with at least one prospect-specific input. Points
2-23 cover all 23 prospect-specific cuts (cut 2 straddles points 2 and 3).

## 4. Asset table

| Owner fact | Code evidence |
|---|---|
| Company name | `dependencies()` `values['name'] = prospect.company.name`; used by the `name` cut |
| Homepage screenshot | `assets.site_hero` -> `site` cut and the intro background |
| Optional GBP screenshot | `prospect.gbp.captures[da|en].screenshot` -> `gbp_card_{lang}.png`; intro overlay only |
| 3 project photos | `assets.photos[0..2]` -> `p0 p1 p2` |
| 11 app screenshots | `appScreenshots`: `today`, `inbox`, `aiAssistant`, `detail`, `setup`, `typed`, `receptionistToggle`, `gbpUpload`, `draftQuoteVat`, `formalQuoteVat`, `review` (11) |
| 1 of 2 presenter introductions | `presenterTakes`: `tanishka` / `gagan` (default `tanishka`) |
| 1 shared master video | `loom-engine/video/out/master/intro/body.mp4` |

The full render requires the 5 private captures (`receptionistToggle`, `gbpUpload`,
`draftQuoteVat`, `formalQuoteVat`, `review`) plus `today`, `inbox`, `aiAssistant`,
`detail`, `setup`, `typed` (`PRIVATE` in `render_prospect.py`). Preview only needs
`inbox`.

## 5. GBP overlay (0:04.44-0:08.92)

Where:

- `loom_intro.py` `render_frames()`: `if profile is not None and 4.44 < t < 8.92:` draws
  the GBP card at the top right, reveals it over 0.64 s and fades it out from 8.49 to
  8.92 s.
- `loom_intro.py` `intro_assets()` supplies `profile`/`card`.

What enables it (all must hold):

1. `prospect.gbp.captures` has a `da` or `en` entry (declared by the run).
2. `gbp_card_da.png` or `gbp_card_en.png` exists in the prospect folder and is a valid image.
3. A usable website capture also exists. `intro_assets()` returns the card only for
   `website + Google profile`. If only the card exists (`Google profile only`), it becomes
   the full-screen background and `profile` is set to `None`, so no overlay is drawn.

Asset needed: a verified Google Business Profile card screenshot (`gbp_card_da.png` /
`gbp_card_en.png`), produced by the scraper, or an explicit `--gbp` path when running
`loom_intro.py` standalone.

Why the exports do not use it: every current `render_props.json` under
`loom-engine/video/public/prospect/` has `"gbp": {"captures": {}}`, and no
`gbp_card_*.png` exists. `CODEX_GEMINI_LOG.md` (line 1572) records that the slot was left
empty while templating at the owner's request and that Maps DNS was unavailable. The
opening therefore holds on the website.

## 6. Source references

- `loom-engine/video/scripts/render_prospect.py` - `CUTS`, `dependencies()`,
  `assemble()`, output checks
- `loom-engine/video/scripts/loom_intro.py` - `FRAMES`, `CAPTIONS`, `intro_assets()`,
  `render_frames()`
- `loom-engine/video/scripts/loom_outro.py` - outro screen keys and screen switches at
  `4.82`, `13.2`, `16.93` of 29.7 s
- `loom-engine/windows-kit/lead_pipeline.py` - `presenter_take()`, `_stage_film()`
- `SCALIX_OUTREACH.md` section 3 - swap map and the 31-cut / 8 master-only / 23
  prospect-specific count
