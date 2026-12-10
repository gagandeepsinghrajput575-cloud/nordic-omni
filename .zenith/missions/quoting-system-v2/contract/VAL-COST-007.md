# VAL-COST-007: Structured cost ledger

Surface: web quote API + worker persistence + contractor browser.

Needs: COST-001–006.

Behavior: Quote records and contractor views show Base Renovation Scope, Triggered Statutory Compliance & Access/Logistics Adders, and Recommended Contingency & Pre-Inspection Package with reconciled amounts.

Evidence: Live output and DB snapshots for base-only and multi-risk jobs, independently reconciled. Save raw observations under `evidence/VAL-COST-007/`.

Fail: Sections are decorative labels or the same money appears in multiple totals.

Reconcile min/mid/max to integer øre or a declared retail rounding rule. Keep recommended reserves outside the binding amount unless adopted by the contractor. Prove anti-double-count precedence.
