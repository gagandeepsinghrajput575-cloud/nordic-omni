-- 0039_prospect_sessions_and_offer_hardening.sql
-- Additive, idempotent migration adding durable expiring prospect sessions for
-- cross-device demo continuity and server-owned offer/callback request typing
-- with idempotency on showcase_pricing_reviews.

BEGIN;

CREATE TABLE IF NOT EXISTS public.prospect_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  workspace_slug text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  prospect_name text,
  language text NOT NULL DEFAULT 'da' CHECK (language IN ('da', 'en')),
  setup_answers_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  draft_rules_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  turns_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  test_call_summary_json jsonb,
  last_action text,
  unresolved_question text,
  requested_asset text,
  sms_permission_status text NOT NULL DEFAULT 'none'
    CHECK (sms_permission_status IN ('none', 'demo_link_only', 'followup_granted', 'opted_out')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prospect_sessions_tenant_expires
  ON public.prospect_sessions (tenant_id, expires_at DESC);

ALTER TABLE public.prospect_sessions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'prospect_sessions'
       AND policyname = 'prospect_sessions_agency_all'
  ) THEN
    CREATE POLICY prospect_sessions_agency_all
      ON public.prospect_sessions
      FOR ALL
      USING (public.is_agency())
      WITH CHECK (public.is_agency());
  END IF;
END
$$;

ALTER TABLE public.showcase_pricing_reviews
  ADD COLUMN IF NOT EXISTS request_type text NOT NULL DEFAULT 'standard_offer';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'showcase_pricing_reviews_request_type_check'
  ) THEN
    ALTER TABLE public.showcase_pricing_reviews
      ADD CONSTRAINT showcase_pricing_reviews_request_type_check
      CHECK (request_type IN ('standard_offer', 'callback'));
  END IF;
END
$$;

ALTER TABLE public.showcase_pricing_reviews
  ADD COLUMN IF NOT EXISTS prospect_session_id uuid REFERENCES public.prospect_sessions(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_showcase_pricing_reviews_session_open
  ON public.showcase_pricing_reviews (tenant_id, prospect_session_id, request_type)
  WHERE prospect_session_id IS NOT NULL AND status = 'pending_review';

COMMIT;
