# VAL-CE-08: Redundancy is identified with evidence, not guessed

Surface: repo (client-facing web + worker code paths)
Needs: none
Behavior: Every claimed redundancy (duplicate handler, dead branch, unused dependency, two sources of truth for the same decision, shadowed component) is backed by a repo-wide usage search showing the duplicate and naming which copy is live; each is either removed safely with a green suite or documented as intentional with the reason.
Evidence: grep/usage output with counts, the file:line of both copies, and the suite result after any removal.
Oracle: TypeScript + web test suite + worker tests after each removal.
Fail: "looks unused" without a usage search; removing a still-referenced symbol; leaving two divergent live copies without a decision record.
Scope: client-facing code; unrelated agency-only duplication is only reported.
