# Docs index

What lives where, and why. The repo root keeps only documents that something
actually reads on startup; everything else is grouped here.

## Root (entrypoints - do not move)

| File | Read by |
| --- | --- |
| `README.md` | humans |
| `READMEFIRST.md` | humans/agents starting a session |
| `CHATGPT_HANDOFF.md` | agents starting a session |
| `AGENTS.md` | Kilo (project rules) |
| `CLAUDE.md` | Claude Code |
| `GEMINI.md` | Gemini CLI |
| `CODEX_GEMINI_LOG.md` | every agent (append-only raw log) |
| `DEPLOYMENT.md` | operators |
| `SCALIX_OUTREACH.md` | operators |
| `mission.md`, `document.md` | referenced by active skill/audit docs |

## docs/

| Path | Contents |
| --- | --- |
| `logs/` | readable day-by-day history (`2026-12-18.md`, `2026-12-19.md`); the raw log stays at the root |
| `handoffs/` | session handoffs moved out of the root |
| `audits/` | audit and QA notes moved out of the root |
| `archive/` | old one-off documents kept for history |
| `kilo-handoff-*.md` | the big session handoffs |
| `knowledge-ingestion-retention.md` | how website knowledge is ingested and kept |
| `multi-client-isolation.md` | isolation model |
| `livekit-audit/`, `studio/`, `slices/`, `prompts/`, `voice-samples/` | topic folders |
| `AI_PIPELINE.md` | operational pipeline guide |
| `STATUS.md`, `REPAIR_LEDGER.md` | current state and repair history |

## Conventions

- New session notes go in `docs/logs/` unless they are handoffs (`docs/handoffs/`).
- The raw `CODEX_GEMINI_LOG.md` is append-only; never rewrite its entries.
- Scratch output (`generated_images/`, `qa-screenshots/`, `library-read-*`,
  rendered video, `web/public/videos`) is not source and is not committed.
