# Kilo handoff - 2026-12-17

For the next session (me or another agent). Read this before touching anything, then read
`CODEX_GEMINI_LOG.md` (the dated log is the source of truth for changes) and `CHATGPT_HANDOFF.md`
for the original product brief. `AGENTS.md` has the repo rules (preview ownership, log handoff,
skills-first).

## 1. What this project is

Danish/English AI receptionist SaaS for small Danish trades and clinics. It answers calls,
qualifies jobs, gives price indications from the tenant's catalog, saves call memory, escalates
urgent/Dyre-hold cases to the owner. Stack:

- Voice worker: Python + LiveKit Agents 1.8.10, `agent-worker/` (`main.py`, `agents/customer_agent.py`)
- Web: Next.js 15 / React 19 / TS / Tailwind v4, `web/`
- DB: Postgres 17 at `127.0.0.1:54330` (Postgres.app), database `nordic_omni`
- LiveKit Cloud project: `eu-project-qknk1tvv` (worker edge: India West while the user is in India)
- Zenith harness: `.zenith-harness/zenith` (`uv run pytest -q -k "not test_run_node_with_mock_agent"`)

## 2. Running state at handoff

Background processes managed by this session (may be gone in a new session - check
`background_process list` / `lsof -nP -iTCP:3111`):

- Voice worker: `.venv/bin/python main.py dev` from `agent-worker/` (persistent background)
- Web preview: `npx next start -p 3111` from `web/` (persistent background, production build)

The Mac is the 8 GB machine described in READMEFIRST. It logs event-loop stalls (100-500 ms)
when worker + web + Postgres all run.

## 3. Current voice/config state (`agent-worker/.env`, no secrets here)

| Setting | Value |
|---|---|
| `TTS_MODEL` | `azure/neural` |
| `TTS_VOICE` | `azure:da-DK-ChristelNeural` (standard neural, free 0.5M chars/month) |
| `TTS_RATE` | unset (optional; number like `1.05` maps to Azure prosody rate) |
| `STT_MODEL` | `deepgram/nova-3` via LiveKit Inference, `language="multi"`, hint `["da","en"]` |
| `LLM_MODEL` | `google/gemini-2.5-flash` in env, but `OPENROUTER_PINNED=1` means DeepSeek v4.1 Flash via OpenRouter is the mind, reasoning effort **low** |
| Azure Speech | key + `AZURE_SPEECH_REGION=swedencentral`; `AZURE_SPEECH_ENDPOINT` deliberately unset (it breaks the plugin) |
| `DEEPGRAM_API_KEY` | present but NOT wired (uses LiveKit Inference) |

Voices tried today (all verified speaking live): Gemini 2.5 Flash TTS, 2.5 Pro, 3.1 Flash
preview, Azure Christel standard and HD. The user liked 2.5 Pro by ear, then settled on
standard Azure neural for cost. `docs/voice-samples/` has MP3 comparisons.

## 4. Durable fixes made (see the log for dates/details)

- Multi-participant join: token route accepts `roomName` only for `in_progress` calls of the
  same tenant; no duplicate call row, no second agent dispatch.
- Abandon API only touches `ringing` (was able to mark connected calls missed).
- Demo cap checked before the call_logs insert.
- Interruption: `mode="adaptive"`, `min_words=1`, `resume_false_interruption=False`.
- STT: nova-3 `language="multi"` with da/en hint; Azure creds no longer override `STT_MODEL`.
- TTS: Gemini model support (opt-in via `TTS_MODEL=google/gemini-...`), locale-checked Google
  voice, 30 s stream deadline via `_PatientTTS` subclass.
- Silent caller finalizes as `missed`; `finalise_call` preserves `dire_hold_for_owner`;
  RoomIO pinned to caller identity; consent only settles on the caller disconnect; browser
  rooms must match the tenant slug; SIP uses `BVCTelephony`; metadata can't spoof identity.
- Overnight/24h opening hours; negated keywords are not emergencies.
- Removed the Google Meet / BlackHole bridge from `CallClientView.tsx` (simulator + SIP kept).
- Fixed a worker test-pollution bug (httpx stub) and the simulator determinism flake
  (wall-clock `updatedAt` in the test comparison).

## 5. Verification status at handoff

