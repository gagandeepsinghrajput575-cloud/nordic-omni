# Mission: Butter-Smooth Buyer & Contractor UX Polish

- **Repo:** `/Users/gaganrajput11/the final form` (branch: `feature/check-2`)
- **Started:** 2026-12-04
- **Goals:**
  1. Fix all 7 live-observed UI bugs on `/showcase/[slug]` (`ShowcaseExperience.tsx` + `showcase/[slug]/page.tsx`):
     - Put the real Live Voice Orb ABOVE the fold (remove/demote silent simulated preview card).
     - Fix persona name mismatch (`Freja` vs `Christel` in greeting/UI).
     - Strip internal dev jargon (`azure:da-DK-ChristelNeural`, `PostgreSQL`, `zero telephony`, `≈150ms barge-in`).
     - Fix hard gradient seam, mixed languages, dead vertical void in left orb card, and point "Client portal" to `/c/${workspace.slug}`.
  2. Audit & polish `/c/[slug]` (client white-label login), `/portal` (Today), `/portal/leads` (CallerDirectory), `/portal/chat` (ClientDirectChatPanel), `/embed/[slug]`, `/offer/[token]`, and `/review/[token]` for butter-smooth UX, consistent language, zero raw hex, mobile-safe 48px targets, and zero dead/broken states.
  3. Verify all repo invariants (`adminSql` allowlist = 10, `trusted-records.ts` = 2, zero raw hex in themed TSX).
