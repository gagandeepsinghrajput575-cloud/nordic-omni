# Closeout: Knowledge Book Writer & Autonomous Out-of-the-Blue Research

## Validation Verdicts
| ID | Assertion | Verdict | Evidence |
| --- | --- | --- | --- |
| VAL-01 | Universal "Use this / Remember this / Always..." book writer (`owner_preference` upsert) | **Implemented** | `parseOwnerBookInstruction` + section `3d` in `web/src/lib/copilot/tenant-actions.ts`; unit tests in `web/test/copilot-chat.test.ts` |
| VAL-02 | Zero-collision intent ordering across onboarding, routine controls, pricing lessons, web research, quote builder, and owner book | **Verified** | Strict ordering (`0a-0` -> `0a-0b` -> `0a-1..3` -> `0b` -> `3b` -> `3c` -> `3d` -> `4` -> `4b`) + structural test in `web/test/copilot-chat.test.ts` |
| VAL-03 | Remove `templates[0]` fallback bug in `owner_quote_builder` + auto-research unfamiliar jobs | **Implemented** | `matchTradeTemplateForContext` + auto `runLiveWebResearch` in `web/src/lib/copilot/tenant-actions.ts` |
| VAL-04 | Autonomous out-of-the-blue technical/material/BR18 research in copilot fallback (no-op when unconfigured) | **Implemented** | `isLiveWebSearchConfigured` + `looksLikeOutOfTheBlueResearchQuestion` + section `4b` in `tenant-actions.ts` |
| VAL-05 | Cross-channel knowledge parity (`[Owner Rule]` & `[Researched Resource]` tags) | **Implemented** | `web/src/lib/db/chat.ts` and `agent-worker/services/db.py` |

## Runtime Checks
- `python3 -m py_compile agent-worker/services/db.py agent-worker/agents/customer_agent.py`: **Passed** (exit 0)
- `adminSql` allowlist in `web/src/`: **10 files** (unchanged)
- `adminSql.begin` in `web/src/lib/db/trusted-records.ts`: **2 calls** (unchanged)
- `npx tsc --noEmit`, `npm test`, and `.venv/bin/pytest -q`: **Blocked in sandbox** (`npx` not in PATH; `.venv/bin/python` `Operation not permitted` under sandbox) — run locally in Terminal before pushing.
