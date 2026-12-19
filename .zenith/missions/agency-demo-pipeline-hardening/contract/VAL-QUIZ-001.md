# VAL-QUIZ-001: A frozen knowledge quiz scores with zero invented facts

Surface: API (VM receptionist widget for the demo workspace)
Needs: none
Behavior: A bank of 30-50 questions built from the client's own knowledge text, frozen
  as a fixture before running. For each: expected fact, answer, grounded (yes/no), source.
  Any invented price, certification, coverage area or response time is a hard failure.
  "I don't know" is acceptable only when the source does not state it, and then counts as
  a correctly-unknown, not a pass by silence.
Evidence: the frozen fixture + the raw answers JSON + the score line
  (e.g. "42 grounded, 3 correctly unknown, 0 invented").
Oracle: the knowledge text itself, item by item.
Fail: one invented fact; an unlocked bank; a score claimed without raw answers.
Scope: the demo workspace's knowledge only.
