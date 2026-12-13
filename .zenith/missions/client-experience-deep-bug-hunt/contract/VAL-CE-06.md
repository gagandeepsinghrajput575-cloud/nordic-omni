# VAL-CE-06: Quote/offer lifecycle is idempotent and project-isolated

Surface: api + data (`/api/quotes/offers`, `/offer/[token]`, `/api/tenants/[tenantId]/quote-lessons`)
Needs: none
Behavior: A draft can be edited in place, concurrent creates never duplicate a version, a retried create with the same key returns the same quote (or a 409 for a different contact), publishing Job B's offer never supersedes Job A's, the customer sees the owner-approved immutable version, accepting requires the § 12 CTA, and a +15% overrun produces exactly one alert.
Evidence: executed harness results (`release-e2e-harness.test.ts` on a disposable DB if available, else contract assertions) with before/after row state.
Oracle: release E2E harness + `formal-offer-and-ui.test.ts`.
Fail: duplicate drafts; cross-project supersede; customer sees an unapproved version; missing legal CTA; duplicate overrun alerts.
Scope: web quote lifecycle; voice estimate is VAL-CE-03.
