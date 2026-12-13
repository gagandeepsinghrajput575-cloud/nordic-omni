# Quoting system v2

Zenith Mode B. Build and verify the three tracks in the supplied brief on the checked-in baseline and the 70 changes already present when the mission started. The accepted scope includes all requested product surfaces. 

## Capability inventory

| Workflow | Current entry points | Contract |
| --- | --- | --- |
| Customer quote request and reminder permission | Quote API, chat, voice, scheduler, follow-up sweep, PostgreSQL | CONSENT-001–005 |
| Non-binding estimate and formal offer | Web, chat, voice, contractor review and consumer acceptance, durable confirmation | QUOTE-001–007 |
| Completed-job review | Contractor lead page, token mint, public review get/post, invite opt-out | REVIEW-001–004 |
| Privacy and transparency | Upload, Kimi routing, LiveKit intake and recording, retention worker | PRIVACY-001–005 |
| Deterministic pricing | Cost Ledger import, TypeScript/Python engines, templates, operator ledger | COST-001–007 |
| Guided inspection | Upload, inference schema, inspection persistence, UI and pricing gates | MEDIA-001–006 |
| Compatibility and evidence | Migration chain, RLS, dual execution, full suites, real customer entry points | VERIFY-001–003 |

## Baseline and isolation

- Source checkout is feature/check-2 at 995363e. Local checkpoint codex/quoting-v2-checkpoint is 6bb42debb8f5d0eca1ad2b9182f2cd822e26b4d8. It recorded all 70 paths without modifying the original index.
- Managed implementation root is `/Users/gaganrajput11/.codex/worktrees/quoting-system-v2/the final form`. Keep the checkpoint as the diff base.
- TypeScript and the full web suite passed at baseline using Node from the local nvm installation. Python baseline was 78 passing, five skipped, with two additional real PostgreSQL integration tests passing after opting in. See the timestamped logs in evidence/baseline.
- Configured web and worker DB endpoints are on localhost port 54330. Use a dedicated scratch database for new migrations and fixtures. All outbound messaging, calls and media use synthetic inputs and controlled destinations.
- Gemini Neon checks public sources. Antigravity receives scoped work and source findings from Codex. Codex owns the contract, integrates isolated edits and closes gates on cold evidence.

## Oracles

- The user-provided research is the initial pricing, legal and inspection input. Danish statutory claims and provider data-handling guarantees require primary confirmation before release.
- Use operator-stored cost tables or explicit unknowns for municipal and product rates. Compare independent expected amounts and identical shared fixtures in both engines.
- Preserve tenant scoping, immutability and the existing trusted-records adminSql contracts. Keep automated non-binding price indications distinct from reviewed formal offers in persisted state.
- Track per-assertion proof. UI claims require actual navigation and screenshots, persistence requires isolated database observations and external provider policy requires deployment evidence.
