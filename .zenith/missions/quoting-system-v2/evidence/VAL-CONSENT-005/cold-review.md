# Cold review of the first Neon migration

The migration applied in the disposable PostgreSQL database. The scheduler is declared SECURITY DEFINER and is executable by omni_app. It checks current_user against omni_app inside the function. PostgreSQL evaluates current_user as the function owner there, so the intended app identity check is skipped.

An independent transaction set the role to omni_app with an empty authenticated user. A direct call returned zero rows instead of an authorization error. The synthetic fixture had no grant and the transaction was rolled back. See cold-scheduler-role.log.

Before closing the gate, enforce the caller boundary in the database and prove that missing identity and a wrong-tenant identity are denied. Also prove authorized web and worker scheduling still succeeds with a matching grant.

The first cold run of `db/tests/quote_consent_probe.sql` also stopped at PostgreSQL's unsupported `min(uuid)` aggregate when selecting the one claimed fixture. Fix the test to select a deterministic UUID using supported operations and keep its separate one-row assertion. See `first-neon-consent-db-probe.log`.

A scratch-only test copy that corrected the aggregate reached the retention assertion. Deleting an eligible grant invokes the foreign key's ON DELETE SET NULL action, which the append-only trigger on revocations rejects. Preserve durable suppression while making permitted retention purges work. See `first-neon-consent-db-probe-portable.log`.

TypeScript passed and the worker suite passed. The full web suite failed the existing owner-pool allowlist because the new consent module imported the owner pool. Move privileged persistence behind the existing trusted database boundary and keep the guard test intact. See `../VAL-VERIFY-003/neon-first-slice-web.log`.
