# Multi-client isolation

How the platform keeps several contractor workspaces apart, and what is shared on purpose.

## Isolated (enforced, not by UI)

- **Database:** every tenant table runs under RLS for the `omni_app` role, with identity injected per transaction (`app.user_id` for portal/agency, `app.public_contact_id` for public chat/call links). A client session sees only its own tenant; absence of a policy means denied.
- **Trusted server writes:** `trusted-records.ts` always filters by `tenant_id` (and `contact_id` where relevant), and rejects cross-tenant contacts, call logs, projects and quotes.
- **Voice worker:** the tenant comes from the signed session metadata or the dialled DID. It never falls back to "the first tenant", the contact is looked up inside that tenant, and call/estimate/visit writes are tenant-guarded in SQL.
- **Public surfaces:** the website widget resolves a tenant by slug; showcase links are per slug; prospect sessions are token-bound and expiring; media and offer links are signed and bound to `(tenant, contact, quote/version)`.
- **Verified customer links:** owner-issued, tenant- and contact-bound HMAC links. A shared phone number never auto-merges two people.
- **Agency actions:** the agency may act on any workspace, but a requested workspace is always explicit. There is no "first tenant" default in SMS, AI chat or booking.

## Shared on purpose

- Rate limiters (per IP / per contact) - protect the whole service.
- The in-process SMS demo store - filtered per tenant on every read; no carrier is connected.
- The preview cookie - one agency preview per browser (see limits).
- Worker call capacity - one slot pool for all tenants.

## Known limits

- **One preview at a time per browser:** `omni_preview_tenant` is a single cookie, so two tabs previewing two clients would fight over it. The banner names the active workspace and the exit action clears it. This is a convenience limit, not a data boundary: agency staff may see every tenant anyway.
- **Call capacity is global:** `MAX_CONCURRENT_CALLS` is shared, so a busy client can occupy the pool. With one worker on an 8 GB machine keep the limit small; a per-client worker pool would need per-client agent names at deploy time.
- **In-memory stores are per process:** SMS demo records and calendar holds reset on restart and are not shared across instances. They are demo/optimistic state, never the system of record.
- **Documented history over code:** the SQL enum is the source of truth for pipeline stages; TypeScript lists mirror it and are covered by tests.
