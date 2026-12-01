-- Disposable PostgreSQL probe for VAL-CONSENT-001 through VAL-CONSENT-005.
-- Run after applying migrations 0001..0028 against a seeded disposable database:
--   psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/tests/quote_consent_probe.sql
\set ON_ERROR_STOP 1
BEGIN;

DO $$
DECLARE
    v_tenant_a      UUID;
    v_tenant_b      UUID;
    v_contact_a     UUID;
    v_contact_b     UUID;
    v_grant_sms     UUID;
    v_grant_wa      UUID;
    v_grant_new     UUID;
    v_grant_old     UUID;
    v_count         INTEGER;
    v_claimed_count INTEGER;
    v_legacy_id     UUID;
    v_claim_token   UUID := gen_random_uuid();
    v_claimed_id    UUID;
    v_result        public.followup_sequences%ROWTYPE;
    v_purged        INTEGER;
    v_failed        BOOLEAN;
BEGIN
    -- Create two isolated synthetic tenants and contacts inside this rolled-back tx.
    INSERT INTO public.tenants (name, slug, owner_name, owner_phone, owner_email, status)
    VALUES ('Nordic Byg Test A ApS', 'nordic-byg-consent-a-' || substr(gen_random_uuid()::text, 1, 8),
            'Mester A', '+4520112233', 'a@synthetic.invalid', 'active')
    RETURNING id INTO v_tenant_a;

    INSERT INTO public.tenants (name, slug, owner_name, owner_phone, owner_email, status)
    VALUES ('Nordic Byg Test B ApS', 'nordic-byg-consent-b-' || substr(gen_random_uuid()::text, 1, 8),
            'Mester B', '+4520445566', 'b@synthetic.invalid', 'active')
    RETURNING id INTO v_tenant_b;

    INSERT INTO public.contacts (tenant_id, full_name, phone_number, preferred_language, pipeline_stage)
    VALUES (v_tenant_a, 'Syntetisk Kunde A', '0045 31 22 33 44', 'da', 'new_lead')
    RETURNING id INTO v_contact_a;

    INSERT INTO public.contacts (tenant_id, full_name, phone_number, preferred_language, pipeline_stage)
    VALUES (v_tenant_b, 'Syntetisk Kunde B', '+4531998877', 'da', 'new_lead')
    RETURNING id INTO v_contact_b;

    -- 1. VAL-CONSENT-003 / 004: Without opt-in, scheduler fails closed (0 rows).
    SELECT count(*) INTO v_count
      FROM public.schedule_quote_followups(
        v_tenant_a, v_contact_a, 'sms',
        now() + INTERVAL '3 hours 30 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
      );
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'Expected 0 followups without consent, got %', v_count;
    END IF;

    -- 2. VAL-CONSENT-001: WhatsApp grant must NOT authorize SMS follow-ups.
    INSERT INTO public.marketing_consent_grants (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        contractor_name, copy_version, rendered_wording, withdrawal_notice,
        auth_mechanism, source
    ) VALUES (
        v_tenant_a, v_contact_a, 'quote_followup', 'whatsapp', '+4531223344',
        'Nordic Byg Test A ApS', 'dk-quote-followup-v1',
        'Ja, Nordic Byg Test A ApS må sende mig tilbudsopfølgning via WhatsApp.',
        'Svar STOP for gratis framelding.',
        'signed_customer_link', 'test_probe'
    ) RETURNING id INTO v_grant_wa;

    SELECT count(*) INTO v_count
      FROM public.schedule_quote_followups(
        v_tenant_a, v_contact_a, 'sms',
        now() + INTERVAL '3 hours 30 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
      );
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'WhatsApp grant must not authorize SMS followups, got %', v_count;
    END IF;

    -- 3. VAL-CONSENT-002: Evidence immutability (mutating wording must fail even for owner).
    v_failed := FALSE;
    BEGIN
        UPDATE public.marketing_consent_grants
           SET rendered_wording = 'tampered wording text that must fail'
         WHERE id = v_grant_wa;
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'Mutating rendered_wording must be rejected by trigger';
    END IF;

    -- 4. VAL-CONSENT-001 / 003: Grant valid SMS consent -> exact 2 pending rows (+3.5h, +24h).
    INSERT INTO public.marketing_consent_grants (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        contractor_name, copy_version, rendered_wording, withdrawal_notice,
        auth_mechanism, source
    ) VALUES (
        v_tenant_a, v_contact_a, 'quote_followup', 'sms', '+4531223344',
        'Nordic Byg Test A ApS', 'dk-quote-followup-v1',
        'Ja, Nordic Byg Test A ApS må sende mig tilbudsopfølgning via SMS.',
        'Svar STOP for gratis framelding.',
        'authenticated_session', 'portal_quote_form'
    ) RETURNING id INTO v_grant_sms;

    SELECT count(*) INTO v_count
      FROM public.schedule_quote_followups(
        v_tenant_a, v_contact_a, 'sms',
        now() + INTERVAL '3 hours 30 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
      );
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'Expected 2 followups with valid SMS consent, got %', v_count;
    END IF;

    -- Duplicate retry must cancel prior pending rows and keep exactly 2 pending rows.
    SELECT count(*) INTO v_count
      FROM public.schedule_quote_followups(
        v_tenant_a, v_contact_a, 'sms',
        now() + INTERVAL '3 hours 30 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
      );
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'Expected 2 followups on retry, got %', v_count;
    END IF;
    SELECT count(*) INTO v_count
      FROM public.followup_sequences
     WHERE tenant_id = v_tenant_a AND contact_id = v_contact_a AND status = 'pending';
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'Duplicate pending steps detected after retry: %', v_count;
    END IF;

    -- 5. VAL-CONSENT-005: Direct unconsented insert and forged-scope insert must fail.
    v_failed := FALSE;
    BEGIN
        INSERT INTO public.followup_sequences (tenant_id, contact_id, step, channel, scheduled_at, status)
        VALUES (v_tenant_a, v_contact_a, 99, 'sms', now(), 'sent');
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'Direct unconsented status=sent insert must be rejected';
    END IF;

    v_failed := FALSE;
    BEGIN
        INSERT INTO public.followup_sequences (
            tenant_id, contact_id, step, channel, destination_endpoint, consent_grant_id, scheduled_at, status
        ) VALUES (
            v_tenant_b, v_contact_b, 1, 'sms', '+4531998877', v_grant_sms, now(), 'pending'
        );
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'Cross-tenant forged consent_grant_id insert must be rejected';
    END IF;

    -- 6. VAL-CONSENT-005: Reply cancellation still works on pending consented follow-ups.
    INSERT INTO public.messages (tenant_id, contact_id, channel, direction, sender, content)
    VALUES (v_tenant_a, v_contact_a, 'web_chat', 'inbound', 'customer', 'Hej, vi vil gerne booke');
    SELECT count(*) INTO v_count
      FROM public.followup_sequences
     WHERE tenant_id = v_tenant_a AND contact_id = v_contact_a AND status = 'pending';
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'Customer reply must cancel pending followups, remaining=%', v_count;
    END IF;

    -- 7. VAL-CONSENT-001: Changed phone number invalidates prior grant.
    UPDATE public.contacts SET phone_number = '+4531556677' WHERE id = v_contact_a;
    SELECT count(*) INTO v_count
      FROM public.schedule_quote_followups(
        v_tenant_a, v_contact_a, 'sms',
        now() - INTERVAL '5 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
      );
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'Changed phone number must invalidate old grant, got %', v_count;
    END IF;

    -- Fresh grant for the new normalized phone authorizes scheduling again.
    INSERT INTO public.marketing_consent_grants (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        contractor_name, copy_version, rendered_wording, withdrawal_notice,
        auth_mechanism, source
    ) VALUES (
        v_tenant_a, v_contact_a, 'quote_followup', 'sms', '+4531556677',
        'Nordic Byg Test A ApS', 'dk-quote-followup-v1',
        'Ja, Nordic Byg Test A ApS må sende mig tilbudsopfølgning via SMS.',
        'Svar STOP for gratis framelding.',
        'signed_customer_link', 'signed_customer_link'
    ) RETURNING id INTO v_grant_new;

    PERFORM * FROM public.schedule_quote_followups(
        v_tenant_a, v_contact_a, 'sms',
        now() - INTERVAL '5 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
    );

    -- 8. VAL-CONSENT-005: Legacy due row (consent_grant_id IS NULL) must be suppressed, never claimed/sent.
    PERFORM set_config('app.allow_legacy_followup_fixture', 'on', true);
    INSERT INTO public.followup_sequences (
        tenant_id, contact_id, step, channel, scheduled_at, status, payload
    ) VALUES (
        v_tenant_b, v_contact_b, 1, 'sms', now() - INTERVAL '10 minutes', 'pending', '{"legacy":true}'::jsonb
    ) RETURNING id INTO v_legacy_id;
    PERFORM set_config('app.allow_legacy_followup_fixture', 'off', true);

    -- Sweep claims ONLY the consented due row (status='claimed', NOT 'sent') and suppresses legacy row.
    SELECT count(*), (array_agg(id ORDER BY id::text))[1]
      INTO v_claimed_count, v_claimed_id
      FROM public.claim_due_followups(50, v_claim_token)
     WHERE tenant_id IN (v_tenant_a, v_tenant_b);

    IF v_claimed_count <> 1 THEN
        RAISE EXCEPTION 'Expected exactly 1 claimed due row (not legacy), got %', v_claimed_count;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.followup_sequences
         WHERE id = v_legacy_id AND status = 'suppressed' AND suppression_reason = 'legacy_missing_consent'
    ) THEN
        RAISE EXCEPTION 'Legacy due row must be suppressed as legacy_missing_consent';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.followup_sequences
         WHERE id = v_claimed_id AND status = 'claimed' AND delivered_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Claimed row must have status=claimed and delivered_at IS NULL (not sent)';
    END IF;

    -- 9. VAL-CONSENT-005: Distinct attempted -> sent (with receipt) and revocation race defense.
    v_result := public.record_followup_delivery_result(v_claimed_id, v_claim_token, 'attempted', NULL, NULL);
    IF v_result.status <> 'attempted' THEN
        RAISE EXCEPTION 'Expected status=attempted, got %', v_result.status;
    END IF;

    -- Revoke consent BEFORE delivery receipt is recorded -> late-revocation race must suppress!
    INSERT INTO public.marketing_consent_revocations (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        revocation_source, reason, idempotency_key
    ) VALUES (
        v_tenant_a, v_contact_a, 'quote_followup', 'sms', '+4531556677',
        'sms_stop', 'STOP', 'stop-race-test-1'
    );

    -- Pending step 2 must already be suppressed immediately by the revocation trigger.
    IF EXISTS (
        SELECT 1 FROM public.followup_sequences
         WHERE tenant_id = v_tenant_a AND contact_id = v_contact_a AND status = 'pending'
    ) THEN
        RAISE EXCEPTION 'Revocation must immediately suppress all pending followups';
    END IF;

    v_result := public.record_followup_delivery_result(v_claimed_id, v_claim_token, 'sent', 'synthetic-msg-001', NULL);
    IF v_result.status <> 'suppressed' THEN
        RAISE EXCEPTION 'Late revocation before receipt must suppress instead of marking sent; got %', v_result.status;
    END IF;

    -- 10. VAL-CONSENT-002: Retention purge keeps active grants, purges >2y revoked unreferenced grants,
    --     and NEVER drops revocation/suppression records.
    INSERT INTO public.marketing_consent_grants (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        contractor_name, copy_version, rendered_wording, withdrawal_notice,
        auth_mechanism, source, granted_at, last_used_at
    ) VALUES (
        v_tenant_b, v_contact_b, 'quote_followup', 'sms', '+4531998877',
        'Nordic Byg Test B ApS', 'dk-quote-followup-v1',
        'Ja, Nordic Byg Test B ApS må sende mig tilbudsopfølgning via SMS.',
        'Svar STOP for gratis framelding.',
        'authenticated_session', 'portal_quote_form',
        now() - INTERVAL '3 years', now() - INTERVAL '2 years 1 day'
    ) RETURNING id INTO v_grant_old;

    INSERT INTO public.marketing_consent_revocations (
        tenant_id, contact_id, grant_id, purpose, channel, normalized_endpoint,
        revocation_source, reason, revoked_at
    ) VALUES (
        v_tenant_b, v_contact_b, v_grant_old, 'quote_followup', 'sms', '+4531998877',
        'sms_stop', 'STOP', now() - INTERVAL '2 years 2 days'
    );

    v_purged := public.purge_expired_consent_grants(now());
    IF v_purged < 1 THEN
        RAISE EXCEPTION 'Expected expired revoked unreferenced grant to be purged, got %', v_purged;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.marketing_consent_revocations
         WHERE tenant_id = v_tenant_b AND normalized_endpoint = '+4531998877'
    ) THEN
        RAISE EXCEPTION 'Retention purge must NEVER drop a valid suppression record';
    END IF;

    -- Active WhatsApp grant (never revoked) must remain intact.
    IF NOT EXISTS (SELECT 1 FROM public.marketing_consent_grants WHERE id = v_grant_wa) THEN
        RAISE EXCEPTION 'Retention purge must NOT delete an active unrevoked grant';
    END IF;

    -- Seed isolated synthetic users/memberships + a fresh consented contact in Tenant A
    -- for the omni_app role authorization and direct-update regressions below.
    DECLARE
        v_user_a      UUID;
        v_user_b      UUID;
        v_contact_a2  UUID;
    BEGIN
        INSERT INTO public.users (email, password_hash, full_name, is_active)
        VALUES ('owner-a-' || substr(gen_random_uuid()::text, 1, 8) || '@synthetic.invalid',
                'synthetic-hash-not-for-login', 'Owner A', true)
        RETURNING id INTO v_user_a;

        INSERT INTO public.users (email, password_hash, full_name, is_active)
        VALUES ('owner-b-' || substr(gen_random_uuid()::text, 1, 8) || '@synthetic.invalid',
                'synthetic-hash-not-for-login', 'Owner B', true)
        RETURNING id INTO v_user_b;

        INSERT INTO public.tenant_members (user_id, tenant_id, role) VALUES (v_user_a, v_tenant_a, 'owner');
        INSERT INTO public.tenant_members (user_id, tenant_id, role) VALUES (v_user_b, v_tenant_b, 'owner');

        INSERT INTO public.contacts (tenant_id, full_name, phone_number, preferred_language, pipeline_stage)
        VALUES (v_tenant_a, 'Syntetisk Kunde A2', '+4531778899', 'da', 'new_lead')
        RETURNING id INTO v_contact_a2;

        INSERT INTO public.marketing_consent_grants (
            tenant_id, contact_id, purpose, channel, normalized_endpoint,
            contractor_name, copy_version, rendered_wording, withdrawal_notice,
            auth_mechanism, source
        ) VALUES (
            v_tenant_a, v_contact_a2, 'quote_followup', 'sms', '+4531778899',
            'Nordic Byg Test A ApS', 'dk-quote-followup-v1',
            'Ja, Nordic Byg Test A ApS må sende mig tilbudsopfølgning via SMS.',
            'Svar STOP for gratis framelding.',
            'authenticated_session', 'portal_quote_form'
        );

        PERFORM set_config('app.probe_tenant_a', v_tenant_a::text, true);
        PERFORM set_config('app.probe_tenant_b', v_tenant_b::text, true);
        PERFORM set_config('app.probe_contact_a2', v_contact_a2::text, true);
        PERFORM set_config('app.probe_user_a', v_user_a::text, true);
        PERFORM set_config('app.probe_user_b', v_user_b::text, true);
    END;
