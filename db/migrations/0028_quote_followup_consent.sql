-- 0028 — Quote Follow-Up Consent Ledger, Fail-Closed Scheduling, Sweep Claim & Retention
-- Implements VAL-CONSENT-001 through VAL-CONSENT-005 at the database layer so
-- TypeScript (omni_app / adminSql), Python (worker), and direct SQL writers
-- enforce one identical rule for tenant, contact, purpose, channel, and endpoint.
BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Canonical endpoint normalization (matches Python services.phone.normalize_phone
--    and migration 0017 phone normalization parity).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_consent_endpoint(
    p_channel TEXT,
    p_raw TEXT
) RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
    v_channel TEXT := lower(btrim(COALESCE(p_channel, '')));
    v_raw     TEXT := btrim(COALESCE(p_raw, ''));
    v_digits  TEXT;
BEGIN
    IF v_raw = '' THEN
        RETURN NULL;
    END IF;

    IF v_channel IN ('sms', 'whatsapp') THEN
        IF v_raw LIKE '00%' THEN
            v_raw := '+' || substr(v_raw, 3);
        END IF;
        v_digits := regexp_replace(v_raw, '[^0-9]', '', 'g');
        IF length(v_digits) < 7 OR length(v_digits) > 15 THEN
            RETURN NULL;
        END IF;
        RETURN '+' || v_digits;
    ELSIF v_channel = 'email' THEN
        v_raw := lower(v_raw);
        IF position('@' IN v_raw) <= 1 THEN
            RETURN NULL;
        END IF;
        RETURN v_raw;
    END IF;

    RETURN NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION public.normalize_consent_endpoint(TEXT, TEXT) TO omni_app;

