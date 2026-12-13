# VAL-REVIEW-001: Completion-gated review invitation

Surface: portal + token API + PostgreSQL.

Needs: Tenant-owned completed and unfinished jobs.

Behavior: Only a completed job can issue or use a review invite, without using a lead-stage guess as completion. Auth and tenant scope hold on direct APIs and legacy links.

Evidence: Portal walkthrough plus direct HTTP and DB evidence for completed, unfinished, foreign and expired links. Save raw observations under `evidence/VAL-REVIEW-001/`.

Fail: Copy-link UI alone is hidden while mint/GET/POST remain usable for an unfinished job.

Invitation accompanies or promptly follows actual service delivery and is limited to that job. Issuance and send must remain independent of prior dissatisfaction. Validate timing for immediate, late and legacy records against the configured prompt window.
