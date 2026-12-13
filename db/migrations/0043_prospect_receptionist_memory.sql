-- Structured practice context shared by voice and message previews.
-- The existing prospect session expiry is the access boundary.
ALTER TABLE public.prospect_sessions
  ADD COLUMN IF NOT EXISTS receptionist_test_memory jsonb NOT NULL DEFAULT '{}'::jsonb;
