# Zenith Mission: `release-testing-e2e`

- **Status:** IN_PROGRESS
- **Date:** 2026-12-12
- **Owner:** Gemini Neon (Senior Dev + Zenith Harness)
- **Scope:** End-to-end release testing across the three release tracks:
  1. **Track 1 — Full Browser Journey & Two-Contractor Isolation (`localhost:3111`):** Anonymous website widget chat -> owner issues verified reconnect link -> reconnect from a shared browser -> scope correction -> visit request -> owner-approved quote -> verify saved records and two-contractor isolation.
  2. **Track 2 — Disposable-DB `0042` Concurrency & Quoting Stress Test:** Double-clicks, simultaneous quote creates, retry after timeout (`idempotencyKey`), two jobs for one customer, one pending visit per job, and exact owner-approved scope/total shown to customer.
  3. **Track 3 — LiveKit Voice & Telephony Scenarios:** Natural Danish, interruptions, two-way audio, owner no-answer failover, recording declined (structured enquiry note without audio/transcript), and repeat call from a shared number (privacy isolation).

## Non-Negotiable Constraints
- No production changes, no live external notifications/calls, no git commits, no remote DB changes, no secrets/tokens in logs or artifacts.
- Start with one complete baseline journey before generating a repeatable synthetic batch.
- Capture shortest repro + actual saved state for every failure, fix release blockers, and rerun.
- Report observed live verification separately from sandbox-blocked host/audio checks.
