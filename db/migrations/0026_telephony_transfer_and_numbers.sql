-- 0026 — Real Telephony Number Inventory, Owner Call Transfer Policy & Sound Profile Persistence
-- Strictly additive DDL. Runs as schema owner; `omni_app` accesses all tables through RLS.

BEGIN;

-- 1. Tenant call-transfer & recording configuration (agency-managed telephony controls)
ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS transfer_enabled BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS transfer_target_phone VARCHAR(50),
    ADD COLUMN IF NOT EXISTS transfer_conditions JSONB NOT NULL DEFAULT '{
        "on_human_request": true,
        "on_emergency": true,
        "on_after_hours": false,
        "min_value_dkk": 100000
    }'::jsonb,
    ADD COLUMN IF NOT EXISTS record_calls BOOLEAN NOT NULL DEFAULT true;

-- 2. Persistent acoustic / sound profile on tenant_agent_config (agency-managed)
ALTER TABLE public.tenant_agent_config
    ADD COLUMN IF NOT EXISTS sound_profile JSONB NOT NULL DEFAULT '{
        "voiceModel": "azure-christel",
        "telephonyEq": "warm-mid",
        "speechRate": 1.0,
        "vadThreshold": 65,
        "bargeInSensitivity": 85,
        "gainDb": -2.0,
        "comfortNoise": true,
        "fillersDa": true
    }'::jsonb;

-- 3. Persistent DID / Phone Number Inventory (replaces in-memory mock array)
CREATE TABLE IF NOT EXISTS public.telephony_numbers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    e164                  VARCHAR(32) NOT NULL UNIQUE,
    country               VARCHAR(8) NOT NULL DEFAULT 'DK',
    label                 VARCHAR(120) NOT NULL,
    provider              VARCHAR(40) NOT NULL DEFAULT 'FlyNumber',
    carrier               VARCHAR(80) NOT NULL DEFAULT 'TDC Business',
    tenant_id             UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
    mode                  VARCHAR(16) NOT NULL DEFAULT 'sip'
                          CHECK (mode IN ('webrtc', 'sip')),
    ring_behavior         VARCHAR(20) NOT NULL DEFAULT 'one-ring'
                          CHECK (ring_behavior IN ('immediate', 'one-ring', 'two-rings')),
    codec                 VARCHAR(16) NOT NULL DEFAULT 'PCMA'
                          CHECK (codec IN ('PCMA', 'PCMU', 'OPUS', 'AMR-WB')),
    sample_rate           INTEGER NOT NULL DEFAULT 16000,
    status                VARCHAR(16) NOT NULL DEFAULT 'pool'
                          CHECK (status IN ('active', 'paused', 'pool')),
    sip_trunk_host        VARCHAR(255) NOT NULL DEFAULT 'sip.livekit.cloud',
    sip_trunk_id          VARCHAR(120),
    sip_dispatch_rule_id  VARCHAR(120),
    monthly_cost_dkk      INTEGER NOT NULL DEFAULT 25,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telephony_numbers_tenant
    ON public.telephony_numbers (tenant_id);
CREATE INDEX IF NOT EXISTS idx_telephony_numbers_status
    ON public.telephony_numbers (status, created_at DESC);

-- 4. Call Transfer Audit Log (tracks every AI-initiated or human-initiated live transfer)
CREATE TABLE IF NOT EXISTS public.call_transfers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    call_log_id           UUID REFERENCES public.call_logs(id) ON DELETE SET NULL,
    contact_id            UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    room_name             VARCHAR(255) NOT NULL,
    participant_identity  VARCHAR(255),
    target_phone          VARCHAR(50) NOT NULL,
    initiated_by          VARCHAR(32) NOT NULL
                          CHECK (initiated_by IN ('ai_agent', 'agency_operator', 'client_owner', 'human_forward')),
    reason                VARCHAR(80) NOT NULL DEFAULT 'human_requested',
    status                VARCHAR(32) NOT NULL
                          CHECK (status IN ('initiated', 'confirmed', 'failed', 'fallback_callback')),
    detail                TEXT NOT NULL DEFAULT '',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_transfers_tenant_created
    ON public.call_transfers (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_transfers_room
    ON public.call_transfers (room_name, created_at DESC);

-- 5. Enable Row Level Security
ALTER TABLE public.telephony_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_transfers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS telephony_numbers_agency ON public.telephony_numbers;
CREATE POLICY telephony_numbers_agency ON public.telephony_numbers
    FOR ALL TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND public.is_agency()
    )
    WITH CHECK (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND public.is_agency()
    );

