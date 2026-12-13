# VAL-CE-04: Public surfaces are tenant-scoped and identity proof is real

Surface: api (public routes: widget, chat, media upload/file, offer, review, recordings, consent, calendar invite) + library identity linking
Needs: none
Behavior: No public route reads or writes another tenant's rows via a smuggled id/slug/token; anonymous browser history can only merge onto an existing customer with signed owner-issued proof, and two established customers are never merged; media/offer/review/recording links are signed, tenant-bound, and single-purpose.
Evidence: code-path citations for every public route's tenant resolution plus executed isolation tests (`agency-tenant-isolation-2026-12-13.test.ts`, `public-contact-access.test.ts`, `media-privacy-safety.test.ts`) and `db/tests/rls_probe.sql` output if a DB is available.
Oracle: existing isolation suites + independent route-by-route audit.
Fail: any route trusting a body/param tenant; unsigned or cross-tenant token accepted; established contacts merged; token replayable across tenants.
Scope: public/client surfaces; agency-only routes are out of scope.
