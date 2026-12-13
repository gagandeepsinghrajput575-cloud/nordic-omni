# Quoting system v2 tasks

Gemini Neon is the implementation owner where assigned. Antigravity provides independent review and Codex reproduces gate evidence. Only the active work item may change product files in the isolated worktree. Prices and retention clocks with unresolved dependencies stay pending until the policy is pinned.

```json
{
  "tasks": [
    {
      "id": "C1",
      "type": "work",
      "owner": "Gemini Neon",
      "targets": [
        "VAL-CONSENT-001",
        "VAL-CONSENT-002",
        "VAL-CONSENT-003",
        "VAL-CONSENT-004",
        "VAL-CONSENT-005"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Start with PostgreSQL grant/withdrawal and fail-closed existing writers and sweep. Plan the customer input boundary separately and apply the design brief before UI. Explain race ordering and dry-run transport evidence.",
      "depends_on": []
    },
    {
      "id": "C1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-CONSENT-001",
        "VAL-CONSENT-002",
        "VAL-CONSENT-003",
        "VAL-CONSENT-004",
        "VAL-CONSENT-005"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "C1"
      ]
    },
    {
      "id": "C1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-CONSENT-001",
        "VAL-CONSENT-002",
        "VAL-CONSENT-003",
        "VAL-CONSENT-004",
        "VAL-CONSENT-005"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "C1-validate"
      ]
    },
    {
      "id": "Q1",
      "type": "work",
      "owner": "Gemini Neon",
      "targets": [
        "VAL-QUOTE-001",
        "VAL-QUOTE-002",
        "VAL-QUOTE-003",
        "VAL-QUOTE-004",
        "VAL-QUOTE-005",
        "VAL-QUOTE-006",
        "VAL-QUOTE-007"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Wire non-binding output and formal offer lifecycle in incremental slices. Preserve public/private amounts and use durable versioned snapshots.",
      "depends_on": []
    },
    {
      "id": "Q1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-QUOTE-001",
        "VAL-QUOTE-002",
        "VAL-QUOTE-003",
        "VAL-QUOTE-004",
        "VAL-QUOTE-005",
        "VAL-QUOTE-006",
        "VAL-QUOTE-007"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "Q1"
      ]
    },
    {
      "id": "Q1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-QUOTE-001",
        "VAL-QUOTE-002",
        "VAL-QUOTE-003",
        "VAL-QUOTE-004",
        "VAL-QUOTE-005",
        "VAL-QUOTE-006",
        "VAL-QUOTE-007"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "Q1-validate"
      ]
    },
    {
      "id": "R1",
      "type": "work",
      "owner": "Gemini Neon",
      "targets": [
        "VAL-REVIEW-001",
        "VAL-REVIEW-002",
        "VAL-REVIEW-003",
        "VAL-REVIEW-004"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Cover issue, send, consume and opt-out under the same eligibility model. Complete design brief before UI.",
      "depends_on": []
    },
    {
      "id": "R1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-REVIEW-001",
        "VAL-REVIEW-002",
        "VAL-REVIEW-003",
        "VAL-REVIEW-004"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "R1"
      ]
    },
    {
      "id": "R1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-REVIEW-001",
        "VAL-REVIEW-002",
        "VAL-REVIEW-003",
        "VAL-REVIEW-004"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "R1-validate"
      ]
    },
    {
      "id": "P1",
      "type": "work",
      "owner": "Gemini Neon",
      "targets": [
        "VAL-PRIVACY-001",
        "VAL-PRIVACY-002",
        "VAL-PRIVACY-003",
        "VAL-PRIVACY-004",
        "VAL-PRIVACY-005"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Separate redaction/routing, voice and retention into reviewed patches. Require operator deployment and retention oracles before sealing.",
      "depends_on": []
    },
    {
      "id": "P1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-PRIVACY-001",
        "VAL-PRIVACY-002",
        "VAL-PRIVACY-003",
        "VAL-PRIVACY-004",
        "VAL-PRIVACY-005"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "P1"
      ]
    },
    {
      "id": "P1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-PRIVACY-001",
        "VAL-PRIVACY-002",
        "VAL-PRIVACY-003",
        "VAL-PRIVACY-004",
        "VAL-PRIVACY-005"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "P1-validate"
      ]
    },
    {
      "id": "E1",
      "type": "work",
      "owner": "Gemini Neon",
      "targets": [
        "VAL-COST-001",
        "VAL-COST-002",
        "VAL-COST-003",
        "VAL-COST-004",
        "VAL-COST-005",
        "VAL-COST-006",
        "VAL-COST-007"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Resolve pricing policy dependencies. Pair the deterministic implementations using one fixture corpus and preserve existing input shapes.",
      "depends_on": []
    },
    {
      "id": "E1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-COST-001",
        "VAL-COST-002",
        "VAL-COST-003",
        "VAL-COST-004",
        "VAL-COST-005",
        "VAL-COST-006",
        "VAL-COST-007"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "E1"
      ]
    },
    {
      "id": "E1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-COST-001",
        "VAL-COST-002",
        "VAL-COST-003",
        "VAL-COST-004",
        "VAL-COST-005",
        "VAL-COST-006",
        "VAL-COST-007"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "E1-validate"
      ]
    },
    {
      "id": "M1",
      "type": "work",
      "owner": "Gemini Neon",
      "targets": [
        "VAL-MEDIA-001",
        "VAL-MEDIA-002",
        "VAL-MEDIA-003",
        "VAL-MEDIA-004",
        "VAL-MEDIA-005",
        "VAL-MEDIA-006"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Join two-pass evidence and guarded pricing to sanitized output and review workflows.",
      "depends_on": [
        "P1",
        "E1"
      ]
    },
    {
      "id": "M1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-MEDIA-001",
        "VAL-MEDIA-002",
        "VAL-MEDIA-003",
        "VAL-MEDIA-004",
        "VAL-MEDIA-005",
        "VAL-MEDIA-006"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "M1"
      ]
    },
    {
      "id": "M1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-MEDIA-001",
        "VAL-MEDIA-002",
        "VAL-MEDIA-003",
        "VAL-MEDIA-004",
        "VAL-MEDIA-005",
        "VAL-MEDIA-006"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "M1-validate"
      ]
    },
    {
      "id": "X1",
      "type": "work",
      "owner": "Codex",
      "targets": [
        "VAL-VERIFY-001",
        "VAL-VERIFY-002",
        "VAL-VERIFY-003"
      ],
      "skill": "engineering-mission-playbook",
      "body": "Maintain migration/test infrastructure and reconcile evidence across the actual surfaces.",
      "depends_on": [
        "C1",
        "Q1",
        "R1",
        "P1",
        "E1",
        "M1"
      ]
    },
    {
      "id": "X1-validate",
      "type": "validate",
      "owner": "Antigravity and Codex",
      "targets": [
        "VAL-VERIFY-001",
        "VAL-VERIFY-002",
        "VAL-VERIFY-003"
      ],
      "skill": "flow-validator",
      "body": "Run independent scrutiny and cold real-surface checks using the exact assertion Evidence and Fail fields. Record a separate verdict with raw evidence for each target.",
      "depends_on": [
        "X1"
      ]
    },
    {
      "id": "X1-gate",
      "type": "gate",
      "owner": "Codex",
      "targets": [
        "VAL-VERIFY-001",
        "VAL-VERIFY-002",
        "VAL-VERIFY-003"
      ],
      "skill": null,
      "body": "",
      "depends_on": [
        "X1-validate"
      ]
    }
  ]
}
```