-- ---------------------------------------------------------------------------
-- 2. Immutable append-only consent grants (VAL-CONSENT-001, VAL-CONSENT-002)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_consent_grants (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    contact_id          UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
    purpose             VARCHAR(64) NOT NULL DEFAULT 'quote_followup'
                            CHECK (purpose IN ('quote_followup')),
    channel             VARCHAR(32) NOT NULL
                            CHECK (channel IN ('sms', 'whatsapp')),
    normalized_endpoint TEXT NOT NULL
                            CHECK (normalized_endpoint = public.normalize_consent_endpoint(channel, normalized_endpoint)),
    contractor_name     TEXT NOT NULL CHECK (length(btrim(contractor_name)) > 0),
    copy_version        VARCHAR(64) NOT NULL CHECK (length(btrim(copy_version)) > 0),
    rendered_wording    TEXT NOT NULL CHECK (length(btrim(rendered_wording)) >= 20),
    withdrawal_notice   TEXT NOT NULL CHECK (length(btrim(withdrawal_notice)) >= 10),
    auth_mechanism      VARCHAR(32) NOT NULL
                            CHECK (auth_mechanism IN ('authenticated_session', 'signed_customer_link', 'voice_recorded_opt_in')),
    source              VARCHAR(64) NOT NULL CHECK (length(btrim(source)) > 0),
    granted_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at        TIMESTAMPTZ,
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_consent_grants_lookup
    ON public.marketing_consent_grants (tenant_id, contact_id, purpose, channel, normalized_endpoint, granted_at DESC);

CREATE INDEX IF NOT EXISTS idx_consent_grants_retention
    ON public.marketing_consent_grants (tenant_id, granted_at, last_used_at);

-- ---------------------------------------------------------------------------
-- 3. Immutable append-only consent revocations / suppressions (VAL-CONSENT-002, VAL-CONSENT-005)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketing_consent_revocations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    contact_id          UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    grant_id            UUID,
    purpose             VARCHAR(64) NOT NULL DEFAULT 'quote_followup'
                            CHECK (purpose IN ('quote_followup', 'all')),
    channel             VARCHAR(32) NOT NULL DEFAULT 'all'
                            CHECK (channel IN ('sms', 'whatsapp', 'all')),
    normalized_endpoint TEXT NOT NULL CHECK (length(btrim(normalized_endpoint)) >= 7),
    revocation_source   VARCHAR(64) NOT NULL CHECK (length(btrim(revocation_source)) > 0),
    reason              TEXT NOT NULL DEFAULT 'customer_opt_out',
    idempotency_key     TEXT,
    revoked_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata            JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_consent_revocations_lookup
    ON public.marketing_consent_revocations (tenant_id, normalized_endpoint, channel, revoked_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_consent_revocations_idempotency
    ON public.marketing_consent_revocations (tenant_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Immutability guards on consent evidence and revocations (VAL-CONSENT-002)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_marketing_consent_grants_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF current_user = 'omni_app' THEN
            RAISE EXCEPTION 'marketing_consent_grants evidence is immutable for omni_app';
        END IF;
        IF current_setting('app.consent_retention_purge', true) IS DISTINCT FROM 'on' THEN
            RAISE EXCEPTION 'marketing_consent_grants rows may only be removed by the retention purge job';
        END IF;
        RETURN OLD;
    END IF;

    -- UPDATE: only last_used_at may advance monotonically; all evidence columns are immutable.
    IF current_user = 'omni_app' THEN
        RAISE EXCEPTION 'marketing_consent_grants evidence cannot be updated by omni_app';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.contact_id IS DISTINCT FROM OLD.contact_id
       OR NEW.purpose IS DISTINCT FROM OLD.purpose
       OR NEW.channel IS DISTINCT FROM OLD.channel
       OR NEW.normalized_endpoint IS DISTINCT FROM OLD.normalized_endpoint
       OR NEW.contractor_name IS DISTINCT FROM OLD.contractor_name
       OR NEW.copy_version IS DISTINCT FROM OLD.copy_version
       OR NEW.rendered_wording IS DISTINCT FROM OLD.rendered_wording
       OR NEW.withdrawal_notice IS DISTINCT FROM OLD.withdrawal_notice
       OR NEW.auth_mechanism IS DISTINCT FROM OLD.auth_mechanism
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
       OR NEW.metadata IS DISTINCT FROM OLD.metadata THEN
        RAISE EXCEPTION 'marketing_consent_grants evidence columns are append-only and immutable';
    END IF;

    IF NEW.last_used_at IS NULL
       OR NEW.last_used_at < COALESCE(OLD.last_used_at, OLD.granted_at) THEN
        RAISE EXCEPTION 'marketing_consent_grants.last_used_at may only advance monotonically';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS marketing_consent_grants_immutable ON public.marketing_consent_grants;
CREATE TRIGGER marketing_consent_grants_immutable
    BEFORE UPDATE OR DELETE ON public.marketing_consent_grants
    FOR EACH ROW EXECUTE FUNCTION public.guard_marketing_consent_grants_immutable();

CREATE OR REPLACE FUNCTION public.guard_marketing_consent_revocations_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    RAISE EXCEPTION 'marketing_consent_revocations is append-only; suppressions cannot be mutated or deleted';
END;
$$;

DROP TRIGGER IF EXISTS marketing_consent_revocations_immutable ON public.marketing_consent_revocations;
CREATE TRIGGER marketing_consent_revocations_immutable
    BEFORE UPDATE OR DELETE ON public.marketing_consent_revocations
    FOR EACH ROW EXECUTE FUNCTION public.guard_marketing_consent_revocations_immutable();

-- Ensure grants belong to a real contact in the same tenant.
CREATE OR REPLACE FUNCTION public.validate_consent_grant_contact_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM public.contacts c
         WHERE c.id = NEW.contact_id
           AND c.tenant_id = NEW.tenant_id
    ) THEN
        RAISE EXCEPTION 'consent grant contact % does not belong to tenant %', NEW.contact_id, NEW.tenant_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS marketing_consent_grants_contact_scope ON public.marketing_consent_grants;
CREATE TRIGGER marketing_consent_grants_contact_scope
    BEFORE INSERT ON public.marketing_consent_grants
    FOR EACH ROW EXECUTE FUNCTION public.validate_consent_grant_contact_scope();

-- ---------------------------------------------------------------------------
-- 5. Single DB authorization predicates (used by scheduler, trigger, and sweep)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.find_active_quote_consent_grant(
    p_tenant_id UUID,
    p_contact_id UUID,
    p_purpose TEXT,
    p_channel TEXT,
    p_raw_endpoint TEXT
) RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_endpoint         TEXT;
    v_contact_endpoint TEXT;
    v_grant            RECORD;
BEGIN
    v_endpoint := public.normalize_consent_endpoint(p_channel, p_raw_endpoint);
    IF v_endpoint IS NULL THEN
        RETURN NULL;
    END IF;

    -- Verify contact belongs to tenant and its CURRENT destination matches.
    -- Changing a phone number invalidates prior grants until a fresh grant is given.
    SELECT public.normalize_consent_endpoint(p_channel, c.phone_number)
      INTO v_contact_endpoint
      FROM public.contacts c
     WHERE c.id = p_contact_id
       AND c.tenant_id = p_tenant_id;

    IF v_contact_endpoint IS NULL OR v_contact_endpoint <> v_endpoint THEN
        RETURN NULL;
    END IF;

    SELECT g.id, g.granted_at
      INTO v_grant
      FROM public.marketing_consent_grants g
     WHERE g.tenant_id = p_tenant_id
       AND g.contact_id = p_contact_id
       AND g.purpose = p_purpose
       AND g.channel = p_channel
       AND g.normalized_endpoint = v_endpoint
     ORDER BY g.granted_at DESC, g.id DESC
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- Any revocation at or after granted_at for this tenant + endpoint + channel/purpose suppresses the grant.
    IF EXISTS (
        SELECT 1
          FROM public.marketing_consent_revocations r
         WHERE r.tenant_id = p_tenant_id
           AND (
               r.grant_id = v_grant.id
               OR (
                   r.normalized_endpoint = v_endpoint
                   AND (r.channel = p_channel OR r.channel = 'all')
                   AND (r.purpose = p_purpose OR r.purpose = 'all')
                   AND r.revoked_at >= v_grant.granted_at
               )
           )
    ) THEN
        RETURN NULL;
    END IF;

    RETURN v_grant.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_quote_consent_grant_active(
    p_grant_id UUID,
    p_tenant_id UUID,
    p_contact_id UUID,
    p_purpose TEXT,
    p_channel TEXT,
    p_raw_endpoint TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_endpoint         TEXT;
    v_contact_endpoint TEXT;
    v_granted_at       TIMESTAMPTZ;
BEGIN
    IF p_grant_id IS NULL THEN
        RETURN FALSE;
    END IF;

    v_endpoint := public.normalize_consent_endpoint(p_channel, p_raw_endpoint);
    IF v_endpoint IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT public.normalize_consent_endpoint(p_channel, c.phone_number)
      INTO v_contact_endpoint
      FROM public.contacts c
     WHERE c.id = p_contact_id
       AND c.tenant_id = p_tenant_id;

    IF v_contact_endpoint IS NULL OR v_contact_endpoint <> v_endpoint THEN
        RETURN FALSE;
    END IF;

    SELECT g.granted_at
      INTO v_granted_at
      FROM public.marketing_consent_grants g
     WHERE g.id = p_grant_id
       AND g.tenant_id = p_tenant_id
       AND g.contact_id = p_contact_id
       AND g.purpose = p_purpose
       AND g.channel = p_channel
       AND g.normalized_endpoint = v_endpoint;

    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM public.marketing_consent_revocations r
         WHERE r.tenant_id = p_tenant_id
           AND (
               r.grant_id = p_grant_id
               OR (
                   r.normalized_endpoint = v_endpoint
                   AND (r.channel = p_channel OR r.channel = 'all')
                   AND (r.purpose = p_purpose OR r.purpose = 'all')
                   AND r.revoked_at >= v_granted_at
               )
           )
    ) THEN
        RETURN FALSE;
    END IF;

    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.find_active_quote_consent_grant(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, omni_app;
REVOKE ALL ON FUNCTION public.is_quote_consent_grant_active(UUID, UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, omni_app;

-- ---------------------------------------------------------------------------
-- 6. Harden public.followup_sequences (VAL-CONSENT-003, 004, 005)
-- ---------------------------------------------------------------------------
ALTER TABLE public.followup_sequences
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(64) NOT NULL DEFAULT 'quote_followup',
    ADD COLUMN IF NOT EXISTS destination_endpoint TEXT,
    ADD COLUMN IF NOT EXISTS consent_grant_id UUID REFERENCES public.marketing_consent_grants(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS claim_token UUID,
    ADD COLUMN IF NOT EXISTS delivery_attempt_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS provider_message_id TEXT,
    ADD COLUMN IF NOT EXISTS suppression_reason TEXT;

-- Expand status CHECK constraint to keep claimed, attempted, sent, and suppressed distinct.
DO $$
DECLARE
    v_constraint TEXT;
BEGIN
    SELECT c.conname
      INTO v_constraint
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'followup_sequences'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) LIKE '%status%pending%sent%';

    IF v_constraint IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.followup_sequences DROP CONSTRAINT %I', v_constraint);
    END IF;
END $$;

ALTER TABLE public.followup_sequences
    ADD CONSTRAINT followup_sequences_status_check
    CHECK (status IN ('pending', 'claimed', 'attempted', 'sent', 'cancelled', 'suppressed', 'failed'));

-- Enforce that no row can ever be labeled 'sent' without both an active consent_grant_id
-- and a non-empty delivery receipt (provider_message_id + delivered_at).
-- Existing historical rows (if any) are marked NOT VALID only for legacy data migration safety,
-- while all new inserts and updates are strictly enforced.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conname = 'followup_sequences_sent_requires_receipt_and_consent'
    ) THEN
        ALTER TABLE public.followup_sequences
            ADD CONSTRAINT followup_sequences_sent_requires_receipt_and_consent
            CHECK (
                status <> 'sent'
                OR (
                    consent_grant_id IS NOT NULL
                    AND provider_message_id IS NOT NULL
                    AND length(btrim(provider_message_id)) > 0
                    AND delivered_at IS NOT NULL
                )
            ) NOT VALID;
    END IF;
END $$;

-- Prevent duplicate pending steps for the same tenant/contact/purpose/channel/step
-- without blocking a new estimate transaction if a prior step is mid-claim.
CREATE UNIQUE INDEX IF NOT EXISTS idx_followup_sequences_unique_active_step
    ON public.followup_sequences (tenant_id, contact_id, purpose, channel, step)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_followup_sequences_consent_grant
    ON public.followup_sequences (consent_grant_id)
    WHERE consent_grant_id IS NOT NULL;

-- Fail-closed SECURITY INVOKER trigger on followup_sequences so current_user
-- accurately identifies the caller role (omni_app vs table owner/worker).
-- Defends against direct inserts, forged scope, revoked grants, changed endpoints,
-- fake 'sent' inserts, and omni_app attempts to manufacture claimed/attempted/sent
-- states or delivery receipts while preserving pending -> cancelled updates.
CREATE OR REPLACE FUNCTION public.guard_followup_sequences_consent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
    v_endpoint TEXT;
BEGIN
    -- Hard-block omni_app direct inserts and non-cancellation updates.
    IF current_user = 'omni_app' THEN
        IF TG_OP = 'INSERT' THEN
            RAISE EXCEPTION 'followup_sequences direct insert is forbidden for omni_app; use schedule_quote_followups_for_user';
        END IF;

        -- omni_app may ONLY cancel an existing pending row (booking/manual cancellation)
        -- and may NEVER manufacture claimed, attempted, sent, failed, or suppressed states
        -- or alter delivery receipt / consent / scope columns.
        IF OLD.status <> 'pending' OR NEW.status <> 'cancelled' THEN
            RAISE EXCEPTION 'omni_app may only cancel pending followup_sequences rows (attempted % -> %)', OLD.status, NEW.status;
        END IF;

        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
           OR NEW.contact_id IS DISTINCT FROM OLD.contact_id
           OR NEW.purpose IS DISTINCT FROM OLD.purpose
           OR NEW.step IS DISTINCT FROM OLD.step
           OR NEW.channel IS DISTINCT FROM OLD.channel
           OR NEW.destination_endpoint IS DISTINCT FROM OLD.destination_endpoint
           OR NEW.consent_grant_id IS DISTINCT FROM OLD.consent_grant_id
           OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at
           OR NEW.claimed_at IS DISTINCT FROM OLD.claimed_at
           OR NEW.claim_token IS DISTINCT FROM OLD.claim_token
           OR NEW.delivery_attempt_at IS DISTINCT FROM OLD.delivery_attempt_at
           OR NEW.delivered_at IS DISTINCT FROM OLD.delivered_at
           OR NEW.provider_message_id IS DISTINCT FROM OLD.provider_message_id
           OR NEW.suppression_reason IS DISTINCT FROM OLD.suppression_reason
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'omni_app cannot modify followup_sequences delivery, receipt, or scope columns';
        END IF;

        RETURN NEW;
    END IF;

    -- Allow owner-only legacy fixture seeding in isolated disposable test DBs.
    IF TG_OP = 'INSERT'
       AND current_setting('app.allow_legacy_followup_fixture', true) = 'on' THEN
        RETURN NEW;
    END IF;

    -- Normalize destination endpoint from NEW or current contact phone.
    IF NEW.destination_endpoint IS NOT NULL THEN
        v_endpoint := public.normalize_consent_endpoint(NEW.channel, NEW.destination_endpoint);
    ELSE
        SELECT public.normalize_consent_endpoint(NEW.channel, c.phone_number)
          INTO v_endpoint
          FROM public.contacts c
         WHERE c.id = NEW.contact_id
           AND c.tenant_id = NEW.tenant_id;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_endpoint IS NULL THEN
            RAISE EXCEPTION 'followup_sequences requires a valid normalized destination endpoint for channel %', NEW.channel;
        END IF;
        NEW.destination_endpoint := v_endpoint;

        IF NEW.consent_grant_id IS NULL THEN
            RAISE EXCEPTION 'followup_sequences insert rejected: active consent_grant_id is required';
        END IF;

        IF NOT public.is_quote_consent_grant_active(
            NEW.consent_grant_id,
            NEW.tenant_id,
            NEW.contact_id,
            NEW.purpose,
            NEW.channel,
            NEW.destination_endpoint
        ) THEN
            RAISE EXCEPTION 'followup_sequences insert rejected: consent grant % is invalid, revoked, or mismatched in scope/endpoint', NEW.consent_grant_id;
        END IF;

        IF NEW.status = 'sent' AND (
            NEW.provider_message_id IS NULL
            OR length(btrim(NEW.provider_message_id)) = 0
            OR NEW.delivered_at IS NULL
        ) THEN
            RAISE EXCEPTION 'followup_sequences insert rejected: status=sent requires provider_message_id and delivered_at';
        END IF;

        RETURN NEW;
    END IF;

    -- TG_OP = 'UPDATE' (owner/worker/SECURITY DEFINER triggers):
    -- Always allow terminal cancellation, suppression, or failure transitions
    -- (preserves customer reply trigger, booking cancellation, opt-out suppression, and transport errors).
    IF NEW.status IN ('cancelled', 'suppressed', 'failed') THEN
        RETURN NEW;
    END IF;

    -- Any transition into pending, claimed, attempted, or sent must prove active consent.
    IF v_endpoint IS NULL THEN
        RAISE EXCEPTION 'followup_sequences update rejected: destination endpoint is missing or invalid';
    END IF;
    NEW.destination_endpoint := v_endpoint;

    IF NEW.consent_grant_id IS NULL
       OR NOT public.is_quote_consent_grant_active(
            NEW.consent_grant_id,
            NEW.tenant_id,
            NEW.contact_id,
            NEW.purpose,
            NEW.channel,
            NEW.destination_endpoint
       ) THEN
        RAISE EXCEPTION 'followup_sequences update rejected: consent grant is missing, revoked, or out of scope';
    END IF;

    IF NEW.status = 'sent' AND (
        NEW.provider_message_id IS NULL
        OR length(btrim(NEW.provider_message_id)) = 0
        OR NEW.delivered_at IS NULL
    ) THEN
        RAISE EXCEPTION 'followup_sequences update rejected: status=sent requires provider_message_id and delivered_at';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_followup_sequences_consent() FROM PUBLIC;
DROP TRIGGER IF EXISTS followup_sequences_consent_guard ON public.followup_sequences;
CREATE TRIGGER followup_sequences_consent_guard
    BEFORE INSERT OR UPDATE ON public.followup_sequences
    FOR EACH ROW EXECUTE FUNCTION public.guard_followup_sequences_consent();

-- ---------------------------------------------------------------------------
-- 7. Immediate suppression trigger on consent revocation (VAL-CONSENT-005)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.suppress_followups_on_revocation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
    UPDATE public.followup_sequences f
       SET status = 'suppressed',
           suppression_reason = 'consent_revoked',
           updated_at = now(),
           payload = f.payload || jsonb_build_object(
               'suppression_reason', 'consent_revoked',
               'revoked_at', NEW.revoked_at,
               'revocation_id', NEW.id,
               'revocation_source', NEW.revocation_source
           )
     WHERE f.tenant_id = NEW.tenant_id
       AND f.status = 'pending'
       AND (NEW.channel = 'all' OR f.channel = NEW.channel)
       AND (NEW.purpose = 'all' OR f.purpose = NEW.purpose)
       AND (
           (NEW.grant_id IS NOT NULL AND f.consent_grant_id = NEW.grant_id)
           OR (f.destination_endpoint IS NOT NULL AND f.destination_endpoint = NEW.normalized_endpoint)
           OR (NEW.contact_id IS NOT NULL AND f.contact_id = NEW.contact_id)
       );
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.suppress_followups_on_revocation() FROM PUBLIC, omni_app;
DROP TRIGGER IF EXISTS suppress_followups_on_revocation ON public.marketing_consent_revocations;
CREATE TRIGGER suppress_followups_on_revocation
    AFTER INSERT ON public.marketing_consent_revocations
    FOR EACH ROW EXECUTE FUNCTION public.suppress_followups_on_revocation();

-- ---------------------------------------------------------------------------
-- 8. Single atomic scheduler, sweep claim, delivery receipt & retention RPCs
-- ---------------------------------------------------------------------------
-- Trusted server/worker-only scheduler entry point (EXECUTE revoked from PUBLIC and omni_app).
CREATE OR REPLACE FUNCTION public.schedule_quote_followups(
    p_tenant_id UUID,
    p_contact_id UUID,
    p_channel VARCHAR,
    p_step1_at TIMESTAMPTZ,
    p_payload1 JSONB,
    p_step2_at TIMESTAMPTZ,
    p_payload2 JSONB,
    p_purpose VARCHAR DEFAULT 'quote_followup'
) RETURNS SETOF public.followup_sequences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_endpoint TEXT;
    v_grant_id UUID;
    v_source   TEXT;
BEGIN

    -- Cancel any existing pending quote reminders for this contact/purpose/channel first.
    UPDATE public.followup_sequences
       SET status = 'cancelled',
           payload = payload || jsonb_build_object(
               'cancellation_reason', 'rescheduled_on_new_estimate',
               'cancelled_at', now()
           ),
           updated_at = now()
     WHERE tenant_id = p_tenant_id
       AND contact_id = p_contact_id
       AND purpose = p_purpose
       AND channel = p_channel
       AND status = 'pending';

    -- Resolve current normalized phone for this contact in this tenant.
    SELECT public.normalize_consent_endpoint(p_channel, c.phone_number)
      INTO v_endpoint
      FROM public.contacts c
     WHERE c.id = p_contact_id
       AND c.tenant_id = p_tenant_id;

    IF v_endpoint IS NULL THEN
        RETURN;
    END IF;

    v_grant_id := public.find_active_quote_consent_grant(
        p_tenant_id,
        p_contact_id,
        p_purpose,
        p_channel,
        v_endpoint
    );

    -- Fail closed: zero pending rows scheduled when no active grant exists.
    IF v_grant_id IS NULL THEN
        RETURN;
    END IF;

    SELECT g.source INTO v_source
      FROM public.marketing_consent_grants g
     WHERE g.id = v_grant_id;

    RETURN QUERY
    INSERT INTO public.followup_sequences (
        tenant_id, contact_id, purpose, step, channel, destination_endpoint,
        consent_grant_id, scheduled_at, status, payload
    ) VALUES
      (
        p_tenant_id, p_contact_id, p_purpose, 1, p_channel, v_endpoint,
        v_grant_id, p_step1_at, 'pending',
        COALESCE(p_payload1, '{}'::jsonb) || jsonb_build_object(
            'consentGrantId', v_grant_id,
            'consentSource', v_source,
            'destinationEndpoint', v_endpoint
        )
      ),
      (
        p_tenant_id, p_contact_id, p_purpose, 2, p_channel, v_endpoint,
        v_grant_id, p_step2_at, 'pending',
        COALESCE(p_payload2, '{}'::jsonb) || jsonb_build_object(
            'consentGrantId', v_grant_id,
            'consentSource', v_source,
            'destinationEndpoint', v_endpoint
        )
      )
    RETURNING *;
END;
$$;

-- Role-safe authenticated app entry point (executable by omni_app).
-- Unconditionally verifies an active authenticated app.user_id and same-tenant
-- (or agency) authorization without relying on current_user inside SECURITY DEFINER.
CREATE OR REPLACE FUNCTION public.schedule_quote_followups_for_user(
    p_tenant_id UUID,
    p_contact_id UUID,
    p_channel VARCHAR,
    p_step1_at TIMESTAMPTZ,
    p_payload1 JSONB,
    p_step2_at TIMESTAMPTZ,
    p_payload2 JSONB,
    p_purpose VARCHAR DEFAULT 'quote_followup'
) RETURNS SETOF public.followup_sequences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_user_id UUID;
BEGIN
    v_user_id := public.app_user_id();
    IF v_user_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.users u WHERE u.id = v_user_id AND u.is_active
    ) THEN
        RAISE EXCEPTION 'Unauthorized: authenticated active user required to schedule followups';
    END IF;

    IF NOT (public.is_agency() OR public.is_tenant_owner(p_tenant_id)) THEN
        RAISE EXCEPTION 'Forbidden: caller cannot schedule followups for tenant %', p_tenant_id;
    END IF;

    RETURN QUERY
    SELECT * FROM public.schedule_quote_followups(
        p_tenant_id,
        p_contact_id,
        p_channel,
        p_step1_at,
        p_payload1,
        p_step2_at,
        p_payload2,
        p_purpose
    );
END;
$$;

-- Sweep claim function (owner/worker-only; EXECUTE revoked from PUBLIC and omni_app):
-- locks due rows with FOR UPDATE SKIP LOCKED, suppresses legacy/unconsented/revoked
-- rows, and claims only currently authorized rows as status = 'claimed' (NEVER 'sent').
CREATE OR REPLACE FUNCTION public.claim_due_followups(
    p_limit INTEGER DEFAULT 50,
    p_claim_token UUID DEFAULT gen_random_uuid()
) RETURNS TABLE (
    id                   UUID,
    tenant_id            UUID,
    contact_id           UUID,
    purpose              VARCHAR(64),
    step                 INTEGER,
    channel              VARCHAR(32),
    destination_endpoint TEXT,
    consent_grant_id     UUID,
    scheduled_at         TIMESTAMPTZ,
    status               VARCHAR(32),
    claimed_at           TIMESTAMPTZ,
    claim_token          UUID,
    suppression_reason   TEXT,
    payload              JSONB,
    created_at           TIMESTAMPTZ,
    updated_at           TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_row   public.followup_sequences%ROWTYPE;
    v_valid BOOLEAN;
    v_reason TEXT;
BEGIN

    FOR v_row IN
        SELECT f.*
          FROM public.followup_sequences f
         WHERE f.status = 'pending'
           AND f.scheduled_at <= now()
         ORDER BY f.scheduled_at ASC, f.id ASC
         LIMIT v_limit
         FOR UPDATE SKIP LOCKED
    LOOP
        v_valid := public.is_quote_consent_grant_active(
            v_row.consent_grant_id,
            v_row.tenant_id,
            v_row.contact_id,
            v_row.purpose,
            v_row.channel,
            v_row.destination_endpoint
        );

        IF NOT v_valid THEN
            v_reason := CASE
                WHEN v_row.consent_grant_id IS NULL THEN 'legacy_missing_consent'
                ELSE 'consent_revoked_or_invalid'
            END;

            UPDATE public.followup_sequences f
               SET status = 'suppressed',
                   suppression_reason = v_reason,
                   updated_at = now(),
                   payload = f.payload || jsonb_build_object(
                       'suppression_reason', v_reason,
                       'suppressed_at', now()
                   )
             WHERE f.id = v_row.id;
        ELSE
            UPDATE public.marketing_consent_grants g
               SET last_used_at = GREATEST(COALESCE(g.last_used_at, g.granted_at), now())
             WHERE g.id = v_row.consent_grant_id;

            RETURN QUERY
            UPDATE public.followup_sequences f
               SET status = 'claimed',
                   claimed_at = now(),
                   claim_token = p_claim_token,
                   updated_at = now()
             WHERE f.id = v_row.id
            RETURNING f.id, f.tenant_id, f.contact_id, f.purpose, f.step, f.channel,
                      f.destination_endpoint, f.consent_grant_id, f.scheduled_at, f.status,
                      f.claimed_at, f.claim_token, f.suppression_reason, f.payload,
                      f.created_at, f.updated_at;
        END IF;
    END LOOP;
END;
$$;

-- Delivery outcome transition (owner/worker-only; EXECUTE revoked from PUBLIC and omni_app):
-- separates attempted, confirmed sent (with receipt), failed, and late-revocation suppressed states.
CREATE OR REPLACE FUNCTION public.record_followup_delivery_result(
    p_followup_id UUID,
    p_claim_token UUID,
    p_outcome VARCHAR,
    p_provider_message_id TEXT DEFAULT NULL,
    p_error TEXT DEFAULT NULL
) RETURNS public.followup_sequences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_row public.followup_sequences%ROWTYPE;
BEGIN

    IF p_outcome NOT IN ('attempted', 'sent', 'failed', 'suppressed') THEN
        RAISE EXCEPTION 'invalid followup delivery outcome: %', p_outcome;
    END IF;

    SELECT *
      INTO v_row
      FROM public.followup_sequences
     WHERE id = p_followup_id
       AND claim_token = p_claim_token
       AND status IN ('claimed', 'attempted')
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'followup % is not actively claimed with token %', p_followup_id, p_claim_token;
    END IF;

    IF p_outcome = 'attempted' THEN
        UPDATE public.followup_sequences
           SET status = 'attempted',
               delivery_attempt_at = now(),
               updated_at = now()
         WHERE id = p_followup_id
        RETURNING * INTO v_row;
        RETURN v_row;
    END IF;

    IF p_outcome = 'sent' THEN
        IF p_provider_message_id IS NULL OR length(btrim(p_provider_message_id)) = 0 THEN
            RAISE EXCEPTION 'cannot mark followup % as sent without provider_message_id receipt', p_followup_id;
        END IF;

        -- Final consent check before marking sent.
        IF NOT public.is_quote_consent_grant_active(
            v_row.consent_grant_id,
            v_row.tenant_id,
            v_row.contact_id,
            v_row.purpose,
            v_row.channel,
            v_row.destination_endpoint
        ) THEN
            UPDATE public.followup_sequences
               SET status = 'suppressed',
                   suppression_reason = 'consent_revoked_before_receipt',
                   updated_at = now(),
                   payload = payload || jsonb_build_object(
                       'suppression_reason', 'consent_revoked_before_receipt',
                       'suppressed_at', now()
                   )
             WHERE id = p_followup_id
            RETURNING * INTO v_row;
            RETURN v_row;
        END IF;

        UPDATE public.marketing_consent_grants g
           SET last_used_at = GREATEST(COALESCE(g.last_used_at, g.granted_at), now())
         WHERE g.id = v_row.consent_grant_id;

        UPDATE public.followup_sequences
           SET status = 'sent',
               provider_message_id = btrim(p_provider_message_id),
               delivered_at = now(),
               updated_at = now(),
               payload = payload || jsonb_build_object(
                   'provider_message_id', btrim(p_provider_message_id),
                   'delivered_at', now()
               )
         WHERE id = p_followup_id
        RETURNING * INTO v_row;
        RETURN v_row;
    END IF;

    IF p_outcome = 'failed' THEN
        UPDATE public.followup_sequences
           SET status = 'failed',
               updated_at = now(),
               payload = payload || jsonb_build_object(
                   'delivery_error', left(COALESCE(p_error, 'transport_failed'), 500),
                   'failed_at', now()
               )
         WHERE id = p_followup_id
        RETURNING * INTO v_row;
        RETURN v_row;
    END IF;

    -- p_outcome = 'suppressed'
    UPDATE public.followup_sequences
       SET status = 'suppressed',
           suppression_reason = COALESCE(NULLIF(btrim(p_error), ''), 'suppressed_before_send'),
           updated_at = now(),
           payload = payload || jsonb_build_object(
               'suppression_reason', COALESCE(NULLIF(btrim(p_error), ''), 'suppressed_before_send'),
               'suppressed_at', now()
           )
     WHERE id = p_followup_id
    RETURNING * INTO v_row;
    RETURN v_row;
END;
$$;

-- Retention purge job (owner/worker-only; EXECUTE revoked from PUBLIC and omni_app):
-- Retains grants while actively used AND for 2 years after last use (or grant if unused),
-- and NEVER deletes suppression rows in marketing_consent_revocations.
CREATE OR REPLACE FUNCTION public.purge_expired_consent_grants(
    p_as_of TIMESTAMPTZ DEFAULT now()
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_deleted INTEGER := 0;
BEGIN
    PERFORM set_config('app.consent_retention_purge', 'on', true);

    WITH eligible AS (
        SELECT g.id
          FROM public.marketing_consent_grants g
         WHERE GREATEST(g.granted_at, COALESCE(g.last_used_at, g.granted_at)) + INTERVAL '2 years' <= p_as_of
           -- Never delete a grant that is still active (unrevoked) or referenced by active follow-ups.
           AND EXISTS (
               SELECT 1
                 FROM public.marketing_consent_revocations r
                WHERE r.tenant_id = g.tenant_id
                  AND (
                      r.grant_id = g.id
                      OR (
                          r.normalized_endpoint = g.normalized_endpoint
                          AND (r.channel = g.channel OR r.channel = 'all')
                          AND (r.purpose = g.purpose OR r.purpose = 'all')
                          AND r.revoked_at >= g.granted_at
                      )
                  )
           )
           AND NOT EXISTS (
               SELECT 1
                 FROM public.followup_sequences f
                WHERE f.consent_grant_id = g.id
           )
    )
    DELETE FROM public.marketing_consent_grants g
     USING eligible e
     WHERE g.id = e.id;

    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;

-- Strict function ACLs: omni_app may ONLY call schedule_quote_followups_for_user
-- (which unconditionally enforces authenticated same-tenant/agency identity).
-- Trusted owner/worker functions are completely uncallable by PUBLIC and omni_app.
REVOKE ALL ON FUNCTION public.schedule_quote_followups(UUID, UUID, VARCHAR, TIMESTAMPTZ, JSONB, TIMESTAMPTZ, JSONB, VARCHAR) FROM PUBLIC, omni_app;
REVOKE ALL ON FUNCTION public.schedule_quote_followups_for_user(UUID, UUID, VARCHAR, TIMESTAMPTZ, JSONB, TIMESTAMPTZ, JSONB, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schedule_quote_followups_for_user(UUID, UUID, VARCHAR, TIMESTAMPTZ, JSONB, TIMESTAMPTZ, JSONB, VARCHAR) TO omni_app;
REVOKE ALL ON FUNCTION public.claim_due_followups(INTEGER, UUID) FROM PUBLIC, omni_app;
REVOKE ALL ON FUNCTION public.record_followup_delivery_result(UUID, UUID, VARCHAR, TEXT, TEXT) FROM PUBLIC, omni_app;
REVOKE ALL ON FUNCTION public.purge_expired_consent_grants(TIMESTAMPTZ) FROM PUBLIC, omni_app;

-- ---------------------------------------------------------------------------
-- 9. Row Level Security & Least-Privilege Grants for omni_app
-- ---------------------------------------------------------------------------
ALTER TABLE public.marketing_consent_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_consent_revocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_consent_grants_tenant_read ON public.marketing_consent_grants;
CREATE POLICY marketing_consent_grants_tenant_read ON public.marketing_consent_grants
    FOR SELECT
    TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

DROP POLICY IF EXISTS marketing_consent_revocations_tenant_read ON public.marketing_consent_revocations;
CREATE POLICY marketing_consent_revocations_tenant_read ON public.marketing_consent_revocations
    FOR SELECT
    TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

REVOKE ALL ON public.marketing_consent_grants FROM PUBLIC, omni_app;
REVOKE ALL ON public.marketing_consent_revocations FROM PUBLIC, omni_app;
GRANT SELECT ON public.marketing_consent_grants TO omni_app;
GRANT SELECT ON public.marketing_consent_revocations TO omni_app;

-- Restrict direct omni_app mutations on followup_sequences:
-- omni_app may read and cancel pending rows (updating ONLY status, payload, updated_at),
-- while scheduling must go through schedule_quote_followups_for_user() and direct
-- inserts or delivery/receipt state fabrication are blocked by both grants and trigger.
REVOKE ALL ON public.followup_sequences FROM PUBLIC, omni_app;
GRANT SELECT ON public.followup_sequences TO omni_app;
GRANT UPDATE (status, payload, updated_at) ON public.followup_sequences TO omni_app;

COMMIT;
