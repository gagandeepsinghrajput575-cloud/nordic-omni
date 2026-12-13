-- 0037_showcase_pricing_reviews.sql
-- Additive, idempotent migration storing 1-glance Gagan pricing review dossiers
-- submitted by the 24/7 Owner Setup Assistant on demo /showcase/[slug] pages.

CREATE TABLE IF NOT EXISTS public.showcase_pricing_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  workspace_slug text NOT NULL,
  company_name text NOT NULL,
  prospect_name text,
  preferred_channel text NOT NULL CHECK (preferred_channel IN ('sms', 'call', 'email')),
  contact_value text NOT NULL,
  preferred_time_window text,
  proposed_price_dkk integer NOT NULL CHECK (proposed_price_dkk >= 7500),
  negotiated boolean NOT NULL DEFAULT false,
  modules_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text NOT NULL,
  dossier_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'invoiced', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_showcase_pricing_reviews_tenant_created
  ON public.showcase_pricing_reviews (tenant_id, created_at DESC);

ALTER TABLE public.showcase_pricing_reviews ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'showcase_pricing_reviews'
       AND policyname = 'showcase_pricing_reviews_agency_all'
  ) THEN
    CREATE POLICY showcase_pricing_reviews_agency_all
      ON public.showcase_pricing_reviews
      FOR ALL
      USING (public.is_agency())
      WITH CHECK (public.is_agency());
  END IF;
END
$$;
