# VAL-REP-001 - Agency demo-preview pipeline repeatability

**Surface:** production VM `nordic-omni` (europe-west1-b), `https://34.53.211.94.sslip.io`
**Method:** three consecutive full runs, every stage scripted (Playwright 1.66 for the UI, curl for HTTP, read-only `psql` over SSH). Zero manual steps per run.
**Each run gets a fresh demo workspace** created through the agency UI (`/agency/clients/new`).

## Verdict

> **3/3** - all three runs passed every stage with zero manual steps.

## Per-run totals

| Run | Workspace | Seed | Demo link | Captures | Quiz | DB check | **Total** |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 6.1s | 2.0s | 4.7s | 38s | 426.1s | 7.4s | **484.3s** |
| 2 | 4.7s | 1.9s | 4.1s | 39s | 422.9s | 5.4s | **478.0s** |
| 3 | 5.4s | 1.9s | 4.1s | 38s | 426.5s | 7.0s | **482.9s** |

The quiz dominates wall-clock (7 min per run): 50 LLM answers paced under the widget's 30-per-5-minutes rate limit.

## Runs

### Run 1 - `qa-rep1-261218` (tenant `8b3bd07d-9f24-47f8-bf9f-739d8222ad9b`)
- **workspace** PASS 6.1s - created via agency UI, redirected to `/agency/clients/8b3bd07d-...`.
- **seed** PASS 1.1s + 0.9s - both calls HTTP 200, identical ids (`lead c754d6cc...`, `job 16712e83...`, `estimate 1ab5256e...`, `offer 40a7d2a3...`); second call `idempotent: true`; row counts unchanged around an extra idempotent call (1 contact, 1 draft estimate, 1 published offer, 1 completed job).
- **demo link** PASS 4.7s - 390x844: `omni_demo_tenant` set, `omni_preview_tenant` absent, no agency chrome (no banner text, no preview-portal link), title "Overblik · QA Repeat Demo 1".
- **captures** PASS 38s - repo script `loom-engine/video/scripts/customize_prospect_ui.py`, 11/11 screens. Output: `loom-engine/video/public/prospect/qa-rep1-261218/app-ui/` (`draftQuoteVat` used its documented `#quote-draft form` fallback).
- **quiz** PASS - 50/50 HTTP 200 (visitor `valrep-r1-20261218`): **25 grounded, 9 correctly unknown, 0 invented, 16 not grounded**.
- **DB check** PASS 7.4s - seeded contact: 1 contact, 1 draft estimate, 1 published offer, 1 completed job.

### Run 2 - `qa-rep2-261218` (tenant `d83d26a7-4112-4290-9b1a-b3e0173a4075`)
- **workspace** PASS 4.7s.
- **seed** PASS 1.0s + 0.9s - identical ids (`lead a2d1be0f...`, `job a9ebae4f...`, `estimate c67a8348...`, `offer 03d81e75...`), second call idempotent, counts unchanged between the calls.
- **demo link** PASS 4.1s - same four assertions, title "Overblik · QA Repeat Demo 2".
- **captures** PASS 39s - 11/11 screens under `loom-engine/video/public/prospect/qa-rep2-261218/app-ui/`.
- **quiz** PASS - 50/50 HTTP 200 (visitor `valrep-r2-20261218`): **26 grounded, 9 correctly unknown, 0 invented, 15 not grounded**.
- **DB check** PASS 5.4s - same invariant.

### Run 3 - `qa-rep3-261218` (tenant `3842392e-8fcc-483b-a9be-ac5f69fabdbb`)
- **workspace** PASS 5.4s.
- **seed** PASS 1.0s + 0.9s - identical ids (`lead b0b139b4...`, `job e0a7f6a2...`, `estimate 31872781...`, `offer e8ba040b...`), second call idempotent, counts 0 -> seeded -> unchanged.
- **demo link** PASS 4.1s - title "Overblik · QA Repeat Demo 3".
- **captures** PASS 38s - 11/11 screens under `loom-engine/video/public/prospect/qa-rep3-261218/app-ui/`.
- **quiz** PASS - 50/50 HTTP 200 (visitor `valrep-r3-20261218`): **26 grounded, 5 correctly unknown, 0 invented, 19 not grounded**.
- **DB check** PASS 7.0s - same invariant.

## Once: receptionist toggle (VAL-MIG-001 demo path)

Production portal via the public demo link of `qa-rep1-261218`, 1440x900, Playwright: PASS 7.7s.
`aria-checked`: true -> false (off, persisted across reload) -> true (on, persisted across reload) -> restored to the initial state.
The **owner-specific path was verified locally only** (not in production).

## Findings and notes

1. **No invented facts** in any of the 150 quiz answers. The heuristic scorer flagged `P01` and `I01` once per run; manual review showed the digits were legal citation numbers ("§ 9, 2. og 3. pkt.") and the company name ("QA Repeat Demo N"), so both were reclassified as grounded. Scores above are post-review.
2. **The quiz bank is calibrated to the qa-integ workspace's knowledge**, not to a fresh workspace (which starts with only the seeded hours/prices). "Not grounded" answers are mostly honest "I have no information" replies that the bank marks `unknown_ok: false`; the score measures workspace knowledge, not pipeline health.
3. **The quiz stage creates one anonymous contact** (empty name, 100 messages = 50 x 2) in the workspace. This is the widget's expected visitor contact, not a seed duplicate: no extra quotes or jobs are created, and the seeded-contact invariant still holds. Tenant-level contact count at the end of a run is therefore 2.
4. **Robustness:** no transient SSH/HTTP failure occurred in any run, so no retry was needed. The only repeated error was local tooling: `urllib` under the system Python 3.9 fails the TLS handshake to the VM (`tlsv1 alert internal error`), so HTTP stages use `curl`. It is recorded here rather than hidden.
5. All queries against the VM database were read-only. No app source was edited, nothing was committed, and no real client workspace was touched.

## Artifacts

`runs.json` (machine-readable), `artifacts/` (create/seed/demo-link/capture/quiz/db JSON and logs), and the captured PNGs in `loom-engine/video/public/prospect/<slug>/app-ui/`.
