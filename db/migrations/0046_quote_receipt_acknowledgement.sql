BEGIN;
-- Receipt evidence is separate from the immutable acceptance snapshot.
ALTER TABLE public.contractor_quotes ADD COLUMN IF NOT EXISTS receipt_acknowledged_at timestamptz;
CREATE OR REPLACE FUNCTION public.guard_quote_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.receipt_acknowledged_at IS DISTINCT FROM OLD.receipt_acknowledged_at THEN
    IF OLD.receipt_acknowledged_at IS NOT NULL OR OLD.status <> 'accepted'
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
COMMIT;
