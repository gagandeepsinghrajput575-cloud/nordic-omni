# Decision 002: one VAT-inference default

Date: 2026-12-13. Owner: Gagan (asked directly, answered "Already incl. VAT").

## Problem
Three live surfaces inferred `vat_included` differently for a catalog item with no explicit flag and a neutral unit:
- `web/src/lib/estimation.ts` → false (then the card multiplied by 1.25)
- `web/src/lib/ai/customer-chat.ts` (prompt) → true
- `agent-worker/agents/estimation.py` → true

The same job could be shown ~25 % apart in one conversation.

## Decision
One canonical rule everywhere:
1. An explicit `vat_included` boolean wins.
2. Else a unit saying "ekskl. moms" (without "inkl. moms") → ex-VAT.
3. Else a unit saying "inkl. moms" → VAT-included.
4. Else default to **VAT-included**: catalog prices are consumer prices.

## Applied
- `estimation.ts` `inferVatIncluded` now defaults to true (was false). Chat prompt and Python estimator already matched.
- The portal pricing form now preserves `vat_included` on save, so explicit data survives.
- Pinned by `web/test/client-experience-deep-fixes-2026-12-13.test.ts` ("CE Fix 9" TS and "CE Fix 9b" Python parity).

## Consequence
Any tenant whose catalog prices were actually net will now see 20 % lower displayed prices (VAT no longer added). The owner confirmed prices are entered VAT-included; if a specific tenant is different, set the explicit `vat_included: false` flag on those items.
