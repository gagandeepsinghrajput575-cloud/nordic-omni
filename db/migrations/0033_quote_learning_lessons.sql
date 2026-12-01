-- Migration 0033: Tenant-Scoped Self-Learning Quote Pricing Lessons
-- Allows contractors (directly or via their Personal Client AI) to record
-- quoting mistakes and deterministic calibration rules that future quotes
-- automatically look up, apply, and explain.
-- Strictly additive, idempotent, and RLS-enforced for omni_app.

CREATE TABLE IF NOT EXISTS public.quote_pricing_lessons (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  catalog_item_id        VARCHAR(120),
  mistake_summary        TEXT NOT NULL,
  correction_rule        TEXT NOT NULL,
  adjustment_pct         NUMERIC(6,4) NOT NULL DEFAULT 0
    CHECK (adjustment_pct >= -0.30 AND adjustment_pct <= 0.50),
  fixed_adder_ex_vat_dkk NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (fixed_adder_ex_vat_dkk >= -50000 AND fixed_adder_ex_vat_dkk <= 150000),
  source_estimate_id     UUID,
  is_active              BOOLEAN NOT NULL DEFAULT true,
  times_applied          INTEGER NOT NULL DEFAULT 0,
  created_by             UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quote_pricing_lessons_tenant_active
  ON public.quote_pricing_lessons (tenant_id, is_active, catalog_item_id, created_at DESC);

ALTER TABLE public.quote_pricing_lessons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS quote_pricing_lessons_tenant_select ON public.quote_pricing_lessons;
CREATE POLICY quote_pricing_lessons_tenant_select ON public.quote_pricing_lessons
  FOR SELECT TO omni_app
  USING (
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
    AND (
      public.is_agency()
      OR public.is_tenant_owner(tenant_id)
      OR public.is_tenant_member(tenant_id)
    )
  );

DROP POLICY IF EXISTS quote_pricing_lessons_tenant_write ON public.quote_pricing_lessons;
CREATE POLICY quote_pricing_lessons_tenant_write ON public.quote_pricing_lessons
  FOR ALL TO omni_app
  USING (
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
    AND (
      public.is_agency()
      OR public.is_tenant_owner(tenant_id)
      OR public.is_tenant_member(tenant_id)
    )
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
    AND (
      public.is_agency()
      OR public.is_tenant_owner(tenant_id)
      OR public.is_tenant_member(tenant_id)
    )
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'omni_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_pricing_lessons TO omni_app;
  END IF;
END $$;
