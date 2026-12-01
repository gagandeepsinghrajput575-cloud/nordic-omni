-- Run after all migrations against the seeded disposable database.
\set ON_ERROR_STOP 1
BEGIN;
DO $$
DECLARE
    fixture  public.contacts%ROWTYPE;
    grant_id uuid;
    endpoint text;
    item     uuid;
BEGIN
    SELECT * INTO STRICT fixture
      FROM public.contacts
     WHERE public.normalize_consent_endpoint('sms', phone_number) IS NOT NULL
     ORDER BY id LIMIT 1;
    endpoint := public.normalize_consent_endpoint('sms', fixture.phone_number);
    PERFORM endpoint_id, event_id FROM public.webhook_deliveries LIMIT 0;
    PERFORM webhook_id, success FROM public.scoped_webhook_deliveries LIMIT 0;

    INSERT INTO public.marketing_consent_grants (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        contractor_name, copy_version, rendered_wording, withdrawal_notice,
        auth_mechanism, source
    ) VALUES (
        fixture.tenant_id, fixture.id, 'quote_followup', 'sms', endpoint,
        'Probe Contractor', 'dk-quote-followup-v1',
        'Ja, Probe Contractor må sende mig tilbudsopfølgning via SMS.',
        'Svar STOP for gratis framelding.',
        'authenticated_session', 'contact_workflow_probe'
    ) RETURNING id INTO grant_id;

    INSERT INTO public.followup_sequences (
        tenant_id, contact_id, step, channel, destination_endpoint, consent_grant_id, scheduled_at
    ) VALUES (
        fixture.tenant_id, fixture.id, 1, 'sms', endpoint, grant_id, now()
    ) RETURNING id INTO item;
    INSERT INTO public.messages (tenant_id, contact_id, channel, direction, sender, content)
    VALUES (fixture.tenant_id, fixture.id, 'web_chat', 'inbound', 'customer', 'Tak');
    IF NOT EXISTS (SELECT 1 FROM public.followup_sequences WHERE id = item AND status = 'cancelled') THEN
        RAISE EXCEPTION 'An accepted customer reply must cancel the pending follow-up in the same transaction';
    END IF;
END $$;
ROLLBACK;
