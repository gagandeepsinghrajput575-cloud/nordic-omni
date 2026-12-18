BEGIN;
-- Repair environments where baseline grants or triggers drifted after 0029.
REVOKE ALL ON public.contractor_quotes FROM PUBLIC, omni_app;
GRANT SELECT ON public.contractor_quotes TO omni_app;
ALTER TABLE public.contractor_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_quotes DROP CONSTRAINT IF EXISTS contractor_quotes_progress_actor_fk;
-- Apply to new writes without rewriting historic attribution.
ALTER TABLE public.contractor_quotes ADD CONSTRAINT contractor_quotes_progress_actor_fk
  FOREIGN KEY (progress_recorded_by) REFERENCES public.users(id) NOT VALID;

CREATE OR REPLACE FUNCTION public.guard_contractor_quotes_lifecycle()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR NEW.accepted_at IS NOT NULL OR NEW.published_at IS NOT NULL
       OR NEW.accepted_snapshot_json IS NOT NULL OR NEW.accepted_artifact_sha256 IS NOT NULL
       OR NEW.completed_work_percent IS NOT NULL OR NEW.progress_recorded_by IS NOT NULL
       OR NEW.progress_recorded_at IS NOT NULL OR NEW.receipt_acknowledged_at IS NOT NULL
       OR NEW.completed_at IS NOT NULL OR NEW.withdrawn_at IS NOT NULL THEN
      RAISE EXCEPTION 'Quotes must start as drafts';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.version_number IS DISTINCT FROM OLD.version_number OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.quote_kind IS DISTINCT FROM OLD.quote_kind THEN
    RAISE EXCEPTION 'Quote version, tenant and kind are immutable';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
       (OLD.status = 'draft' AND NEW.status IN ('published','superseded','expired'))
    OR (OLD.status = 'published' AND NEW.status IN ('accepted','superseded','expired'))
    OR (OLD.status = 'accepted' AND NEW.status = 'withdrawn')) THEN
    RAISE EXCEPTION 'Invalid quote transition from % to %', OLD.status, NEW.status;
  END IF;
  IF OLD.status = 'draft' AND NEW.status = 'published' AND
    (OLD.reviewed_at IS NULL OR OLD.reviewed_by_user_id IS NULL OR NEW.published_at IS NULL
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.reviewed_by_user_id IS DISTINCT FROM OLD.reviewed_by_user_id) THEN
    RAISE EXCEPTION 'Review the current quote before publishing';
  END IF;
  IF OLD.status = 'published' AND NEW.status = 'accepted' AND
    (OLD.quote_kind <> 'formal_offer' OR OLD.reviewed_at IS NULL OR OLD.published_at IS NULL
     OR NEW.accepted_at IS NULL OR NEW.accepted_snapshot_json IS NULL
     OR NEW.accepted_artifact_sha256 IS NULL OR NEW.accepted_artifact_sha256 !~ '^[a-fA-F0-9]{64}$') THEN
    RAISE EXCEPTION 'Acceptance requires a reviewed, published formal offer and signed snapshot';
  END IF;
  IF OLD.withdrawal_status = 'withdrawn' AND NEW.withdrawal_status <> 'withdrawn' THEN
    RAISE EXCEPTION 'Withdrawal cannot be reversed';
  END IF;
  IF OLD.status IN ('accepted','withdrawn') AND
    ROW(NEW.total_inc_vat_dkk,NEW.base_ex_vat_dkk,NEW.vat_rate,NEW.scope_summary,NEW.line_items_json,
        NEW.accepted_at,NEW.accepted_snapshot_json,NEW.accepted_artifact_sha256,NEW.early_start_requested,NEW.early_start_acknowledged)
    IS DISTINCT FROM
    ROW(OLD.total_inc_vat_dkk,OLD.base_ex_vat_dkk,OLD.vat_rate,OLD.scope_summary,OLD.line_items_json,
        OLD.accepted_at,OLD.accepted_snapshot_json,OLD.accepted_artifact_sha256,OLD.early_start_requested,OLD.early_start_acknowledged)
  THEN RAISE EXCEPTION 'Accepted quote terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS contractor_quotes_lifecycle_guard ON public.contractor_quotes;
CREATE TRIGGER contractor_quotes_lifecycle_guard BEFORE INSERT OR UPDATE ON public.contractor_quotes
FOR EACH ROW EXECUTE FUNCTION public.guard_contractor_quotes_lifecycle();
CREATE OR REPLACE FUNCTION public.guard_quote_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.receipt_acknowledged_at IS DISTINCT FROM OLD.receipt_acknowledged_at THEN
    IF OLD.receipt_acknowledged_at IS NOT NULL OR OLD.status <> 'accepted' OR NEW.status <> 'accepted'
       OR OLD.accepted_artifact_sha256 IS NULL OR NEW.receipt_acknowledged_at < OLD.accepted_at
       OR NEW.receipt_acknowledged_at > clock_timestamp() THEN
      RAISE EXCEPTION 'Invalid receipt acknowledgement';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS quote_receipt_guard ON public.contractor_quotes;
CREATE TRIGGER quote_receipt_guard BEFORE UPDATE OF receipt_acknowledged_at ON public.contractor_quotes
FOR EACH ROW EXECUTE FUNCTION public.guard_quote_receipt();
CREATE OR REPLACE FUNCTION public.guard_quote_progress() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.status <> 'accepted' OR NEW.status <> 'accepted'
     OR OLD.completed_at IS NOT NULL OR NEW.completed_at IS NOT NULL
     OR OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NOT NULL
     OR NEW.completed_work_percent IS NULL OR NEW.progress_recorded_by IS NULL THEN
    RAISE EXCEPTION 'Invalid partial work update';
  END IF;
  IF NEW.completed_work_percent < OLD.completed_work_percent THEN
    RAISE EXCEPTION 'Recorded progress cannot decrease';
  END IF;
  IF NOT EXISTS (SELECT FROM public.tenant_members m WHERE m.tenant_id = OLD.tenant_id
                 AND m.user_id = NEW.progress_recorded_by AND m.role = 'owner')
     AND NOT EXISTS (SELECT FROM public.agency_members a WHERE a.user_id = NEW.progress_recorded_by) THEN
    RAISE EXCEPTION 'Progress requires a tenant owner or agency member';
  END IF;
  NEW.progress_recorded_at := clock_timestamp();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS quote_progress_guard ON public.contractor_quotes;
CREATE TRIGGER quote_progress_guard BEFORE UPDATE OF completed_work_percent, progress_recorded_by, progress_recorded_at
ON public.contractor_quotes FOR EACH ROW EXECUTE FUNCTION public.guard_quote_progress();
COMMIT;
