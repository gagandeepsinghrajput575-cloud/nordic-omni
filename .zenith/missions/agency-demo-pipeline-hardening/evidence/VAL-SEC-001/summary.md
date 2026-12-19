# VAL-SEC-001 evidence summary

Surface: VM https://34.53.211.94.sslip.io, demo workspace `qa-integ-2612181340`
(tenant `a22bf36a-52b7-4494-b848-1a95cfedfd84`), 2026-12-18 19:08-19:21 UTC.
Code checked against the local checkout (`feature/check-2`).

## Case 1 - finite TTL, tampered and expired tokens refused: PASS

TTL is 4 hours:
- `web/src/lib/auth/demo-access.ts:15` `DEMO_TTL_SECONDS = 60 * 60 * 4`
- `:36` `exp: nowSeconds() + ttl`
- `:72` `if (... || payload.exp <= now) return null`
- `:83` cookie `maxAge: DEMO_TTL_SECONDS`

Live evidence (`demo-link-headers.txt`, `ttl-decode.txt`):
- `Set-Cookie` on 2026-12-18 19:08:53 GMT carries `Max-Age=14400`.
- Payload decodes to `{"t":"a22bf36a-52b7-4494-b848-1a95cfedfd84","exp":1797635333}`.
- `exp - issued = 14400` seconds = exactly 4 hours.

Tampered token (last MAC hex character flipped, `tampered-cookie.jar`):
- `GET /portal` -> no demo data; page is the generic login surface (`tampered-portal.html`).
- `GET /portal/leads/4f10675b-...` -> title `Customer · Workspace`, 0 occurrences of the
  tenant's lead name (`tampered-lead-headers.txt`, `tampered-lead.html`).

Expired token:
- The local `SESSION_SECRET` does not match the VM's (`local_secret_matches_vm_token: false`,
  checked by HMAC comparison only; no secret was printed), so an expired token could not be
  minted locally.
- Instead, two tokens were minted inside the VM web container using its own
  `SESSION_SECRET` (read from the process env, never printed): one with `exp = now + 300`,
  one with `exp = now - 60`. Same tenant, same signing key, only `exp` differs.
- Future token -> `<title>Overblik · Dansk Byg Integration Demo</title>` (`future-portal.html`).
- Expired token -> login page, 0 tenant data (`expired-portal.html`). This isolates expiry as
  the rejecting condition.

Valid token for comparison: `GET /portal` -> 200, `<title>Overblik · Dansk Byg Integration Demo</title>`
(`valid-portal-headers.txt`, `valid-portal.html`).

## Case 2 - /api/demo refuses a non-demo workspace: PASS (code + refusal path); not exercisable on the VM

- Every workspace on the VM is `workspace_type='demo'` (8/8, see
  `../VAL-TEARDOWN-001/vm-demo-row-counts.txt` header query or the transcript), so there is no
  non-demo tenant to open.
- Code: `web/src/app/api/demo/[slug]/route.ts:45-49` resolves the slug and, when
  `workspace_type !== 'demo'`, redirects to `/c/<slug>` (the normal login/PWA gate) without
  setting `omni_demo_tenant`.
- Live refusal path: `GET /api/demo/this-slug-does-not-exist` -> `307` to `/c/this-slug-does-not-exist`
  (`demo-unknown-slug-headers.txt`); `GET /c/qa-integ-2612181340` -> 200 HTML with no
  `Set-Cookie: omni_demo_tenant` (`c-route-demo-slug-headers.txt`).
- Gap: the exact `workspace_type !== 'demo'` branch was proven by code inspection only,
  because the VM has no client workspace.

## Case 3 - demo viewer cannot read another tenant's rows: PASS

Cookie: valid `omni_demo_tenant` for `qa-integ` (`demo-cookie.jar`).
- Same tenant: `GET /portal/leads/4f10675b-c7e3-4cc5-8153-b060575f150e` -> 200 and the page
  contains `Mette Jensen` (`same-tenant-lead-headers.txt`, `same-tenant-lead.html`).
- Other tenant: `GET /portal/leads/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa` (Henrik Nielsen,
  `dansk-byg`) -> page stops at the breadcrumb with `notFound` markers, 0 occurrences of
  `Henrik Nielsen` (`cross-tenant-lead-headers.txt`, `cross-tenant-lead.html`).
- The cross-tenant response is HTTP 200 because Next streams the not-found UI; the data
  surface is empty. No other-tenant name, phone or content is present.

## Case 4 - demo mode cannot mutate: PASS

- `POST /api/portal/chat` with the demo cookie and `tenantId=a22bf36a-...`:
  `403 {"error":"Adgang nægtet"}` (`chat-post-headers.txt`, `chat-post-body.txt`, `chat-post-2-body.txt`).
- `POST /api/portal/receptionist-setup` with the demo cookie: `403`, empty body
  (`receptionist-post-headers.txt`, `receptionist-post-body.txt`).
- No write persisted: probe strings `zenith-readonly-probe-20261218` / `zenith probe` are
  absent from `messages` and `knowledge_items` (`probe_message_rows=0`, `probe_knowledge_rows=0`,
  `db-counts-after-mutation-post.txt`). The tenant's message count moved 52 -> 56 between the
  two snapshots because another demo lane was actively using the workspace; that is not the
  probe (0 probe rows).
- Code: `guard.ts:61-65` marks demo sessions read-only; `apiSession` (`:85-88`) rejects them,
  so `apiRequireTenant` returns null and the chat route answers 403. Portal server actions
  return before any write: `leads/actions.ts:72,151,210,232`, `settings/actions.ts:28,81,162`,
  `escalation-actions.ts:12` (`code-lines.txt`).

## Files
`demo-link-headers.txt`, `demo-cookie.jar`, `ttl-decode.txt`, `valid-portal-headers.txt`,
`valid-portal.html`, `tampered-cookie.jar`, `tampered-portal-headers.txt`, `tampered-portal.html`,
`tampered-lead-headers.txt`, `tampered-lead.html`, `future-cookie.jar`, `future-portal.html`,
`expired-cookie.jar`, `expired-portal.html`, `demo-unknown-slug-headers.txt`,
`c-route-demo-slug-headers.txt`, `same-tenant-lead-headers.txt`, `same-tenant-lead.html`,
`cross-tenant-lead-headers.txt`, `cross-tenant-lead.html`, `chat-post-headers.txt`,
`chat-post-body.txt`, `chat-post-2-body.txt`, `receptionist-post-headers.txt`,
`receptionist-post-body.txt`, `db-counts-before-mutation-post.txt`, `db-counts-after-mutation-post.txt`,
`code-lines.txt`.
