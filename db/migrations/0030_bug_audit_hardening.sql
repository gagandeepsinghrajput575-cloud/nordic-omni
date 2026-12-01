-- 0030 — Bug Audit Hardening: Privacy Retention Purge (ai_inspection_json + skip_call_ids)
-- Additive & backwards-compatible: all parameters keep defaults so 0/1/2/3-arg calls work.

BEGIN;

DROP FUNCTION IF EXISTS public.purge_expired_privacy_records(TIMESTAMPTZ, UUID[]);

CREATE OR REPLACE FUNCTION public.purge_expired_privacy_records(
    p_as_of TIMESTAMPTZ DEFAULT now(),
    p_skip_media_ids UUID[] DEFAULT '{}'::uuid[],
    p_skip_call_ids UUID[] DEFAULT '{}'::uuid[]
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
    -- 1. Purge expired unheld contact_media payloads + AI inspection JSON (skipping failed disk unlinks).
    UPDATE public.contact_media
       SET purged_at = p_as_of,
           file_path = '[PURGED]',
           description = '[PURGED]',
           ai_inspection_json = NULL
     WHERE purged_at IS NULL
       AND legal_hold = false
       AND retention_expires_at IS NOT NULL
       AND retention_expires_at <= p_as_of
       AND NOT (id = ANY(COALESCE(p_skip_media_ids, '{}'::uuid[])));
    GET DIAGNOSTICS v_media = ROW_COUNT;

    -- 2. Anonymize call_logs transcripts & recordings older than 90 days unless held
    --    or skipped due to failed/out-of-root recording file unlink.
    UPDATE public.call_logs c
       SET transcript_full = '[]'::jsonb,
           recording_url = NULL,
           recording_path = NULL,
           recording_bytes = NULL,
           recording_status = 'purged'
     WHERE c.created_at + INTERVAL '90 days' <= p_as_of
       AND (c.transcript_full <> '[]'::jsonb OR c.recording_url IS NOT NULL OR c.recording_path IS NOT NULL)
       AND NOT (c.id = ANY(COALESCE(p_skip_call_ids, '{}'::uuid[])))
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

REVOKE ALL ON FUNCTION public.purge_expired_privacy_records(TIMESTAMPTZ, UUID[], UUID[]) FROM PUBLIC, omni_app;

COMMIT;
