BEGIN;

-- Older installations of 0016 used the outbox name for the scoped delivery
-- history. Preserve that table, its policies, and all recorded deliveries.
DO $$
BEGIN
    IF to_regclass('public.scoped_webhook_deliveries') IS NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'webhook_deliveries' AND column_name = 'webhook_id'
    ) THEN
        ALTER TABLE public.webhook_deliveries RENAME TO scoped_webhook_deliveries;
    END IF;
END $$;

-- Public message inserts run as the contact-scoped role. Limit this trigger's
-- privileged operation to pending work for the exact customer who replied.
CREATE OR REPLACE FUNCTION public.cancel_followups_on_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    UPDATE public.followup_sequences
       SET status = 'cancelled', updated_at = now(),
           payload = payload || jsonb_build_object('cancellation_reason', 'customer_replied', 'cancelled_at', now())
     WHERE tenant_id = NEW.tenant_id AND contact_id = NEW.contact_id AND status = 'pending';
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_followups_on_reply() FROM PUBLIC;
DROP TRIGGER IF EXISTS cancel_followups_on_reply ON public.messages;
CREATE TRIGGER cancel_followups_on_reply AFTER INSERT ON public.messages
    FOR EACH ROW WHEN (NEW.direction = 'inbound' AND NEW.sender = 'customer')
    EXECUTE FUNCTION public.cancel_followups_on_reply();

-- The scoped portal write is followed by a server-generated co-pilot answer.
-- Direct application-role inserts still cannot claim this identity.
CREATE OR REPLACE FUNCTION public.guard_chat_sender_role() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.sender_role = 'ai_copilot'
       AND current_user = pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid = TG_RELID)) THEN
        RETURN NEW;
    END IF;
    IF NEW.sender_role IN ('agency_operator', 'ai_copilot') AND NOT public.is_agency() THEN
        RAISE EXCEPTION 'only agency sessions may post as %', NEW.sender_role;
    END IF;
    RETURN NEW;
END;
$$;

COMMIT;
