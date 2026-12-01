-- 0029 — Quoting Formal Offer Lifecycle, Overrun Alerts, Neutral Completion-Gated Reviews,
-- Granular Voice Consent & Privacy Category Retention.
-- Strictly additive DDL with full RLS isolation and tenant immutability.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Contractor Reviewed Estimates & Formal Offers (VAL-QUOTE-003 .. 007)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_quotes (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    contact_id                      UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
    source_estimate_id              UUID REFERENCES public.project_estimates(id) ON DELETE SET NULL,
    version_number                  INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
    quote_kind                      VARCHAR(32) NOT NULL CHECK (quote_kind IN ('reviewed_estimate', 'formal_offer')),
    status                          VARCHAR(32) NOT NULL DEFAULT 'draft' CHECK (
                                        status IN ('draft', 'published', 'accepted', 'withdrawn', 'superseded', 'expired')
                                    ),
    trade_category                  VARCHAR(32) NOT NULL DEFAULT 'construction' CHECK (
                                        trade_category IN ('construction', 'technical_installation')
                                    ),
    title                           TEXT NOT NULL,
    scope_summary                   TEXT NOT NULL,
    contractor_name                 TEXT NOT NULL,
    cvr_number                      TEXT NOT NULL DEFAULT '',
    contractor_contact              TEXT NOT NULL DEFAULT '',
    payment_terms                   TEXT NOT NULL DEFAULT 'Netto 14 dage efter aflevering',
    personalized_pricing_disclosed  BOOLEAN NOT NULL DEFAULT false,
    base_ex_vat_dkk                 NUMERIC(14,2) NOT NULL CHECK (base_ex_vat_dkk >= 0),
    vat_rate                        NUMERIC(5,4) NOT NULL DEFAULT 0.2500 CHECK (vat_rate >= 0 AND vat_rate <= 0.5),
    total_inc_vat_dkk               NUMERIC(14,2) NOT NULL CHECK (total_inc_vat_dkk >= 0),
    line_items_json                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    reviewed_by_user_id             UUID REFERENCES public.users(id) ON DELETE SET NULL,
    reviewed_at                     TIMESTAMPTZ,
    published_at                    TIMESTAMPTZ,
    expires_at                      TIMESTAMPTZ,
    accepted_at                     TIMESTAMPTZ,
    accepted_cta_label              TEXT,
    early_start_requested           BOOLEAN NOT NULL DEFAULT false,
    early_start_acknowledged        BOOLEAN NOT NULL DEFAULT false,
    withdrawal_status               VARCHAR(32) NOT NULL DEFAULT 'none' CHECK (
                                        withdrawal_status IN ('none', 'active', 'withdrawn', 'lost_on_completion')
                                    ),
    withdrawn_at                    TIMESTAMPTZ,
    completed_at                    TIMESTAMPTZ,
    accepted_snapshot_json          JSONB,
    accepted_artifact_sha256        TEXT,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, contact_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_contractor_quotes_contact
    ON public.contractor_quotes (tenant_id, contact_id, version_number DESC);

-- Guard immutable accepted snapshots, enforce draft -> published -> accepted lifecycle,
-- and ensure timely withdrawal can NEVER be overwritten by completion.
CREATE OR REPLACE FUNCTION public.guard_contractor_quotes_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    IF OLD.withdrawal_status = 'withdrawn' AND NEW.withdrawal_status <> 'withdrawn' THEN
        RAISE EXCEPTION 'Timely consumer withdrawal cannot be overridden by subsequent completion or edits';
    END IF;

    IF OLD.status = 'draft' AND NEW.status IN ('accepted', 'withdrawn') THEN
        RAISE EXCEPTION 'Draft quotes cannot transition directly to % without contractor review and publish', NEW.status;
    END IF;

    IF NEW.status = 'accepted' AND OLD.status <> 'accepted' THEN
        IF OLD.status <> 'published' OR NEW.reviewed_at IS NULL OR NEW.accepted_snapshot_json IS NULL OR NEW.accepted_artifact_sha256 IS NULL THEN
            RAISE EXCEPTION 'Only published, contractor-reviewed formal offers with frozen snapshot and SHA256 can be accepted';
        END IF;
    END IF;

    IF OLD.status = 'accepted' THEN
        IF NEW.total_inc_vat_dkk IS DISTINCT FROM OLD.total_inc_vat_dkk
           OR NEW.base_ex_vat_dkk IS DISTINCT FROM OLD.base_ex_vat_dkk
           OR NEW.scope_summary IS DISTINCT FROM OLD.scope_summary
           OR NEW.line_items_json IS DISTINCT FROM OLD.line_items_json
           OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
           OR NEW.accepted_snapshot_json IS DISTINCT FROM OLD.accepted_snapshot_json
           OR NEW.accepted_artifact_sha256 IS DISTINCT FROM OLD.accepted_artifact_sha256 THEN
            RAISE EXCEPTION 'Accepted formal offer snapshot and agreed amounts are immutable';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contractor_quotes_lifecycle_guard ON public.contractor_quotes;
CREATE TRIGGER contractor_quotes_lifecycle_guard
    BEFORE UPDATE ON public.contractor_quotes
    FOR EACH ROW EXECUTE FUNCTION public.guard_contractor_quotes_lifecycle();

DROP TRIGGER IF EXISTS contractor_quotes_tenant_immutable ON public.contractor_quotes;
CREATE TRIGGER contractor_quotes_tenant_immutable
    BEFORE UPDATE ON public.contractor_quotes
    FOR EACH ROW EXECUTE FUNCTION prevent_tenant_reassignment();

-- ---------------------------------------------------------------------------
-- 2. +15% Overrun Warning Alerts Tied to Reviewed Estimates (VAL-QUOTE-003)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_overrun_alerts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    contact_id              UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
    reviewed_quote_id       UUID NOT NULL REFERENCES public.contractor_quotes(id) ON DELETE CASCADE,
    reviewed_version        INTEGER NOT NULL,
    baseline_inc_vat_dkk    NUMERIC(14,2) NOT NULL CHECK (baseline_inc_vat_dkk > 0),
    revised_inc_vat_dkk     NUMERIC(14,2) NOT NULL CHECK (revised_inc_vat_dkk >= 0),
    overrun_pct             NUMERIC(8,4) NOT NULL,
    idempotency_key         TEXT NOT NULL,
    status                  VARCHAR(32) NOT NULL DEFAULT 'open' CHECK (
                                status IN ('open', 'acknowledged', 'customer_notified')
                            ),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, reviewed_quote_id, reviewed_version, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_quote_overrun_alerts_tenant
    ON public.quote_overrun_alerts (tenant_id, contact_id, created_at DESC);

DROP TRIGGER IF EXISTS quote_overrun_alerts_tenant_immutable ON public.quote_overrun_alerts;
CREATE TRIGGER quote_overrun_alerts_tenant_immutable
    BEFORE UPDATE ON public.quote_overrun_alerts
    FOR EACH ROW EXECUTE FUNCTION prevent_tenant_reassignment();

-- ---------------------------------------------------------------------------
-- 3. Completed Service Jobs & Neutral Review Governance (VAL-REVIEW-001 .. 004)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_jobs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    contact_id      UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
    quote_id        UUID REFERENCES public.contractor_quotes(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    status          VARCHAR(32) NOT NULL DEFAULT 'scheduled' CHECK (
                        status IN ('scheduled', 'in_progress', 'completed', 'cancelled')
                    ),
    completed_at    TIMESTAMPTZ,
    completed_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_jobs_contact
    ON public.service_jobs (tenant_id, contact_id, status, completed_at DESC);

DROP TRIGGER IF EXISTS service_jobs_tenant_immutable ON public.service_jobs;
CREATE TRIGGER service_jobs_tenant_immutable
    BEFORE UPDATE ON public.service_jobs
    FOR EACH ROW EXECUTE FUNCTION prevent_tenant_reassignment();

-- Allow purpose='review_invite' and email/web channels in existing suppression ledger.
DO $$
DECLARE
    v_con TEXT;
BEGIN
    FOR v_con IN
        SELECT c.conname
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
         WHERE t.relname = 'marketing_consent_revocations'
           AND c.contype = 'c'
           AND (pg_get_constraintdef(c.oid) LIKE '%purpose%' OR pg_get_constraintdef(c.oid) LIKE '%channel%' OR pg_get_constraintdef(c.oid) LIKE '%normalized_endpoint%')
    LOOP
        EXECUTE format('ALTER TABLE public.marketing_consent_revocations DROP CONSTRAINT %I', v_con);
    END LOOP;
END $$;

ALTER TABLE public.marketing_consent_revocations
    ADD CONSTRAINT marketing_consent_revocations_purpose_check
        CHECK (purpose IN ('quote_followup', 'review_invite', 'all')),
    ADD CONSTRAINT marketing_consent_revocations_channel_check
        CHECK (channel IN ('sms', 'whatsapp', 'email', 'web', 'all')),
    ADD CONSTRAINT marketing_consent_revocations_endpoint_check
        CHECK (length(btrim(normalized_endpoint)) >= 3);

-- Upgrade google_reviews to neutral non-gated completion-bound reviews.
ALTER TABLE public.google_reviews
    ADD COLUMN IF NOT EXISTS job_id UUID REFERENCES public.service_jobs(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verification_method VARCHAR(48) NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS is_verified_experience BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS google_link_offered BOOLEAN NOT NULL DEFAULT true;

DO $$
DECLARE
    v_con TEXT;
BEGIN
    SELECT c.conname INTO v_con
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
     WHERE t.relname = 'google_reviews'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) LIKE '%redirected_to_google%';
    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.google_reviews DROP CONSTRAINT %I', v_con);
    END IF;
END $$;

ALTER TABLE public.google_reviews
    ADD CONSTRAINT google_reviews_status_check
    CHECK (status IN ('submitted_neutral', 'internal_feedback', 'redirected_to_google'));

-- Prevent review token replay from creating duplicate verified reviews for the same completed job.
CREATE UNIQUE INDEX IF NOT EXISTS idx_google_reviews_unique_job
    ON public.google_reviews (tenant_id, job_id)
    WHERE job_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Voice Consent & Media Privacy Retention Metadata (VAL-PRIVACY-004 .. 005)
-- ---------------------------------------------------------------------------
ALTER TABLE public.call_logs
    ADD COLUMN IF NOT EXISTS ai_disclosed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS recording_consent_dtmf VARCHAR(16),
    ADD COLUMN IF NOT EXISTS recording_consent_scope VARCHAR(32) NOT NULL DEFAULT 'none' CHECK (
        recording_consent_scope IN ('none', 'quote_only', 'quote_and_qa')
    ),
    ADD COLUMN IF NOT EXISTS emotion_analysis_enabled BOOLEAN NOT NULL DEFAULT false CHECK (
        emotion_analysis_enabled = false
    );

ALTER TABLE public.call_logs DROP CONSTRAINT IF EXISTS call_logs_recording_status_check;
ALTER TABLE public.call_logs
    ADD CONSTRAINT call_logs_recording_status_check
    CHECK (recording_status IS NULL OR recording_status::text IN ('ok', 'failed', 'skipped', 'purged'));

ALTER TABLE public.contact_media
    ADD COLUMN IF NOT EXISTS exifs_stripped BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS audio_stripped BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS eu_region_pinned TEXT,
    ADD COLUMN IF NOT EXISTS zdr_verified BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS retention_expires_at TIMESTAMPTZ DEFAULT (now() + INTERVAL '90 days'),
    ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.purge_expired_privacy_records(
    p_as_of TIMESTAMPTZ DEFAULT now(),
    p_skip_media_ids UUID[] DEFAULT '{}'::uuid[]
) RETURNS TABLE (
    media_purged INTEGER,
    calls_anonymized INTEGER,
    consent_grants_purged INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_media INTEGER := 0;
    v_calls INTEGER := 0;
    v_grants INTEGER := 0;
BEGIN
    -- 1. Purge expired unheld contact_media payloads (skipping any IDs whose disk unlink failed).
    UPDATE public.contact_media
       SET purged_at = p_as_of,
           file_path = '[PURGED]',
           description = '[PURGED]'
     WHERE purged_at IS NULL
       AND legal_hold = false
       AND retention_expires_at IS NOT NULL
       AND retention_expires_at <= p_as_of
       AND NOT (id = ANY(COALESCE(p_skip_media_ids, '{}'::uuid[])));
    GET DIAGNOSTICS v_media = ROW_COUNT;

    -- 2. Anonymize call_logs transcripts & recordings older than 90 days unless held,
    --    clearing recording_path and recording_bytes so no filesystem path leaks remain.
    UPDATE public.call_logs c
       SET transcript_full = '[]'::jsonb,
           recording_url = NULL,
           recording_path = NULL,
           recording_bytes = NULL,
           recording_status = 'purged'
     WHERE c.created_at + INTERVAL '90 days' <= p_as_of
       AND (c.transcript_full <> '[]'::jsonb OR c.recording_url IS NOT NULL OR c.recording_path IS NOT NULL)
       AND NOT EXISTS (
           SELECT 1 FROM public.contact_media m
            WHERE m.contact_id = c.contact_id AND m.legal_hold = true
       );
    GET DIAGNOSTICS v_calls = ROW_COUNT;

    -- 3. Purge expired revoked consent grants >= 2 years past last use while keeping revocations intact.
    SELECT public.purge_expired_consent_grants(p_as_of) INTO v_grants;

    RETURN QUERY SELECT v_media, v_calls, v_grants;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_privacy_records(TIMESTAMPTZ, UUID[]) FROM PUBLIC, omni_app;

-- ---------------------------------------------------------------------------
-- 5. RLS & Grants for New Tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.contractor_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_overrun_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contractor_quotes_tenant_isolation ON public.contractor_quotes;
CREATE POLICY contractor_quotes_tenant_isolation ON public.contractor_quotes
    FOR SELECT TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

DROP POLICY IF EXISTS quote_overrun_alerts_tenant_isolation ON public.quote_overrun_alerts;
CREATE POLICY quote_overrun_alerts_tenant_isolation ON public.quote_overrun_alerts
    FOR SELECT TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

DROP POLICY IF EXISTS service_jobs_tenant_isolation ON public.service_jobs;
CREATE POLICY service_jobs_tenant_isolation ON public.service_jobs
    FOR ALL TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    )
    WITH CHECK (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

-- contractor_quotes and quote_overrun_alerts are mutated exclusively via server-owned
-- trusted-records functions; omni_app gets least-privilege read access under RLS.
REVOKE ALL ON public.contractor_quotes, public.quote_overrun_alerts FROM PUBLIC, omni_app;
GRANT SELECT ON public.contractor_quotes TO omni_app;
GRANT SELECT ON public.quote_overrun_alerts TO omni_app;
GRANT SELECT, INSERT, UPDATE ON public.service_jobs TO omni_app;
GRANT SELECT, UPDATE (job_id, verification_method, is_verified_experience, google_link_offered) ON public.google_reviews TO omni_app;

COMMIT;