All green: worker suite (163+ passed, 5 skipped), web 604/604, root 31/31, `tsc --noEmit` 0,
Zenith harness 253 passed / 7 skipped / 1 deselected. Live simulator calls verified after each
worker restart.

NOT verified: barge-in with real speech (headless browser has no real mic), inbound SIP call
with a phone number, Danish turn detection quality. These need the user with a microphone.

## 6. Known open problems (ranked, with evidence in the audit reports)

Audit reports: `docs/livekit-audit/01-dispatch-worker.md`, `02-audio-turn-interruption.md`,
`03-token-auth-sip-lifecycle.md`, `04-meeting-bridge-removal.md`; also
`docs/english-interruption-notes.md`.

1. Interruption during the opening consent prompt is ignored by design (GDPR, `main.py:1442`).
   Decide whether to split greeting (interruptible) from consent (mandatory).
2. Danish turn detector has no `da` threshold (SDK default fallback) - tune only with real
   recordings.
3. Latency: worker in India; deploy to EU (europe-west1) for Danish callers. The Azure
   Speech resource is already Sweden Central (right region).
4. Demo 35-minute cap not enforced mid-call; `in_progress` rows never swept after a crash;
   per-process rate limiter trusts `x-forwarded-for`.
5. Keyword edge cases: "jeg ved ikke" can be saved as a refusal; postcode regex can match CPR
   tails / "3000 liter" / years; a VAT-label conflict drops a catalog item; `retrieve()` can
   return unrelated prices; DAWA lookup on free-text notes.
6. Prompt injection via caller history / broadcast text.
7. Multi-party: RoomIO links one participant (SDK limitation) - extra people hear but are not heard.
8. Self-hosting LiveKit means losing `inference.STT`; use the Deepgram plugin with the EU
   endpoint (`api.eu.deepgram.com`) in that case.

## 7. Next steps (in the user's likely order)

1. **Tune by ear**: user tests Christel at `TTS_RATE` 1.0/1.05/0.95 and Jeppe; then turn detection
   (semantic vs VAD), endpointing, interruption threshold. One change at a time, worker restart
   after each `.env` change (dev mode no longer hot-reloads).
2. **Deploy to Google Cloud** (user approved direction, not executed): one e2-standard-4 VM in
   `europe-west1` for 10-12 days (~$39 of the $300 credit), Docker Compose with Postgres, web,
   worker (+ self-hosted LiveKit if they want no quotas). `gcloud` is installed at
   `~/google-cloud-sdk` and already authenticated as `gaganscalix@gmail.com`. Write the compose,
   `livekit.yaml`, Caddy config and backup script first; create the VM only after a final go.
3. **Real-mic test round**: verify English/Danish barge-in, consent accept/decline/withdraw,
   and read the per-turn latency logs added by the previous agent round.

## 8. Account/credential facts (no secrets)

- Google Cloud project `fabled-imagery-517810-f5` (number 848841728719), $300 trial credit,
  expires ~90 days after activation. `aiplatform.googleapis.com` enabled today;
  `roles/aiplatform.user` granted to `livekit-danish-speech@fabled-imagery-517810-f5.iam.gserviceaccount.com`.
- Azure Speech resource: F0, Sweden Central (`docs`: the user pasted its details; key is in `.env`).
- `gagandeepsinghrajpu575@gmail.com` signs in to Azure but has **no Azure subscription** - blocked.
- Vercel Hobby is free but non-commercial; it can host only the web app, not the worker.

## 9. Gotchas learned the hard way

- `.env` changes need a worker restart; `dev` mode does not watch `.env`.
- The Azure plugin breaks if `AZURE_SPEECH_ENDPOINT` is set to the bare resource URL.
- Gemini TTS needs `aiplatform.googleapis.com` enabled + IAM; IAM takes minutes to propagate.
- The headless browser needs `grantPermissions(['microphone'])` per context reset, and it has no
  real microphone - it cannot test barge-in or speech quality.
- The preview on 3111 must be rebuilt by stopping it, `npm run build`, then `next start -p 3111`
  (AGENTS.md).
- Every task must append to `CODEX_GEMINI_LOG.md`.
- Run tests from the right directory: web tests need `tsx --env-file=.env.local` from `web/`;
  worker tests from `agent-worker/` with `.venv/bin/python -m pytest tests -q`.
