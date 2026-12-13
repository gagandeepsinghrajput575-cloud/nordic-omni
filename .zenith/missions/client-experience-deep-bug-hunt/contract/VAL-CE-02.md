# VAL-CE-02: Customer scope memory keeps corrected facts and refusals

Surface: library + data (`web/src/lib/identity/customer-linking.ts`, `web/src/lib/db/trusted-records.ts`, `web/src/lib/db/chat.ts`, `agent-worker/services/call_memory.py`)
Needs: none
Behavior: Across turns and channels, the latest corrected area wins (`8 m²` → `6 m²`), a sloped-roof area is never overwritten by a house footprint (definite Danish forms included), a declined budget/address is remembered and never re-asked, a bare postcode (`2600`) is captured, and the structured project state is what feeds estimate math and visit requests.
Evidence: executed parser/merge tests with exact inputs and outputs; separate validator re-runs the same inputs against the shipped functions.
Oracle: `web/test/qa-browser-fixes-2026-12-12.test.ts`, `release-e2e-harness.test.ts` and independent fixtures.
Fail: stale area priced; footprint overwrites roof; refusal dropped or re-asked; postcode missed; project memory diverges from what the estimate used.
Scope: structured memory and parsing only; consent/recording is VAL-CE-07.
