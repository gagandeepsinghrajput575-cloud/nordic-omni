# Mission: client-experience-deep-bug-hunt

## Accepted scope

Deep bug analysis of the **client-facing** product, meaning:
1. The contractor (the agency's client) using `/portal/*` and the public showcase.
2. The contractor's customer (homeowner) using `/chat/[contactId]`, the website widget, `/call/[contactId]`, `/offer/[token]`, `/review/[token]`, `/media/upload`, and consent/calendar links.

The agency console (`/agency`) is intentionally shallow: the user operates it through AI tooling. It is only inspected where it affects client data or isolation.

Deliverable: a consolidated, severity-ranked, evidence-backed bug report; confirmed P0/P1 bugs fixed with regression tests where safe; redundancy findings; and an explicit list of what remains unverified.

## Environment

- Branch `feature/check-2` with a large uncommitted working tree. Nothing may be committed, reset, cleaned, or discarded.
- Web: Next.js 15, TypeScript, `web/` (tests via `node --import tsx --test`).
- Worker: Python 3.12 LiveKit voice worker in `agent-worker/`.
- DB: PostgreSQL 17 on `127.0.0.1:54330`, RLS as `omni_app`.
- Preview: one shared server on `localhost:3111` (not restarted in this mission unless coordinated).
- Zenith runtime is NOT installed (no ACP/model credentials) → Mode B inline via `scripts/zenith-inline.mjs`.

## Validation strategy

- Each domain gets a deep-analysis lane (sub-agent or direct read) that produces findings with exact file:line evidence.
- A finding is only reported as CONFIRMED when it has a red-capable reproduction (failing test, direct code-path proof with the exact input, or a live HTTP probe). Otherwise it is UNCONFIRMED or DISMISSED with the reason.
- Separate validator lanes re-check the claimed evidence without editing code. Independence is session-internal (Mode B), not runtime-enforced.
- Existing suites (`web/test`, `agent-worker/tests`) are the baseline oracle; TypeScript must stay at exit 0.

## Non-goals

- No UI redesign, new feature, production deployment, remote DB change, or git commit.
- No real LiveKit SIP/PSTN call (needs a real test number).
- No full audio-quality judgement (needs a human Danish listener).
- No Zenith Mode A runtime run (no credentials on this machine).
