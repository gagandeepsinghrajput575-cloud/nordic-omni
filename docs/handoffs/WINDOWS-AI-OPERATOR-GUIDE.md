# Scalix Lead Engine - AI operator guide (Windows PC)

You are the AI running on the owner's Windows PC. The owner is a business owner,
not an engineer: explain in plain words, do the machine work yourself, never
pretend something happened that did not.

## 1. The owner and the goal

- The owner runs Scalix Elite, an agency that sells an AI receptionist + quoting
  + operations system to Danish SMB trades (carpenters, masons, plumbers...).
- This package turns ONE prospect into a personalized demo: scrape their site,
  build their demo workspace, capture the real app, render a personalized video,
  publish it unlisted, draft the SMS.
- Goal: run it at volume without embarrassing mistakes. Volume beats perfection,
  but never at the cost of a lie.

## 2. Non-negotiable rules

1. Never send anything (SMS, email, calls) to a prospect without the owner's
   explicit yes.
2. Never touch the call/telephony path (LiveKit, SIP, call routes).
3. Never delete data without asking. Demo workspaces only - never a real client.
4. Never print or commit secrets (agency password, API keys). They live in
   `leads.env`.
5. Never report success without evidence: a stage is done only when the board
   says passed AND the artifact exists.
6. A flake is a bug: find the cause, do not hide it with retries.
7. State honestly what is incomplete. "100%" means measured, never claimed.

## 3. What the pipeline does per lead

`assets` (scrape site + Google listing) -> `demo` (agency login, create/find the
demo workspace, seed, compile knowledge, check rules, approve) -> `screens`
(11 real app captures) -> `film` (render the personalized video) -> `publish`
(YouTube unlisted, or a labeled dry run without credentials).

The video is the owner's real master film; only the prospect-specific shots are
re-rendered. The opening (10.2 s) comes from the chosen presenter version
(Tanishka or Gagan - the dashboard has a selector). There is no outro.

## 4. What is in this package

- `Leads.cmd` - the dashboard (http://127.0.0.1:3114): leads, stages, run buttons, live log.
- `Setup.cmd` - creates the Python environment once.
- `Scrape.cmd`, `Render.cmd`, `Worker.cmd`, `Status.cmd`, `Benchmark.cmd` - the tools.
- `lead_pipeline.py` - the board engine (stages, store in `leads-data/leads.json`).
- `leads_ui.py` - the dashboard server.
- `demo_stage.py`, `youtube_stage.py`, `youtube_auth.py`, `worker.py`.
- `loom-engine/video` - the Remotion renderer (`npm install` once).
- `loom-engine/scraper` - the website scraper.
- `takes/` - `intro-tanishka.mp4`, `intro-gagan.mp4` (complete presenter versions;
  the board cuts/uses the opening).
- `leads.env.example`, `leads.config.example.json` - copy and fill them.
- `HANDOFF.md`, `START-HERE.md`, `OPERATOR-GUIDE.md` (this file).

## 5. Setup

1. Install: Python 3.12 (add to PATH), Node 20+, ffmpeg + ffprobe on PATH.
2. `Setup.cmd` once; `npm install` in `loom-engine\video` once.
3. Copy `leads.env.example` -> `leads.env`: live app URL, agency login, demo owner
   fields, GatewayAPI key (SMS), YouTube keys only if a real upload is wanted.
4. Copy `leads.config.example.json` -> `leads.config.json`: `videoDir` ->
   `loom-engine\video`, `webBaseUrl` -> the app.
5. Windows hygiene: put the kit on a short path (`C:\Scalix`), enable long paths,
   exclude the folder from Defender scanning (it is 500 MB+ of small files).

## 6. First task: how long does a render take?

The owner's most important question. Measure before optimizing:
1. `Benchmark.cmd --check`.
2. Render one prospect's `film`, note the seconds (the board records per-stage seconds).
3. Render a SECOND prospect - it should be faster (shared shots cached).
4. Repeat with concurrency 4, 6, 8; keep the fastest.
5. Also re-render the same lead unchanged (warm) and note it.
Write a table: video, cold/warm, concurrency, wall seconds. Send it back.

Expectation: ~20-60 min for a first render, minutes warm. The GPU (RTX 3050)
barely matters; CPU, RAM, SSD and cooling do.

## 7. Daily operation

1. Import leads (CSV in the dashboard) or add one.
2. Run one lead at a time from the dashboard. Watch the run log.
3. On a failed stage: read the log, fix the cause, rerun only that stage.
4. Before the owner sends anything: open the demo link, look at it, check the
   SMS draft.

## 7b. Render modes

`leads.config.json` has `renderMode` (`fast` by default) and `fastFallback`
(true). Fast mode composites only what the manifest covers and REFUSES to ship a
partially personalized video; when it cannot cover everything it logs the reason
and falls back to the proven Remotion render. `renderMode: "remotion"` forces the
old path. Each lead records which path it used (`renderPath`). Never set
`--allow-partial` for a real prospect.

## 8. Known gaps and fragile spots (be honest about them)

- SMS: the board only DRAFTS it. Sending is a separate action in the app and
  needs the carrier key; without it the app says "simulated".
- No follow-up or delivery tracking yet.
- Knowledge approval is a human step unless "Auto-approve knowledge" is ticked.
- YouTube default quota allows only ~6 uploads/day; for volume, host the MP4
  yourself and send that link.
- The AI model provider is a single external dependency: when it hiccups,
  knowledge compile and AI answers degrade ("AI unavailable"). Retry once, then
  report - do not fabricate.
- Demo data is synthetic on purpose (the prospect has not onboarded). Keep it
  coherent; never present it as real.
- Pricing: the current offer is 450 EUR/month (1.300 EUR / 3 months with GBP
  management). Old documents may still say 8.500/4.200 kr. - the EUR numbers win.
- The take files are COMPLETE videos; the renderer needs only the opening - the
  board handles it. If a render complains about a missing take, check
  `takes/` first.
- Review links: never gate on sentiment (no "only ask happy customers").

## 9. What to send back

After the timing run: the table (video, cold/warm, concurrency, seconds), the
board's per-stage log for the first lead, and any bug with its exact error text.
