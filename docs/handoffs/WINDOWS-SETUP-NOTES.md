# Windows setup notes

Read `WINDOWS-OUTREACH-HANDOFF.md` first (it is also inside the zip as HANDOFF.md).
This file lists the programs that must be installed on the PC - they are not in the zip.

## Install once on the Windows PC

| Program | Version | Why | Where |
| --- | --- | --- | --- |
| Python | 3.12 (64-bit) | the board, scraper and renderer are Python | python.org, tick "Add python.exe to PATH" |
| Node.js | 20 LTS or newer | the Remotion renderer | nodejs.org |
| ffmpeg + ffprobe | recent build, on PATH | the renderer refuses to start without them | gyan.dev Windows build, unpack and add the `bin` folder to PATH |
| Git (optional) | any | only if you want history on the PC | git-scm.com |

Then, inside the package folder: run `Setup.cmd` once (creates the Python environment) and
`npm install` inside `loom-engine\video` once (installs the renderer).

## Fill in before the first run

- `leads.env` - copy from `leads.env.example`: `webBaseUrl` (the live app), the agency login,
  the demo owner fields, and the YouTube keys only if a real upload is wanted.
  The GatewayAPI SMS key goes here too (it was not found in any env file on the Mac).
- `leads.config.json` - copy from `leads.config.example.json`; point `videoDir` at
  `loom-engine\video` and `webBaseUrl` at the app.

## The first task: how long does a render take?

1. `Benchmark.cmd --check`
2. Render one prospect's film and note the seconds (the board shows per-stage seconds).
3. Render a second prospect and note the seconds - it should be faster (cached shared shots).
4. Repeat with `--concurrency 4`, `6`, `8` and keep the fastest.
5. Write the table (video, cold/warm, concurrency, seconds) into `CODEX_GEMINI_LOG.md`
   and send it back: that is the real answer to "how long until the video is done".

Expect roughly 20-60 minutes for a first render on a Ryzen 7 5800 laptop and minutes for a
warm re-render. The RTX 3050 barely matters (CPU-bound encode and raster); keep the laptop
on power and cool.
