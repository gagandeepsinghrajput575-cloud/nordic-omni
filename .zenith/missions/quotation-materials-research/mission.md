# Mission: Quotation System Evaluation, Material Recommendations & AI Web Research

## Objective
1. Evaluate the current quotation system from both the homeowner (customer) and contractor (client) perspectives.
2. Add structured, trade-aware Material Recommendations (Budget / Standard / Premium) to customer quote cards and contractor quote breakdowns without leaking internal COGS/margins.
3. Give the contractor's AI copilot safe, real live internet research + reasoning + 1-tap saving of verified resources into `public.knowledge_items` so future voice calls, website chats, and quotes improve automatically.

## Verification Contracts
- `VAL-QMR-001`: `web/src/lib/quotes/material-recommendations.ts` produces deterministic 3-tier Danish material recommendations (Budget / Standard / Premium) for trades (bathroom, kitchen, VVS, painting, roofing, flooring, electrical, general), stripping contractor-only notes from public payloads.
- `VAL-QMR-002`: `sanitizePublicEstimatePayload` attaches public `materialRecommendations` while preserving `stripInternalLedgerKeys` (zero COGS/margin leakage), and both `EmbedChatClient.tsx` and `ChatClient.tsx` render the material recommendations cleanly with zero raw hex colors.
- `VAL-QMR-003`: `web/src/lib/ai/web-research.ts` enforces SSRF protection (HTTPS-only, blocks private/loopback/metadata IPs), supports real live search providers (`TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `GEMINI_API_KEY`) + direct URL inspection, synthesizes reasoned findings with citations, and fails closed honestly when unconfigured.
- `VAL-QMR-004`: `web/src/lib/copilot/tenant-actions.ts` handles research requests + saving researched resources into `public.knowledge_items` via RLS `withUser`, keeping `adminSql` strictly in the 10 allowlisted files and `trusted-records.ts` at 2 `adminSql.begin` calls.
