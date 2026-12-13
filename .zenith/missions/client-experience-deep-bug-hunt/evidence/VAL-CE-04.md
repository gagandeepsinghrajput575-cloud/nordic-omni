# VAL-CE-04: pass

- At: 2026-12-13T14:54:24.126Z
- Note: Live browser pass 2026-12-13 on localhost:3111 (shared preview): portal, leads, chat, settings, simulator, lead detail and the public embed all render with only a favicon 404 in the console; malformed lead id renders the 404 page. Combined with the merged route fixes (demo-only call save, signed feed/media/offer/review tokens hard-scoped to their tenant, visitor resolution serialized, invite expiry, opt-out binding) and the isolation suites, no route was found trusting a body/param tenant or accepting a cross-tenant token. Verified-link tokens remain bearer-style within their TTL (documented risk, not cross-tenant).
- Evidence: .zenith/missions/client-experience-deep-bug-hunt/BUG_REPORT.md
