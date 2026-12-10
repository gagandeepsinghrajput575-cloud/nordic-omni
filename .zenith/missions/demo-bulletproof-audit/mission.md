# Zenith Mission: Bulletproof Live Demo Red-Team & Auto-Lead Capture

## User Goal
1. Ensure that as soon as a prospect starts talking to the AI in the live demo (even without filling out a name/phone form beforehand), the system automatically recognizes and captures them as a real lead visible in `/portal/leads` (and enriches their record live as they share their name, phone, project details, or address during the conversation).
2. Run a full red-team audit via parallel subagents across every demo surface (`/showcase/[slug]`, `/api/ai/chat`, `/api/calls`, `/api/leads`, `/call/[contactId]`, `/portal/leads`, `/portal/leads/[id]`, `/portal/chat`, `/media/upload`, `/offer/[token]`, `/review/[token]`, `agent-worker`) to uncover every edge case that could break a live Call 2 demo.
3. Fix every confirmed demo-breaking bug surgically while preserving all hard invariants (RLS 10-file allowlist, `trusted-records.ts` 2 `adminSql.begin` calls, CSS contracts, TS↔Python parity).
4. Verify with targeted unit/regression tests and prepare an exact Antigravity local check + push command.

## Validation Contracts (VAL-*)
- **VAL-DEMO-001:** Starting a live conversation on `/showcase/[slug]` (even with blank name & phone) automatically creates/updates a real PostgreSQL `public.contacts` lead row + `call_logs` row for that tenant so refreshing `/portal/leads` in Safari IMMEDIATELY displays the prospect's lead, conversation summary, and score.
- **VAL-DEMO-002:** Mid-conversation name, phone, address, or project details spoken by the prospect automatically enrich that same lead row (no duplicate ghost leads, no lost data if they never press the form submit button).
- **VAL-DEMO-003:** All red-team demo-breaking edge cases discovered by Subagents 1 & 2 (broken routes, silent failures, missing DB syncs, audio/mic/fallback glitches, empty quote/review states) are fixed and covered by regression tests.
- **VAL-DEMO-004:** All sandbox Python tests, `py_compile`, RLS allowlist (10 files, 2 `adminSql.begin`), and CSS contracts pass 100%.
