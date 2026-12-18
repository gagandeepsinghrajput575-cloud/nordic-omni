# Scalix Elite Windows Render Master

## Which address opens where?

- **On the Mac**, start the review dashboard from the main repo and open **http://127.0.0.1:3112/**. Keep that Mac terminal open. If an older copy is already serving the port, stop it in its own terminal before starting the updated command.
- **On Windows**, open **http://127.0.0.1:3113/** only after starting Status.cmd. Use this page to see the shared queue. The Mac review and approval UI stays on the Mac.
- Both addresses use loopback. `127.0.0.1` means the device where you typed it. Entering the Mac URL on Windows cannot reach the Mac. The machines exchange job files through the share, without opening either dashboard to another machine.
- Open CHATGPT-HANDOFF.md for the prompt and full workflow context for a Windows ChatGPT or Codex session.

## Move the kit

Transfer the ZIP with a private Google Drive folder or a USB drive. Wait for the whole download, then right-click Extract All. Extract it to a short path on the Windows SSD, for example `C:\Scalix\Windows-Scraper`. Keep the renderer, temporary files and cache on that drive. Drive is for transferring the ZIP, prepared prospect folders and final MP4s. Keep the PC awake during renders.

For remote control, set up Chrome Remote Desktop on the Windows PC at [remotedesktop.google.com/access](https://remotedesktop.google.com/access). Then use that page on your Mac to connect to the PC. Remote Desktop controls Windows while the render uses the PC's hardware.

## Set up once

Install 64-bit Python 3.12 with the `py` launcher, Node.js 24 LTS with npm, and FFmpeg with ffprobe available on PATH. Open a fresh Command Prompt in the extracted kit, then run:

```bat
Setup.cmd
```

The installer gets Python modules, Chromium and the locked npm packages. It needs internet access. Keep several GB of free SSD space for dependencies and temporary render files.

## Test with the included Heide demo

```bat
Render.cmd heide-aps --preview
```

Open `loom-engine\video\out\heide-aps-preview.mp4`. This renders the opening and first photo scenes. For the full video, run:

```bat
Render.cmd heide-aps
```

The full MP4 lands at `loom-engine\video\out\heide-aps.mp4`. Review playback and audio before sharing. The included takes match the current template. If you change them, the existing trims and captions need review. The existing `render_prospect.ps1` uses an older composition. Use `Render.cmd` for this kit.

## Use for a new prospect

1. Scrape on the PC if useful. Send the resulting prospect bundle folder back to the Mac for demo prep.

   ```bat
   Scrape.cmd --name "Company ApS" --city "Odense" --trade "Tømrer" --website "https://company.example/"
   ```

   Optional flags include `--gbp "<public Google Maps listing URL>"` and `--headed`. The browser scraper does not use a Google Maps API key.

2. Create the personalized demo and capture app screenshots on the existing Mac preview. Follow the capture steps in the project's outreach runbook. The Windows kit does not contain the demo server or login credentials.
3. Copy the entire ready `loom-engine/video/public/prospect/<slug>` folder to that same location in the Windows kit. It must include `render_props.json` and all images. If using Drive, wait for the transfer to finish and copy the folder to the local working directory.
4. Run `Render.cmd <slug> --preview`, then `Render.cmd <slug>` for the full version. Copy the finished MP4 back to Drive once the render exits.
5. Keep the ZIP, including narrator footage, in a private folder. No SMS, upload, or outreach is triggered by these scripts.

A Maps API key is only relevant if you later add a separate Places API integration. Set it directly in that integration's local environment when needed.

## Leads board: full pipeline on Windows

`Leads.cmd` serves a local board on **http://127.0.0.1:3114** that runs the whole per-lead pipeline on this PC: source scrape, Agency demo setup with a knowledge check, app capture, video render and unlisted YouTube publish.

```bat
copy leads.env.example leads.env
Leads.cmd
```

- The Scalix web app must be running on this same PC at `http://localhost:3111` (with PostgreSQL) before Demo setup or App capture can work. The capture script accepts loopback only. See `DEMO-APP-SETUP.md` for the full setup.
- Fill `leads.env` with the demo credentials. `leads.config.json` is optional; copy `leads.config.example.json` to change the app URL, shared folder or timeouts.
- Import leads as CSV (`company_name,prospect_name,city,trade,website_url,gbp_url`). Fill city/trade, then press **Run demo**.
- **Knowledge check:** the compiled AI brain is extracted and checked against `knowledge_rules.json` (copy `knowledge_rules.example.json`). Minimums, required sections, forbidden placeholder text and review warnings must pass. Auto-approval stays off unless you tick the box or set `approveKnowledge`.
- **Publish:** needs `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `YOUTUBE_REFRESH_TOKEN` in `leads.env`. The video is uploaded unlisted, the client demo link goes in the description, and the upload is read back to verify privacy and the link. `publicBaseUrl` must be the client-facing app URL, not localhost.
- Stages run one lead at a time and reuse the shot cache. A finished MP4 lands at `loom-engine\video\out\<slug>.mp4`. No SMS or email is sent.
- **Render tuning:** `renderConcurrency` defaults to 4 Chrome tabs and is clamped to at most 8 or the logical CPU count. Keep the laptop on AC power with vents clear; if it throttles or swaps, lower it. `renderImageFormat` defaults to jpeg (faster capture); set png for lossless. Set `renderGl` to `angle` later to try GPU rasterization, and verify with `npx remotion gpu --gl=angle` first. Each stage records its duration on the board.
- Full renders are slow because of headless Chrome, not the scene code. Warm-cache runs are minutes; a brand-new prospect is longer.
- **Missing project photos:** with `allowPhotoFallback` (default), the capture fills missing slots from the master imagery and marks them `fallback` in `render_props.json`. Set it to false to require three real prospect photos. `fastCaptures` shortens the UI settle waits if your demo app is stable.

## Measuring render speed

`BENCHMARK.md` and `Benchmark.cmd` time a cold render and a cached render on this PC and write a report with real seconds. Use `Benchmark.cmd --check` to validate inputs first. The shot cache is moved aside, never deleted, when you pass `--fresh`.

## Review dashboard and Wi-Fi handoff

Use a private SMB share on the Windows PC, on the same trusted network as the Mac. Give the Mac user write access to a dedicated folder, such as `C:\Scalix\OutreachShare`. On Mac, use Finder → Go → Connect to Server and mount `smb://WINDOWS-PC/OutreachShare`. Do not port-forward SMB. Keep this queue outside the renderer and its cache.

On Mac, run from the Scalix repo:

```sh
OUTREACH_SHARED="/Volumes/OutreachShare" python3 -B outreach_review.py
```

Open http://127.0.0.1:3112. The included Heide sample is preview-only. Real leads come from `run_outreach.py`. Continue its existing review checkpoints through app capture so the dashboard can find `render_props.json`. Queue for SMS or Queue for email records the intended channel and places the prepared assets on the share. No SMS or email leaves either machine at this point.

On Windows, after Setup.cmd, run from the extracted kit:

```bat
Worker.cmd "C:\Scalix\OutreachShare"
```

Open a second Command Prompt from the extracted kit for the optional status page:

```bat
Status.cmd "C:\Scalix\OutreachShare"
```

Then on Windows open http://127.0.0.1:3113/. This status page does not start the worker. Keep one worker running. On Mac, click Refresh progress. Open the video and the available review sheets. Logs are in `results/<request-id>/render.log`. A failed request stays visible for diagnosis. No automatic retries, publishing or delivery run from this worker.

## From a prepared lead to an approved video

1. On Mac, prepare the lead with `run_outreach.py` and follow the prompts through source review, demo setup and screenshot capture. When the runner stops for screen review, leave it there. The review page can show `assets.jpg`, `screens.jpg` and the website screenshot.
2. Confirm the company identity, check all screenshots, and select Queue for SMS or Queue for email. This stages the prepared inputs over Wi-Fi. Leave the Mac and Windows share online until it finishes. Queue for email records the desired channel only.
3. Refresh the page until the returned movie appears. Play its opening, the prospect-specific body shots, and the end. Check the name, images, audio, quote screens, and demo link.
4. On the Mac, with the same `OUTREACH_SHARED` environment setting as the dashboard, run `python3 run_outreach.py --resume <slug> --windows-render --review <screen-review-token>`. The runner checks that the source files still match the queued version, copies and verifies the returned MP4, and generates the film sheet. Keep `--windows-render` on subsequent review runs. Get the next exact review token from the runner or dashboard. Use the normal publication and conversation review steps described in SCALIX_OUTREACH.md.
5. After the runner verifies the published video and public demo and prepares the SMS draft, refresh the dashboard. Play the final video, confirm the recipient requested the link, and click Approve SMS draft. Changing the movie or draft invalidates this approval. Publishing and live delivery still use the existing approved flow. This kit does not wire live send buttons into Pulse.

## Recovery checklist

| What you see | What to do |
|---|---|
| Setup says a program is missing | Install Python 3.12 with the py launcher, Node.js and FFmpeg. Open a fresh Command Prompt and verify `py -3.12 --version`, `node --version`, `ffmpeg -version`, and `ffprobe -version`. Rerun Setup.cmd. |
| No queue buttons | Mount the share first and set `OUTREACH_SHARED` when launching the Mac dashboard. Check that this lead is registered and has render_props.json and the app captures. |
| Queue does not move | Keep the worker running on Windows. Confirm the share passed to worker.py is the same physical folder mounted on Mac. Check that a ready.json exists under requests. |
| Input transfer is incomplete or invalid | Recapture or repair the lead assets on Mac. The worker verifies the submitted file list and SHA-256 hashes before rendering. Refresh and queue again after the previous attempt is marked failed. |
| Render shows failed | Open results/<request-id>/render.log on Windows. Fix missing dependencies, captures, or disk space. The dashboard allows a fresh request after a failed attempt. |
| PC restarted mid-job and status says rendering | Ensure the old renderer and worker have stopped. A hard crash can leave an abandoned claim. Keep the lead's transfer.json and the request folder as evidence. Rename the old result's status.json and replace it with `{"state":"failed"}` on the private share, then refresh and queue a new attempt. If the lead's previous Windows asset folder was moved aside, recover it from a worker-input-* directory before running a manual Render.cmd. |
| Mac was interrupted during staging | Ensure no dashboard request is currently copying. If transfer.lock remains inside the lead's job folder, remove that empty folder. Requests without ready.json are ignored. |
| The returned preview is older or the app rejects approval | Check the lead slug and run the Windows-result import again. If the source files changed, the runner will reject the previous result. Keep previous attempts until you know which version was published. |
| Maps results are blank | Try the public listing with `--headed`, or use the website-only path with verified project photos. The ZIP does not include browser cookies. |

On Windows you can verify the packaged scraper with:

```bat
.venv\Scripts\python.exe loom-engine\scraper\scrape_prospect.py --help
.venv\Scripts\python.exe loom-engine\scraper\test_scraper.py
```


Same-network SMB traffic uses the local Wi-Fi rather than the internet link. Cropped images and the finished MP4 cross the network. The master, dependency installs, and render cache stay on Windows. Cloud syncing the same folder would upload and download every returned MP4, so keep the queue local when both machines are nearby. Website scraping and any later video upload still use the internet.

## Wi-Fi, separate networks, and Google Drive

- On the same Wi-Fi, use the private SMB share. From Mac, create a disposable text file in the mounted directory. On Windows open it in the physical share and write back a second test file. That proves both job directions before you render. A guest Wi-Fi network may isolate devices.
- If the computers are on different networks, the Mac cannot normally reach the Windows private network address. Use an authorized private network connection that carries the same share, or transfer a ready prospect folder manually through Drive and run Render.cmd. Do not expose SMB to the internet.
- Use Drive to copy this ZIP and move finished videos when needed. The current queue expects one shared filesystem. A Drive sync folder can replicate the ready marker before its assets and cannot reliably act as the worker claim lock. Copy to the local SSD before setup or render. Connecting both computers to the same ChatGPT project supplies context; it does not connect their files or terminals.
