# Mission: Daily UI Declutter, Remove Collisions & Subtle Manual-Edit Settings

- **Repo:** `/Users/gaganrajput11/the final form` (branch: `feature/check-2`)
- **Started:** 2026-12-04
- **Goals:**
  1. Remove/hide simulated demo-theater bloat (`/agency/workforce` out of agency nav) so every agency screen is 100% live data.
  2. Eliminate the "tripled AI" collision on `/portal` by replacing the redundant daily-view clutter with a clean AI-first daily experience (single AI brain in `/portal/chat`, clean daily Overview without duplicate command bar confusion, aligned owner-only quick prompts in `EmbedChatClient.tsx`).
  3. Keep daily contractor screens super minimal while adding a clean, tucked-away **Settings / Manual Edits** entry (and collapsible manual-edit panels inside `/portal/settings`, including a view/edit panel for their saved **AI Rulebook** / `owner_preference` + `researched_resource` items) so contractors can inspect or manually edit anything on demand without bloating their daily workspace.
  4. Verify all repo invariants (`adminSql` allowlist = 10, `trusted-records.ts` = 2, zero raw hex, zero broken tests).
