-- Run after all migrations against the seeded disposable database.
\set ON_ERROR_STOP 1
BEGIN;
DO $$
DECLARE
    fixture public.contacts%ROWTYPE;
    item uuid;
BEGIN
    SELECT * INTO STRICT fixture FROM public.contacts ORDER BY id LIMIT 1;
    PERFORM endpoint_id, event_id FROM public.webhook_deliveries LIMIT 0;
    PERFORM webhook_id, success FROM public.scoped_webhook_deliveries LIMIT 0;

    INSERT INTO public.followup_sequences (tenant_id, contact_id, step, scheduled_at)
    VALUES (fixture.tenant_id, fixture.id, 1, now()) RETURNING id INTO item;
    INSERT INTO public.messages (tenant_id, contact_id, channel, direction, sender, content)
    VALUES (fixture.tenant_id, fixture.id, 'web_chat', 'inbound', 'customer', 'Tak');
    IF NOT EXISTS (SELECT 1 FROM public.followup_sequences WHERE id = item AND status = 'cancelled') THEN
        RAISE EXCEPTION 'An accepted customer reply must cancel the pending follow-up in the same transaction';
    END IF;
END $$;
ROLLBACK;