DROP POLICY IF EXISTS call_transfers_read ON public.call_transfers;
CREATE POLICY call_transfers_read ON public.call_transfers
    FOR SELECT TO omni_app
    USING (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

DROP POLICY IF EXISTS call_transfers_write ON public.call_transfers;
CREATE POLICY call_transfers_write ON public.call_transfers
    FOR INSERT TO omni_app
    WITH CHECK (
        EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
        AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
    );

-- 6. Immutability & updated_at triggers
DROP TRIGGER IF EXISTS call_transfers_tenant_immutable ON public.call_transfers;
CREATE TRIGGER call_transfers_tenant_immutable
    BEFORE UPDATE ON public.call_transfers
    FOR EACH ROW EXECUTE FUNCTION prevent_tenant_reassignment();

DROP TRIGGER IF EXISTS trg_touch_telephony_numbers ON public.telephony_numbers;
CREATE TRIGGER trg_touch_telephony_numbers
    BEFORE UPDATE ON public.telephony_numbers
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. Extend agency-only column guard on tenants to protect transfer & recording controls
CREATE OR REPLACE FUNCTION guard_tenant_agency_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF current_user = 'omni_app' AND NOT is_agency() THEN
        IF NEW.name IS DISTINCT FROM OLD.name
           OR NEW.slug IS DISTINCT FROM OLD.slug
           OR NEW.flynumber_did IS DISTINCT FROM OLD.flynumber_did
           OR NEW.meta_phone_number_id IS DISTINCT FROM OLD.meta_phone_number_id
           OR NEW.default_language IS DISTINCT FROM OLD.default_language
           OR NEW.telephony_mode IS DISTINCT FROM OLD.telephony_mode
           OR NEW.status IS DISTINCT FROM OLD.status
           OR NEW.enabled_features IS DISTINCT FROM OLD.enabled_features
           OR NEW.master_opt_out IS DISTINCT FROM OLD.master_opt_out
           OR NEW.allowed_sender_emails IS DISTINCT FROM OLD.allowed_sender_emails
           OR NEW.transfer_enabled IS DISTINCT FROM OLD.transfer_enabled
           OR NEW.transfer_target_phone IS DISTINCT FROM OLD.transfer_target_phone
           OR NEW.transfer_conditions IS DISTINCT FROM OLD.transfer_conditions
           OR NEW.record_calls IS DISTINCT FROM OLD.record_calls THEN
            RAISE EXCEPTION 'Only agency staff may modify tenant identity, routing, status, feature, or transfer controls'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 8. Grants to omni_app
GRANT SELECT, INSERT, UPDATE, DELETE ON public.telephony_numbers TO omni_app;
GRANT SELECT, INSERT ON public.call_transfers TO omni_app;
GRANT SELECT, UPDATE (transfer_enabled, transfer_target_phone, transfer_conditions, record_calls) ON public.tenants TO omni_app;
GRANT SELECT, UPDATE (sound_profile) ON public.tenant_agent_config TO omni_app;

-- 9. Backfill any existing tenant DIDs into telephony_numbers idempotently
INSERT INTO public.telephony_numbers (e164, label, tenant_id, mode, status)
SELECT t.flynumber_did, t.name || ' · Primary DID', t.id,
       CASE WHEN t.telephony_mode = 'paid_sip_trunk' THEN 'sip' ELSE 'webrtc' END,
       CASE WHEN t.status = 'active' THEN 'active' ELSE 'paused' END
FROM public.tenants t
WHERE t.flynumber_did IS NOT NULL AND length(btrim(t.flynumber_did)) > 0
ON CONFLICT (e164) DO NOTHING;

COMMIT;
