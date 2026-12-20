# VAL-TEARDOWN-001 evidence summary

## Identifiability

The demo workspace is `qa-integ-2612181340` = tenant `a22bf36a-52b7-4494-b848-1a95cfedfd84`
(`workspace_type='demo'`, `status='active'`), owner login
`demo-integ-2612181340@example.invalid` (user `075b860a-ae8b-4e43-af2a-ec4a40a47b07`).
Seeded ids from the run handoff (lead `4f10675b-...`, estimate `6f5c61c6-...`, offer
`bbe5adc0-...`, job `1e6462cd-...`) all live under that tenant.

Per-table read-only counts on the VM (`vm-demo-row-counts.txt`), snapshot ~19:13 UTC:
- qa-integ: contacts 4, contractor_quotes 2, conversation_escalations 9, customer_projects 3,
  knowledge_items 31, messages 79, project_estimates 2, prospect_sessions 2,
  quote_calculations 2, service_jobs 1, tenant_agent_config 1, tenant_members 1,
  ui_command_events 2, webhook_events 17 (48 tables inspected, all others 0).
- All demo tenants together: contacts 27, messages 171, call_logs 71, knowledge_items 70,
  webhook_events 954, and so on.
These counts move while other demo lanes use the workspace; they are point-in-time.

`review_invitations` does not exist on the VM (migration 0052 is local only), so the teardown
does not assume it. The script enumerates tenant-scoped tables dynamically from
`information_schema`, so it covers it when present.

## The command

`web/scripts/teardown-demo-workspace.ts`
- Dry run by default; deletes only with `--yes`.
- Requires an explicit `--slug` or `--tenant`; it never guesses.
- Resolves each target and refuses (nothing deleted) unless `workspace_type='demo'`.
- Only deletes rows through the `tenants` row (all tenant-scoped tables cascade). It refuses
  to delete a member user that is agency staff, belongs to a non-selected workspace, or is
  not an `@example.invalid` address.
- `telephony_numbers` is the single FK that is `SET NULL`, so those rows are reported as
  retained rather than silently orphaned.
- Typechecks: `npx tsc --noEmit` exit 0.

## Dry run against the VM database: PASS

`teardown-dry-run.txt` (2026-12-18T19:19:45Z, via an SSH tunnel; no secret printed):
```
# teardown-demo-workspace (DRY RUN)
Target demo workspaces: a22bf36a-... qa-integ-2612181340 "Dansk Byg Integration Demo" workspace_type=demo status=active
Demo users to remove:   075b860a-ae8b-4e43-af2a-ec4a40a47b07 demo-integ-2612181340@example.invalid
Tenant-scoped rows across 48 tables (total 227):
  contacts 4, contractor_quotes 2, conversation_escalations 23, customer_projects 3,
  knowledge_items 31, messages 122, project_estimates 2, prospect_sessions 2,
  quote_calculations 2, service_jobs 1, tenant_agent_config 1, tenant_members 1,
  ui_command_events 2, webhook_events 31
Dry run only. Nothing was deleted.
```
(The row counts are higher than the 19:13 snapshot because other lanes kept using the demo
workspace between the two reads.)

Refusal paths (`teardown-refusals.txt`):
- no selector -> exit 2, "this command never guesses";
- unknown slug -> exit 1;
- `dansk-byg` whose member is `morten@danskbyg.dk` -> refuses to delete the user.

The destructive path (`--yes`) was deliberately not run.

Correction (2026-12-19, later): migration 0052 was applied to production during the deploy, so `review_invitations` now exists on the VM. The teardown enumerates tenant-scoped tables dynamically, so it covers the table without a code change.
