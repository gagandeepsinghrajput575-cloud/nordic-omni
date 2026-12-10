# Tasks

- [x] Audit `tenant-actions.ts`, `engine.ts`, `customer-chat.ts`, `web-research.ts`, `db/chat.ts`, and `agent-worker/services/db.py` for knowledge book reads/writes and intent collisions.
- [/] Fix template-matching fallback bug in `owner_quote_builder` and wire autonomous out-of-the-blue research (`runLiveWebResearch`) + 1-tap save.
- [ ] Add universal "Use this / Remember this / Always..." knowledge book writer (`owner_preference` upsert) with strict collision ordering.
- [ ] Add autonomous out-of-the-blue technical/material research fallback in `tenant-actions.ts` (silent no-op when unconfigured so `engine.ts` still handles normal ungrounded replies).
- [ ] Align `web/src/lib/db/chat.ts` and `agent-worker/services/db.py` knowledge formatting so `owner_preference` and `researched_resource` surface clearly across all channels.
- [ ] Add targeted unit tests in `web/test/copilot-chat.test.ts` and `agent-worker/tests/` and run `tsc --noEmit`, `npm test`, and `pytest`.
