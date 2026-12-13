# VAL-CONSENT-003: Web quotes schedule only authorized follow-ups

Surface: web quote API + PostgreSQL.

Needs: CONSENT-001; live local quote API.

Behavior: Without active matching consent an estimate still persists and schedules zero quote reminders. With verified SMS consent exactly two rows are scheduled around +3.5h and +24h with source attribution.

Evidence: Request/response and DB state before and after missing, revoked, cross-tenant and valid grants, including retries. Save raw observations under `evidence/VAL-CONSENT-003/`.

Fail: Any unauthorized row, duplicate pending step, or failed estimate on omitted consent.
