# Brief - Finish, prove and harden the agency demo-preview pipeline

Operator brief (2026-12-18): finish the agency demo-preview pipeline with evidence, not
new scope. Three consecutive end-to-end runs, a frozen knowledge quiz with zero invented
facts, every listed failure mode producing a readable error without a half-created demo,
one real lead through the Windows board, migration 0051 either verified in production or
consciously deferred by the operator, and written reports. "100%" means 3/3 with evidence.

Hard constraints: never touch the call/telephony path; ask before production DB
mutations; one shared preview at http://localhost:3111; keep tsc, the web suite and a
production build green.

Full mission text: the operator's message of 2026-12-18 (Definition of done, Phases 0-7).
