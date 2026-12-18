# Windows render project handoff for ChatGPT or Codex

Open this extracted folder in a Windows session with access to its actual files and terminal. Use START-HERE.md for setup. Use reference/SCALIX_OUTREACH.md for the original operator workflow and exact per-prospect swap baseline. Paths in that reference describe the Mac repo. This Windows folder contains the rendering subset.

## First message for the new chat

> I am running Scalix Elite's Windows render worker. This folder is Windows_Render_Master. Read START-HERE.md and CHATGPT-HANDOFF.md, then check the actual state of the machine. First verify Python 3.12, Node/npm, FFmpeg, the virtual environment and Chromium. Run the included Heide preview and diagnose any failure from its actual terminal output. Next bring up the Windows queue status page and confirm the Mac and Windows see the same shared folder. Then test a single prepared prospect from queue through a returned MP4. Keep the Mac review dashboard private and leave Pulse Dialer telephony untouched. Do not upload videos or send outreach unless I authorize the actual action and recipient. Report commands, stage timings and verified results. Never print credentials or real lead transcripts.

## Product and baseline

The Mac runs the outreach review dashboard and the existing dialer. Agency prospects are Danish contractors. Each prospect gets a distinct demo workspace and a reviewed 1080p30, 5:05.90 video. The master voice and narrative remain fixed. Swap the website and optional Maps opening, company search name, three verified project photos, the eleven real app views across the body, and the prospect-specific assistant and quote material in the close. Reuse the master cuts and the per-shot cache. The thumbnail uses the actual homepage and the large circular narrator crop, with no added green headline. Website and listing claims must be sourced; missing facts stay unknown. Avoid stale company names, private customer records and placeholder quotes.

## What runs where

- Mac repo: run_outreach.py prepares prospects, checks the demo and renders or imports the worker result. outreach_review.py is the operator UI on Mac localhost:3112. The Mac preview app is a different process on 3111. Pulse is a separate app. No telephony changes.
- Windows kit: Setup.cmd installs the packages. Scrape.cmd captures public websites and optional listing pages. Render.cmd tests the local sample. Worker.cmd reads prepared prospect job packets from a shared folder and writes a checked result. Status.cmd is an optional read-only Windows page on Windows localhost:3113. Leads.cmd serves the leads board on Windows localhost:3114, which runs scrape, Agency demo setup with a knowledge-rule check, app capture, render and unlisted YouTube publish for one lead at a time; the demo stages need the Scalix web app on the same PC at localhost:3111 plus credentials in leads.env, and publishing needs YouTube OAuth refresh-token credentials.
- The Windows worker handles prepared inputs. It does not provision the Scalix demo, capture the Mac-only authenticated UI, upload to YouTube or send SMS/email. Those remain separate. The scraper can run directly via Scrape.cmd and return a source bundle to Mac.
- The worker receives signals as files: requests/<id>/ready.json and the verified prospect assets. It returns results/<id>/status.json, render.log and video.mp4. An accepted result includes a SHA-256 checksum. Keep one worker and one render at a time until profiled. Mac approves the exact published video and agreed recipient before sending.

## Troubleshooting order

1. Check whether the failing URL is Mac loopback or Windows loopback. There is no web dependency between the two dashboards. Match the browser to the machine that started the server.
2. Run commands from the extracted local folder, not the ZIP reader, cloud-only files, or a temporary archive view. In the renderer log identify the first error. Confirm Python, node, npm, ffmpeg and ffprobe resolve in the same terminal. Use Setup.cmd for missing packages.
3. Prove the two computers share the same physical directory by creating and opening one harmless probe file in each direction. Confirm the worker and the Mac's OUTREACH_SHARED setting point there. Do not expose SMB or localhost dashboards directly to the public internet.
4. Use the Heide preview before a live prospect. For missing input, inspect render_props.json and keep all assets in the same prospect folder. Treat a crash after rendering and before a result is written as incomplete, preserve the log, and follow the recovery table.
5. Benchmarks are separate for scraper, app captures, render, transfer, upload and provider acceptance. The Mac had a roughly 40s unchanged warm-cache run and 63s name-only run. The older 10:33 saved-props full render predates selective caching. Full new-prospect rendering is still unmeasured on Windows.
6. Keep secrets local. The browser scraper does not require a Google Maps key. A production upload would need OAuth and a delivery integration would need its own approved credentials.

## Done when

The packaged Heide preview plays with audio on Windows. A Mac-queued job appears on the Windows status page and produces a checksummed full MP4 that plays in the Mac review dashboard. Review with one sample first. Leave live delivery disabled. If a change is made to this copied kit, record the exact file and test result so it can be carried back to the main repository.
