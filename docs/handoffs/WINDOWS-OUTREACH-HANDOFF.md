# Windows outreach machine - handoff

You are the AI loaded on the owner's Windows PC. Read this first, then
`START-HERE.md` inside the package. The owner is not an engineer: explain in
plain words and do the machine work yourself.

## What this package is

The Scalix Lead Engine: a local board (dashboard) plus a pipeline that turns one
prospect into a personalized demo.

- `Leads.cmd` - opens the dashboard at http://127.0.0.1:3114 (read/write board).
- `Scrape.cmd`, `Render.cmd`, `Worker.cmd`, `Status.cmd`, `Benchmark.cmd` - the
  individual tools.
- `Setup.cmd` - creates the Python environment once (Python 3.12).
- `loom-engine/` - the renderer (Remotion), the scraper and the board code.

## First task on this PC: how long does a render take?

Before changing anything, measure it - the owner wants the real numbers:

1. `Benchmark.cmd --check` to confirm the machine is ready.
2. Run one prospect's `film` stage and time it (the board shows the seconds per stage; save the run log).
3. Run a SECOND prospect's film and time it. The second one should be faster because the shared shots are cached - report both numbers, plus whether the difference matches that explanation.
4. Sweep the parallel-tab setting: `--concurrency 4`, then 6, then 8, keeping the fastest report. The CPU is a Ryzen 7 5800 (8 cores / 16 threads); the RTX 3050 barely matters (x264 encode and frame raster are CPU work), so thermals and RAM are the real limits.
5. Record cold vs warm for the same lead too (re-render unchanged = warm).

Report a small table: video, cold/warm, concurrency, wall seconds. Do not optimize before this baseline exists.

Encoder note: hardware encoding (NVENC on the RTX 3050) is on by default (`if-possible`, 8M bitrate) and falls back to software on machines without it. Compare it in the timing run: `LOOM_HW_ACCEL=disable` forces the old software path (crf 16), and `LOOM_VIDEO_BITRATE=12M` raises quality. Keep whichever is faster without visible quality loss.

## What it does per lead

`assets` (scrape site + Google listing) -> `demo` (agency login, create/find the
demo workspace, seed it, compile knowledge, approve rules) -> `screens` (11 real
app captures) -> `film` (render the personalized video) -> `publish` (YouTube
unlisted upload, or a labeled dry run without credentials).

## What you must configure before the first run

1. `leads.env` (copy `leads.env.example`): the live app URL (`webBaseUrl`, the
   owner's VM), the agency login (`LOOM_EMAIL`, `LOOM_PASSWORD`), the demo owner
   fields (`DEMO_OWNER_*`), and, if the owner wants a real upload,
   `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`.
   Never print these values.
2. `leads.config.json` (copy `leads.config.example.json`): point `videoDir` at
   `loom-engine/video` in this package and `webBaseUrl` at the owner's app.
3. Camera takes: `takes/intro-tanishka.mov` and `takes/intro-gagan.mov` are the opening recordings the renderer uses (the board's "Presenter version" selector chooses one). The COMPLETE presenter videos are in `masters/` for reference only - never feed a complete video to the renderer as the opening, it would duplicate the film. No outro is used; `masters/outro-unused.mov` is kept but not configured.
4. Node 20+ on PATH for the Remotion renderer (`npm install` inside
   `loom-engine/video` once), plus ffmpeg and ffprobe on PATH (the renderer refuses to start without them).

## Known gaps (be honest with the owner)

- SMS is only drafted by the board. Sending is a separate action in the app and
  needs the carrier key (GatewayAPI/Telnyx) configured; without it the app says
  it is simulated. The owner's GatewayAPI key was not found in any env file -
  ask for it and put it in `leads.env`, never in chat.
- There is no follow-up or delivery tracking yet.
- Knowledge approval is a human step unless "Auto-approve knowledge" is ticked.

## How to work

Run one lead at a time from the dashboard. When a stage fails, read the run log
in the board, fix the cause, and rerun only that stage. Never send anything to a
prospect without the owner's explicit yes. Never edit the call/telephony code.
