-- Enforce at most one open pending ('requested') inspection request per (tenant_id, contact_id)
-- while preserving any historical duplicate rows without discarding records.
BEGIN;

-- 1. Allow 'superseded' status so historical duplicate open requests are preserved, never deleted.
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname
    INTO v_constraint
    FROM pg_constraint
   WHERE conrelid = 'public.inspection_requests'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) ILIKE '%status%'
   LIMIT 1;

  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.inspection_requests DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.inspection_requests
  ADD CONSTRAINT inspection_requests_status_check
  CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled', 'superseded'));

-- 2. Transition any older historical duplicate 'requested' rows to 'superseded' without deleting them.
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY tenant_id, contact_id
           ORDER BY updated_at DESC, created_at DESC, id DESC
         ) AS rn
    FROM public.inspection_requests
   WHERE status = 'requested'
)
UPDATE public.inspection_requests ir
   SET status = 'superseded',
       notes = CASE
         WHEN ir.notes = '' THEN '[Preserved historical duplicate superseded by newer pending visit request]'
         WHEN ir.notes LIKE '%[Preserved historical duplicate%' THEN ir.notes
         ELSE ir.notes || E'\n[Preserved historical duplicate superseded by newer pending visit request]'
       END,
       updated_at = now()
  FROM ranked r
 WHERE ir.id = r.id
   AND r.rn > 1;

-- 3. Enforce race-safe single open pending visit per (tenant_id, contact_id).
CREATE UNIQUE INDEX IF NOT EXISTS idx_inspection_requests_one_pending_per_contact
  ON public.inspection_requests (tenant_id, contact_id)
  WHERE status = 'requested';

COMMIT;