END $$;

-- 11. VAL-CONSENT-002 / 005: Cold role-boundary checks under actual omni_app role.
SET LOCAL ROLE omni_app;
DO $$
DECLARE
    v_tenant_a   UUID := current_setting('app.probe_tenant_a')::uuid;
    v_contact_a2 UUID := current_setting('app.probe_contact_a2')::uuid;
    v_user_a     UUID := current_setting('app.probe_user_a')::uuid;
    v_user_b     UUID := current_setting('app.probe_user_b')::uuid;
    v_count      INTEGER;
    v_item_id    UUID;
    v_failed     BOOLEAN;
BEGIN
    -- 11a. Direct INSERT on followup_sequences must be denied for omni_app.
    v_failed := FALSE;
    BEGIN
        INSERT INTO public.followup_sequences (tenant_id, contact_id, step, channel, scheduled_at, status)
        VALUES (v_tenant_a, v_contact_a2, 1, 'sms', now(), 'sent');
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'omni_app must be denied direct INSERT on followup_sequences';
    END IF;

    -- 11b. Trusted owner/worker functions must be uncallable by omni_app.
    v_failed := FALSE;
    BEGIN
        PERFORM * FROM public.schedule_quote_followups(
            v_tenant_a, v_contact_a2, 'sms',
            now() + INTERVAL '3 hours 30 minutes', '{}'::jsonb,
            now() + INTERVAL '24 hours', '{}'::jsonb
        );
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'omni_app must be denied direct EXECUTE on schedule_quote_followups';
    END IF;

    v_failed := FALSE;
    BEGIN
        PERFORM * FROM public.claim_due_followups(10);
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'omni_app must be denied direct EXECUTE on claim_due_followups';
    END IF;

    v_failed := FALSE;
    BEGIN
        PERFORM public.purge_expired_consent_grants(now());
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'omni_app must be denied direct EXECUTE on purge_expired_consent_grants';
    END IF;

    -- 11c. Unauthenticated omni_app (empty app.user_id) must be denied by schedule_quote_followups_for_user.
    PERFORM set_config('app.user_id', '', true);
    v_failed := FALSE;
    BEGIN
        PERFORM * FROM public.schedule_quote_followups_for_user(
            v_tenant_a, v_contact_a2, 'sms',
            now() + INTERVAL '3 hours 30 minutes', '{}'::jsonb,
            now() + INTERVAL '24 hours', '{}'::jsonb
        );
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'Unauthenticated omni_app call to schedule_quote_followups_for_user must fail';
    END IF;

    -- 11d. Wrong-tenant active user (owner of Tenant B targeting Tenant A) must be denied.
    PERFORM set_config('app.user_id', v_user_b::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM * FROM public.schedule_quote_followups_for_user(
            v_tenant_a, v_contact_a2, 'sms',
            now() + INTERVAL '3 hours 30 minutes', '{}'::jsonb,
            now() + INTERVAL '24 hours', '{}'::jsonb
        );
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'Wrong-tenant omni_app call to schedule_quote_followups_for_user must fail';
    END IF;

    -- 11e. Valid same-tenant owner (Tenant A) succeeds and schedules 2 pending rows.
    PERFORM set_config('app.user_id', v_user_a::text, true);
    SELECT count(*), (array_agg(id ORDER BY id::text))[1]
      INTO v_count, v_item_id
      FROM public.schedule_quote_followups_for_user(
        v_tenant_a, v_contact_a2, 'sms',
        now() + INTERVAL '3 hours 30 minutes', '{"step":1}'::jsonb,
        now() + INTERVAL '24 hours', '{"step":2}'::jsonb
      );
    IF v_count <> 2 OR v_item_id IS NULL THEN
        RAISE EXCEPTION 'Valid same-tenant schedule_quote_followups_for_user expected 2 rows, got %', v_count;
    END IF;

    -- 11f. Direct omni_app UPDATE cannot manufacture claimed, attempted, or sent states or delivery receipts.
    FOREACH v_count IN ARRAY ARRAY[1, 2, 3] LOOP
        v_failed := FALSE;
        BEGIN
            IF v_count = 1 THEN
                UPDATE public.followup_sequences SET status = 'claimed' WHERE id = v_item_id;
            ELSIF v_count = 2 THEN
                UPDATE public.followup_sequences SET status = 'attempted' WHERE id = v_item_id;
            ELSE
                UPDATE public.followup_sequences SET status = 'sent' WHERE id = v_item_id;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_failed := TRUE;
        END;
        IF NOT v_failed THEN
            RAISE EXCEPTION 'omni_app must be denied direct status update case %', v_count;
        END IF;
    END LOOP;

    v_failed := FALSE;
    BEGIN
        UPDATE public.followup_sequences
           SET provider_message_id = 'forged-receipt', delivered_at = now()
         WHERE id = v_item_id;
    EXCEPTION WHEN OTHERS THEN
        v_failed := TRUE;
    END;
    IF NOT v_failed THEN
        RAISE EXCEPTION 'omni_app must be denied direct receipt column update';
    END IF;

    -- 11g. Supported cancellation path (booking/manual cancel) still succeeds as omni_app.
    UPDATE public.followup_sequences
       SET status = 'cancelled',
           payload = payload || '{"cancellation_reason":"appointment_booked"}'::jsonb,
           updated_at = now()
     WHERE contact_id = v_contact_a2
       AND status = 'pending';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'Supported omni_app cancellation expected 2 rows, got %', v_count;
    END IF;
END $$;
RESET ROLE;

ROLLBACK;
