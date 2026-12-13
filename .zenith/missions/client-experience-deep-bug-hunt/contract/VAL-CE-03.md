# VAL-CE-03: Estimates are honest, non-binding, and confidence-gated

Surface: library (`web/src/lib/estimation.ts`, `web/src/lib/quotes/unit-economics-engine.ts`, `web/src/lib/ai/customer-chat.ts`, `web/src/lib/ai/video-inspector.ts`)
Needs: none
Behavior: A homeowner estimate shows a range only, includes Danish VAT exactly once, is labelled non-binding ("vejledende overslag"), contains no DKK figures the server did not compute, and a low-confidence visual measurement is never priced as if confirmed.
Evidence: executed arithmetic checks (manual recomputation) plus code-path citations for the confidence gate and prose stripping.
Oracle: `web/test/estimation.test.ts`, `enterprise-unit-economics.test.ts`, `quote-legal-compliance.test.ts` and an independent manual recomputation.
Fail: VAT doubled or missing; single exact price presented; unbacked kroner figure in prose; low-confidence photo area priced.
Scope: Stage-1 indication; the formal binding offer is VAL-CE-06.
