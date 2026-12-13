\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE quoting_probe_ids (contact_id uuid, tenant_id uuid);
INSERT INTO quoting_probe_ids
SELECT gen_random_uuid(), id FROM public.tenants ORDER BY id LIMIT 1;

INSERT INTO public.contacts (id, tenant_id, full_name, phone_number)
SELECT contact_id, tenant_id, 'Synthetic Quote Consent Probe', NULL FROM quoting_probe_ids;

INSERT INTO public.followup_sequences (tenant_id, contact_id, step, channel, scheduled_at)
SELECT tenant_id, contact_id, 1, 'sms', now() FROM quoting_probe_ids
RETURNING step, channel, status;

-- Baseline path in recordSweepPendingFollowups, restricted to this fixture.
WITH due AS (
  SELECT followup_sequences.id
  FROM public.followup_sequences
  JOIN quoting_probe_ids ON followup_sequences.contact_id = quoting_probe_ids.contact_id
  WHERE status = 'pending' AND scheduled_at <= now()
  ORDER BY scheduled_at
  LIMIT 1
  FOR UPDATE OF followup_sequences SKIP LOCKED
)
UPDATE public.followup_sequences AS reminder
SET status = 'sent', updated_at = now()
FROM due
WHERE reminder.id = due.id
RETURNING reminder.step, reminder.channel, reminder.status;

ROLLBACK;
