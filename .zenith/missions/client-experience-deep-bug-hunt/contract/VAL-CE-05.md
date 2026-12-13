# VAL-CE-05: Contractor portal actions are wired and state-safe

Surface: browser (portal pages: `/portal`, `/portal/leads`, `/portal/leads/[id]`, `/portal/chat`, `/portal/settings`, `/portal/simulator`)
Needs: none
Behavior: Every primary action a contractor sees does what it says (no dead button, no silent no-op), forms round-trip and validate, unsent drafts and selected lead context survive navigation/reopen/locale switches, no hidden tab fires network requests the user never triggered, and no stale closure shows another lead's or another tenant's data.
Evidence: source audit with file:line for each action handler plus executed portal regression tests (`portal-performance-regressions.test.ts`, `qa-fixes-regressions.test.ts`); browser click-through only where a real surface exists.
Oracle: existing portal suites + independent handler-to-UI trace.
Fail: a visible action with no working handler; draft lost; stale lead data after switch; tenant filter missing on a query.
Scope: client portal; agency console excluded.
