# Mission: Knowledge Book Writer & Autonomous Out-of-the-Blue Research

## Goal
1. Give the contractor a zero-friction "knowledge book" writer (`owner_preference` in `public.knowledge_items`) so whenever they say "use this", "remember this", "from now on", or "always...", the AI writes/upserts it into their workspace book and every channel (Owner Copilot, Customer Chat, Voice Worker) honors it without repeating.
2. Give the AI autonomous "out-of-the-blue" research (`runLiveWebResearch`) when `owner_quote_builder` hits an unmatched/unfamiliar trade job or when the contractor asks an out-of-the-blue technical/material/regulation question—without breaking grounded fallbacks or slowing live voice calls.
3. Audit and eliminate every intent/regex collision across `tenant-actions.ts`, `engine.ts`, `customer-chat.ts`, and `agent-worker/services/db.py`.

## Hard Invariants
- `adminSql` allowlist remains strictly the 10 files in `web/src/`.
- `trusted-records.ts` keeps strictly 2 `adminSql.begin` calls.
- All portal writes use RLS `withUser(userId, ...)`.
- Zero raw `#...` hex colors in themed TSX files.
- `npx tsc --noEmit`, `npm test`, and `.venv/bin/pytest -q` must pass (or be verified via local execution).
