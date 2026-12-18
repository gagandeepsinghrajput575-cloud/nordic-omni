BEGIN;
ALTER TABLE public.contractor_quotes
  ADD COLUMN IF NOT EXISTS completed_work_percent smallint CHECK (completed_work_percent BETWEEN 0 AND 99),
  ADD COLUMN IF NOT EXISTS progress_recorded_by uuid,
  ADD COLUMN IF NOT EXISTS progress_recorded_at timestamptz;
CREATE OR REPLACE FUNCTION public.guard_quote_progress() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.status <> 'accepted' OR NEW.status <> 'accepted'
     OR OLD.completed_at IS NOT NULL OR NEW.completed_at IS NOT NULL
     OR OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NOT NULL
     OR NEW.completed_work_percent IS NULL OR NEW.progress_recorded_by IS NULL THEN
    RAISE EXCEPTION 'Invalid partial work update';
  END IF;
  NEW.progress_recorded_at := clock_timestamp();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS quote_progress_guard ON public.contractor_quotes;
CREATE TRIGGER quote_progress_guard BEFORE UPDATE OF completed_work_percent, progress_recorded_by, progress_recorded_at
ON public.contractor_quotes FOR EACH ROW EXECUTE FUNCTION public.guard_quote_progress();
COMMIT;
