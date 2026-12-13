# VAL-CE-01: Homeowner chat decision layer is deterministic and language-correct

Surface: library (shared text-turn decision layer used by `/api/chat/[contactId]` and `/api/widget/[slug]`)
Needs: none
Behavior: On adversarial Danish/English homeowner input, emergency/complaint/human escalation fires exactly when intended (whole-word emergency keywords, no substring false positives like "brand new kitchen" or "not sure"), no emergency is missed ("fire"/"ild"), and the reply language mirrors the customer's active language.
Evidence: executed regression/fuzz tests (`web/test/receptionist-stress-2026-12-13.test.ts`, `qa-fixes-regressions.test.ts`) plus a code-path walk of the precedence order with file:line citations.
Oracle: existing stress suite + independent adversarial inputs re-run by a validator.
Fail: false escalation on an ordinary word; missed life-safety emergency; English turn answered in Danish; complaint loses precedence to generic human handoff.
Scope: text channels only; voice prompt is VAL-CE-07.
