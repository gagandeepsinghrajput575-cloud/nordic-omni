CREATE TABLE IF NOT EXISTS public.receptionist_tester_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.prospect_sessions(id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number BETWEEN 1 AND 20),
  setup jsonb,
  memory jsonb NOT NULL DEFAULT '{}'::jsonb,
  text_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  voice_summary jsonb,
  UNIQUE (session_id, number)
);

ALTER TABLE public.receptionist_tester_leads ENABLE ROW LEVEL SECURITY;
