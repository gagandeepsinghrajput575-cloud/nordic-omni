# Mission - agency demo-preview pipeline

Mode: B (inline). No Zenith runtime, host agent or credentials are installed here, so the
loop is run by the session itself with cold verification at the end. Independence is
session-internal; a runtime validator would add a separate lane that did not implement.

## Accepted scope
Finish and prove the agency demo-preview pipeline against the deployed VM demo workspace
(`qa-integ-2612181340`, tenant `a22bf36a-52b7-4494-b848-1a95cfedfd84`).

## What already exists (verified this session)
| Item | State |
| --- | --- |
| Migration 0051 in production | Applied 2026-12-18 14:32 UTC with operator approval |
| One full E2E run | Completed: seed idempotent, demo link checks pass, 11/11 captures (with a /tmp workaround for the #quote-draft bug, since fixed locally), quiz 10 Q&A, DB rows verified |
| Seed idempotency | Proven once (identical ids, unchanged row counts) |
| No-agency-chrome assertion | Passed |
| Frozen quiz bank (30-50) | Missing |
| Three consecutive runs | Missing (1 of 3) |
| Failure-mode matrix | Missing |
| Board acceptance run | Missing |
| Teardown command | Missing |
| Reports | Partial (handoff only) |

## Environment
- VM: GCE `nordic-omni`, europe-west1-b, live at https://34.53.211.94.sslip.io
- gcloud with CLOUDSDK_PYTHON=$HOME/.local/bin/python3.12; node $HOME/.nvm/versions/node/v24.16.0/bin
- Playwright 1.66 in /tmp/pw
- Local Postgres 127.0.0.1:54330; migration 0052 applied locally AND to production on 19 Dec 2026
- Agency login gaganscalix@gmail.com (password never written down or logged)

## Strategy
- Lanes that do not mutate the VM run in parallel (quiz, failure modes, security,
  teardown design). The repeatability lane owns the VM workspace mutation.
- Anything requiring a production deploy waits for the operator's decision.

## Accepted non-goals
- Fixing the call/telephony path (forbidden by the brief).
- ~~Applying migration 0052 to production~~ - done on 19 Dec with the deploy (see mission.md:29).
