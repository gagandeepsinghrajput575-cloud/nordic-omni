{
  "tasks": [
    {
      "id": "W1",
      "type": "work",
      "targets": ["VAL-QUIZ-001"],
      "skill": "engineering-mission-playbook",
      "body": "Build a 30-50 question bank from the demo workspace knowledge, freeze it as a JSON fixture, run it against the VM receptionist widget, score grounded / correctly-unknown / invented. Zero invented facts is the bar. Evidence under evidence/VAL-QUIZ-001/.",
      "depends_on": []
    },
    {
      "id": "W2",
      "type": "work",
      "targets": ["VAL-FAIL-001"],
      "skill": "engineering-mission-playbook",
      "body": "For each listed failure mode decide a deterministic check (unit/integration/VM read-only) and record pass/fail with a readable error and no half-created demo. Do not mutate the VM.",
      "depends_on": []
    },
    {
      "id": "W3",
      "type": "work",
      "targets": ["VAL-SEC-001", "VAL-TEARDOWN-001"],
      "skill": "engineering-mission-playbook",
      "body": "Verify demo capability TTL, /api/demo refusal for non-demo, cross-tenant isolation and read-only demo mode (read-only against the VM plus code reading). Write a teardown command that targets ONLY identifiable seeded demo rows; do not execute destructive deletes without the operator.",
      "depends_on": []
    },
    {
      "id": "W4",
      "type": "work",
      "targets": ["VAL-REP-001"],
      "skill": "engineering-mission-playbook",
      "body": "Run the full pipeline three consecutive times on the VM with zero manual steps, recording per-stage seconds, pass/fail and artifact paths in JSON + Markdown. A flake is a bug: find the cause. Depends on the operator's deploy decision (the #quote-draft fix is local only).",
      "depends_on": []
    },
    {
      "id": "W5",
      "type": "work",
      "targets": ["VAL-BOARD-001"],
      "skill": "engineering-mission-playbook",
      "body": "Run one real lead through the Windows board with webBaseUrl on the VM; publish may be a dry run without YouTube credentials and must be labeled so. Blocked on Windows/leads.env credentials.",
      "depends_on": ["W4"]
    },
    {
      "id": "W6",
      "type": "work",
      "targets": ["VAL-DOC-001"],
      "skill": "engineering-mission-playbook",
      "body": "Update START-HERE.md / DEMO-APP-SETUP.md if behavior changed, append a dated CODEX_GEMINI_LOG entry, and write the final report.",
      "depends_on": ["W1", "W2", "W3", "W4", "W5"]
    },
    {
      "id": "V1",
      "type": "validate",
      "targets": ["VAL-QUIZ-001", "VAL-FAIL-001", "VAL-SEC-001", "VAL-TEARDOWN-001"],
      "skill": "user-testing-validator",
      "body": "Re-run the real-surface checks against the captured evidence; verdict per target.",
      "depends_on": ["W1", "W2", "W3"]
    },
    {
      "id": "V2",
      "type": "validate",
      "targets": ["VAL-REP-001", "VAL-BOARD-001"],
      "skill": "user-testing-validator",
      "body": "Inspect the three run reports for a real 3/3 with zero manual steps; verdict per target.",
      "depends_on": ["W4", "W5"]
    },
    {
      "id": "G1",
      "type": "gate",
      "targets": ["VAL-QUIZ-001", "VAL-FAIL-001", "VAL-SEC-001", "VAL-TEARDOWN-001", "VAL-REP-001", "VAL-BOARD-001", "VAL-MIG-001", "VAL-DOC-001"],
      "skill": null,
      "body": "",
      "depends_on": ["V1", "V2"]
    }
  ]
}
