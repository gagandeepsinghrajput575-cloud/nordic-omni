# Astra brief - clean-plate master for sub-5-minute personalized renders

You are the video generation model that produced the animation in our Scalix Elite
master film (everything except the narrator speaking). This brief asks for ONE
targeted thing, not a new film. Read it fully before generating.

## The goal (one paragraph)

We send each prospect a personalized version of the master film. Today the whole
film is re-rendered per prospect, which takes 20-60 minutes. We want a new
prospect's video in under 5 minutes while still feeling personal. The only
personal parts are small: the prospect's company name, logo, website, project
photos and 11 app screenshots, stamped onto the master at fixed moments. If the
areas where we stamp them are CLEAN (no baked text, no UI, no logos) and STILL
(no camera drift), a cheap compositor can stamp them in seconds. That is what we
need from you.

## What to deliver

A version of the master where these regions are clean, flat and static for their
whole span:

| Region | What we stamp there | Span (approx.) |
| --- | --- | --- |
| Website / browser area | the prospect's homepage | 0:00-0:10.20 and 3:53.23-3:56.87 |
| Phone screen area | company name typed into Google | 0:10.20-0:17.50 |
| Photo card area | 3 project photographs, one at a time | 0:17.17-0:33.67, 0:53.90-0:57.80, 1:33.83-1:42.10 |
| Dashboard / card area | their pipeline, lead details, receptionist ON/OFF, owner dashboard | 0:38.70-0:48.30, 1:59.47-2:19.70 |
| Assistant panel area | their assistant, voice/notes/photos, suggested questions | 2:32.07-2:50.60, 3:56.87-4:53.13 |
| Quote panel area | draft quote, formal quote with VAT | 2:42.47-2:50.60, 4:49.40-4:53.13 |
| Review panel area | their review page | 3:09.27-3:20.70 |
| Chat / CTA area | chat, @human demo, final CTA | 4:53.13-5:05.90 |

For each region: keep the background (walls, desk, lighting, shadows, the
presenter) exactly as it is, but remove any text, UI, browser chrome, logo,
number or handwriting, and do not let the camera move over it. If a region must
contain something to look natural, make it a neutral, generic shape with no
letters and no numbers.

## Hard constraints

1. Same scene, same style, same lighting, same presenter performance. Do not
   change the person, the room, the wardrobe or the pacing.
2. Locked camera in the listed regions: no pans, zooms, parallax or reframing.
3. Exact timing: same total duration and the same frame count per segment
   (30 fps, 1920x1080). Do not re-time, do not add or drop frames, do not move
   scene cuts.
4. No new text anywhere: no titles, captions, subtitles, labels, numbers, logos,
   watermarks or handwriting in the cleaned regions.
5. The narrator's spoken segments stay untouched - we keep the existing audio.
6. The first 10.2 seconds differ per presenter version (Tanishka / Gagan); the
   rest of the film is shared. Clean both openings identically if you touch them.

## What we do NOT want

- A new film, a new story, a new style or new scenes.
- AI "inpainting" that shimmers frame to frame - if a region cannot be cleanly
  static, say so for that region instead of delivering a wobbly result.
- Regenerated presenter footage - keep the real person.
- Any baked text you think "looks nice" - we stamp the real text later.

## Acceptance checks (we will run these)

- Frame count and duration identical to the source, per segment.
- Region background is effectively static: frame-to-frame difference in the
  region below a small threshold for its whole span.
- No text-like content in the region: an OCR pass finds nothing.
- No visible seam at region borders; colours match the neighbouring frames.
- The presenter and the rest of the frame are unchanged (SSIM high outside the
  regions).

## Delivery format

- Per-segment files named `<source>_<segment>_<startframe>-<endframe>.mp4`
  (h264, high quality, no audio) plus a manifest with the source frame ranges,
  so each can be dropped back into the master by frame number.
- If only some regions can be cleaned, deliver those and list the rest with the
  reason - partial, honest delivery is fine; a wrong whole is not.

## Shorter version to paste as a prompt

> Same scene, style, lighting and presenter. Lock the camera - no pans, zooms or
> reframing. In the phone screen, dashboard card, assistant panel, quote panel,
> review panel, chat and browser areas, keep the background clean, flat and free of
> any text, numbers, logos, UI or handwriting, and do not animate anything there.
> Keep the total duration and the exact frame count (30 fps, 1920x1080), do not
> re-time, do not move cuts, do not add text anywhere. Regenerate only the segments
> I list, so they drop back into the master by frame number. If a region cannot be
> made clean and static, say so instead of delivering flicker.
