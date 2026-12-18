-- 0051 — Let an owner switch their own AI receptionist on/off.
--
-- The Today card writes one tenant row under RLS as the workspace owner. Two
-- BEFORE UPDATE guards used to reject that write for everyone but the agency:
--
--   * guard_agency_tenant_controls() (0012) protects status, reception_mode,
--     telephony_mode and flynumber_did.
--   * guard_tenant_agency_columns() (0015, extended in 0026) protects tenant
--     identity, feature, transfer and recording controls.
--
-- This migration keeps every one of those columns locked and narrows exactly:
--
--   * reception_mode: the owner of the row may set one of the three known
--     modes on their own tenant;
--   * transfer_target_phone: the owner of the row may change it only while the
--     row is (or becomes) handoff-capable (human_forward / hybrid).
--
-- Agency writes are unchanged, and the tenant CHECK constraint still rejects
-- an unknown mode even if a caller bypasses the application enum.

BEGIN;

CREATE OR REPLACE FUNCTION guard_agency_tenant_controls() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    owner_reception_write boolean := is_tenant_owner(OLD.id)
        AND NEW.reception_mode IS NOT NULL
        AND NEW.reception_mode IN ('voice_ai', 'human_forward', 'hybrid');
BEGIN
    IF session_user::regrole::oid <> (SELECT relowner FROM pg_class WHERE oid = TG_RELID)
       AND NOT is_agency() THEN
        IF NEW.status IS DISTINCT FROM OLD.status OR
           NEW.telephony_mode IS DISTINCT FROM OLD.telephony_mode OR
           NEW.flynumber_did IS DISTINCT FROM OLD.flynumber_did THEN
            RAISE EXCEPTION 'Only the agency may change workspace controls' USING ERRCODE = '42501';
        END IF;
        IF NEW.reception_mode IS DISTINCT FROM OLD.reception_mode
           AND NOT owner_reception_write THEN
            RAISE EXCEPTION 'Only the agency or the workspace owner may change the reception mode'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_tenant_agency_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    owner_handoff_write boolean := is_tenant_owner(OLD.id)
        AND NEW.reception_mode IS NOT NULL
        AND NEW.reception_mode IN ('human_forward', 'hybrid');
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
           OR NEW.transfer_conditions IS DISTINCT FROM OLD.transfer_conditions
           OR NEW.record_calls IS DISTINCT FROM OLD.record_calls
           OR (NEW.transfer_target_phone IS DISTINCT FROM OLD.transfer_target_phone
               AND NOT owner_handoff_write) THEN
            RAISE EXCEPTION 'Only agency staff may modify tenant identity, routing, status, feature, or transfer controls'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

GRANT UPDATE (reception_mode, transfer_target_phone) ON public.tenants TO omni_app;

COMMIT;
