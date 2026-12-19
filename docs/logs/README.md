# Curated logs

Two kinds of history live in this repo, on purpose:

- `CODEX_GEMINI_LOG.md` (repo root) - the raw, append-only log every agent writes to.
  It is the audit trail and is never rewritten.
- `docs/logs/<date>.md` - these files. A readable, ordered retelling of each day,
  written for a human: what happened, in what order, and why it mattered.

The stack in one paragraph: a Next.js 15 (App Router) + TypeScript + Tailwind v4 web
app, PostgreSQL 17 with plain tagged SQL and row-level security, a Python LiveKit
voice worker (Deepgram speech-to-text, Azure Danish text-to-speech, DeepSeek brain),
Docker Compose on one Google Cloud VM behind Caddy with Let's Encrypt, Playwright for
browser checks and captures, and Remotion for the product-video renderer.

| Date | File |
| --- | --- |
| 18 December 2026 | [2026-12-18.md](2026-12-18.md) |
| 19 December 2026 | [2026-12-19.md](2026-12-19.md) |
