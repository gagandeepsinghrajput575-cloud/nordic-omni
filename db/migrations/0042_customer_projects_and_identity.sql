-- Per-customer projects, per-project pending inspection uniqueness,
-- and idempotent formal quote draft creation.
-- Preserves all historical records without deleting any rows.
BEGIN;

-- 1. Separate projects per customer so each job tracks its own current scope,
-- refusals, estimate, pipeline stage, and site visit independently.
CREATE TABLE IF NOT EXISTS public.customer_projects (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  contact_id          UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  title               TEXT NOT NULL DEFAULT '',
  project_type        TEXT NOT NULL DEFAULT '',
  pipeline_stage      public.pipeline_stage NOT NULL DEFAULT 'new_lead',
  current_scope_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  refusals_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_min_dkk   NUMERIC,
  estimated_max_dkk   NUMERIC,
  estimated_value_dkk NUMERIC,
  status              TEXT NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'completed', 'cancelled', 'archived')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_projects_tenant_contact_updated
  ON public.customer_projects (tenant_id, contact_id, updated_at DESC);

ALTER TABLE public.customer_projects ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'customer_projects'
       AND policyname = 'customer_projects_tenant_isolation'
  ) THEN
    CREATE POLICY customer_projects_tenant_isolation
      ON public.customer_projects
      USING (
        current_setting('app.is_agency', true) = 'true'
        OR tenant_id::text = current_setting('app.tenant_id', true)
      );
  END IF;
END $$;

-- 2. Link estimates, inspection requests, and contractor quotes to a specific project (nullable for legacy rows).
ALTER TABLE public.project_estimates
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.customer_projects(id) ON DELETE SET NULL;

ALTER TABLE public.inspection_requests
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.customer_projects(id) ON DELETE SET NULL;

ALTER TABLE public.contractor_quotes
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.customer_projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_project_estimates_project_id
  ON public.project_estimates (tenant_id, project_id)
  WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inspection_requests_project_id
  ON public.inspection_requests (tenant_id, project_id)
  WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contractor_quotes_project_id
  ON public.contractor_quotes (tenant_id, project_id)
  WHERE project_id IS NOT NULL;

-- 3. Evolve pending inspection uniqueness from per-contact to per-project
-- (keeping one pending visit per contact when project_id IS NULL for legacy callers).
DROP INDEX IF EXISTS public.idx_inspection_requests_one_pending_per_contact;

CREATE UNIQUE INDEX IF NOT EXISTS idx_inspection_requests_one_pending_per_project
  ON public.inspection_requests (tenant_id, contact_id, project_id)
  WHERE status = 'requested' AND project_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_inspection_requests_one_pending_legacy_contact
  ON public.inspection_requests (tenant_id, contact_id)
  WHERE status = 'requested' AND project_id IS NULL;

-- 4. Add idempotency_key to contractor_quotes so retrying a slow create never duplicates a draft.
ALTER TABLE public.contractor_quotes
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contractor_quotes_tenant_idempotency
  ON public.contractor_quotes (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

COMMIT;
