# Session continuity - 19 December 2026

Everything a fresh session needs to feel continuous. State verified by the
session itself unless marked otherwise. "PASS" always means measured.

## 1. Where we are

The demo-preview pipeline mission is mostly done and the closing loop is fixed.
The remaining open items are listed in section 6. Nothing below is committed
unless the commit line says so.

- Repo: `/Users/gaganrajput11/the final form` (git, no remote push unless asked).
- VM: GCE `nordic-omni`, live at https://34.53.211.94.sslip.io, running the build
  deployed 18 Dec 19:32 UTC (plus migration 0052).
- The Mac holds code, docs and the transfer assets; media generation belongs on
  the owner's Windows PC.

## 2. The mission scoreboard (Zenith Mode B, `.zenith/missions/agency-demo-pipeline-hardening/`)

| Assertion | Verdict |
| --- | --- |
| VAL-REP-001 three consecutive runs, zero manual steps | PASS 3/3 (484s / 478s / 483s per run) |
| VAL-SEC-001 demo capability bounded, scoped, read-only | PASS 4/4 |
| VAL-TEARDOWN-001 seeded data identifiable + disposable | PASS (`web/scripts/teardown-demo-workspace.ts`, dry-run only) |
| VAL-FAIL-001 failure modes readable, no half demos | 13/14 in the lane evidence; #14 (publish dry-run) fixed afterwards (board tests pass), evidence not re-run |
| VAL-MIG-001 migration 0051 in production | Applied 18 Dec 14:32 UTC; demo toggle verified live, owner path verified locally |
| VAL-QUIZ-001 frozen quiz, zero invented facts | FAIL at first (1 invented driving price), then the grounding fix landed - needs a re-run to close |
| VAL-BOARD-001 one lead through the Windows board | BLOCKED: needs a Windows host + `leads.env` |
| VAL-DOC-001 reports and docs | This document is part of it; closeout pending |

## 3. What changed today (short, verifiable list)

- Offer moved to EUR and reconciled: 450 €/month full plan, 1.300 €/3 months
  with GBP, 325 € receptionist-only, 2.400 kr. negotiation floor. Single source
  of truth `web/src/lib/showcase/offer-pricing.ts`. (commit b4e1c1e)
- Review-invitation queue on Today (owner-approved send, atomic claim, receipt
  only marks "sent"); migration 0052 applied to production. (commit 018fa52)
- Real 112 bug fixed: the emergency fee could make the price guard replace the
  gas/fire instruction. Fee now comes after the guard and never in life-safety.
- Welcome assurance copy now states only what is true: EU storage on Google
  Cloud, GDPR-minded handling, TLS + at-rest encryption, nightly backups.
- Fake marketed features removed (GEO tracking, voice cloning, ads builder were
  copy only); real cards replaced them.
- Demo-view translation fixed (the translate route refused read-only demo
  viewers); the AI dock auto-opens once per session; both AI launchers are 56px.
- Shared rate card across the three AI brains (`web/src/lib/pricing/rate-card.ts`).
- Grounding fix: the receptionist can no longer call a visit free when the
  catalog prices a call-out (836/836 web tests at that moment).
- Docs reorganized into `docs/handoffs`, `docs/audits`, `docs/archive`;
  curated day logs in `docs/logs/`. (commit d097d2f)

## 4. The video workflow (what is verified about it)

- The master film is 305.9 s, 1920x1080, 30 fps, 9,177 frames; the opening is
  306 frames (10.2 s). Both presenter versions share 8,871 frames after the
  opening (frame-based manifest verified 27/27 against the baseline).
- `docs/video-personalization-baseline.md` lists the 27 personalization points,
  each matched to `render_prospect.py`'s cut map.
- `takes/` holds the SHORT opening recordings the renderer uses; `masters/` holds
  the COMPLETE presenter videos (reference only) and an unused outro.
- The pilot fast-compositor (Astra) is unpacked in `loom-engine/fast-render-pilot/`:
  3 scenes, plates, perspective text, dashboard warp. Its 66 claimed tests are not
  in the package, so they are unverified. Measured: Heide 30.5 s, Bjarne 34.9 s
  for 3 scenes - not the full film.
- Rendered videos `Final-Videos/Heide/Heide_Gagan_Full.mp4` (old 14 Dec UI) and
  `Final-Videos/Bjarne-Kirkegaard/Bjarne_Kirkegaard_Tanishka_Full.mp4` (current
  UI): both 305.9 s, 1080p30. Render times on the Mac: 1:31 (reused master) and
  8:14 (fresh).

## 5. Setup on the Windows PC (the transfer)

Folder: `~/Downloads/The Final Video Renders/`
- `Windows_Render_Master-2026-12-19.zip` - board, dashboard, renderer, scraper,
  takes + masters, handoffs.
- `Windows_Pilot.zip` - Astra's fast-compositor pilot.
- Handoffs: WINDOWS-OUTREACH-HANDOFF, WINDOWS-AI-OPERATOR-GUIDE,
  WINDOWS-SETUP-NOTES, ASTRA-CLEAN-PLATE-BRIEF, video-personalization-baseline,
  day logs.

Install on the PC: Python 3.12, Node 20+, ffmpeg + ffprobe on PATH. Then
`Setup.cmd`, `npm install` in `loom-engine\video`, fill `leads.env` and
`leads.config.json`, run `Leads.cmd`.

First task on the PC: measure render time (one prospect, a second prospect,
concurrency 4/6/8, warm re-render) and report the table.

## 6. Open items (owner decisions or blocked)

1. Render speed: the five-minute target is NOT proven (8:14 fresh on the Mac).
   Needs the PC benchmark and more scene optimization.
2. The deeper design question: if the complete presenter video is the whole
   film, the film stage should composite onto it (like the pilot) instead of
   assembling intro + body + outro. Not decided.
3. VAL-BOARD-001: needs a Windows host with `leads.env`.
4. SMS last mile: the board drafts only; sending needs a carrier key
   (GatewayAPI) configured, then the send route with receipts and STOP.
5. YouTube default quota allows ~6 uploads/day; self-hosting the MP4 is the
   recommended path for volume.
6. The VM runs the 18 Dec build; the newest local batch is not deployed.
7. The 4 old `contact_media` rows with absolute paths, and the 33 open
   escalations in the demo DB, still need a cleanup decision.

## 7. Commands that matter

- Web tests: `cd web && npm run test` (836+ passing at last run)
- Typecheck: `cd web && npx tsc --noEmit -p tsconfig.json`
- Board tests: `python3 -m unittest loom-engine/windows-kit/test_windows_kit.py`
- Package: `python3 loom-engine/windows-kit/build_package.py --output dist/Windows_Render_Master-2026-12-19.zip`
- VM: `export CLOUDSDK_PYTHON=$HOME/.local/bin/python3.12 PATH="$HOME/google-cloud-sdk/bin:$PATH"; gcloud compute ssh nordic-omni --zone=europe-west1-b`
