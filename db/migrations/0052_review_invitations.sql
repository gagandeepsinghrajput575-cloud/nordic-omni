-- ---------------------------------------------------------------------------
-- Review invitations: an owner-approved queue for asking a customer to review
-- a completed job.
--
-- Rows are created lazily from completed service_jobs (one per job, enforced by
-- the unique constraint) and are only sent after an explicit owner decision.
-- Nothing here sends autonomously: the status machine is
--   queued -> sending -> sent | failed
--   queued -> snoozed -> (queued again when due) | cancelled
-- Opt-out suppression is re-checked at send time against
-- marketing_consent_revocations (purpose review_invite/all).
-- ---------------------------------------------------------------------------

BEGIN;

CREATE TABLE IF NOT EXISTS public.review_invitations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    contact_id          UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
    job_id              UUID NOT NULL REFERENCES public.service_jobs(id) ON DELETE CASCADE,
    status              VARCHAR(24) NOT NULL DEFAULT 'queued' CHECK (
                            status IN ('queued', 'snoozed', 'sending', 'sent', 'cancelled', 'failed')
                        ),
    due_at              TIMESTAMPTZ NOT NULL,
    snoozed_until       TIMESTAMPTZ,
    decided_by          UUID REFERENCES public.users(id) ON DELETE SET NULL,
    decided_at          TIMESTAMPTZ,
    channel             VARCHAR(16) CHECK (channel IN ('sms', 'whatsapp', 'email', 'copy')),
    recipient           TEXT,
    provider_message_id TEXT,
    sent_at             TIMESTAMPTZ,
    failure_reason      TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (job_id)
);

CREATE INDEX IF NOT EXISTS idx_review_invitations_due
    ON public.review_invitations (tenant_id, status, due_at);

DROP TRIGGER IF EXISTS review_invitations_tenant_immutable ON public.review_invitations;
CREATE TRIGGER review_invitations_tenant_immutable
    BEFORE UPDATE ON public.review_invitations
    FOR EACH ROW EXECUTE FUNCTION prevent_tenant_reassignment();

ALTER TABLE public.review_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS review_invitations_tenant_isolation ON public.review_invitations;
CREATE POLICY review_invitations_tenant_isolation ON public.review_invitations
    FOR ALL TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    )
    WITH CHECK (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

-- Server-owned writes go through trusted-records; the app gets the minimum.
REVOKE ALL ON public.review_invitations FROM PUBLIC, omni_app;
GRANT SELECT, INSERT, UPDATE ON public.review_invitations TO omni_app;

COMMIT;
