ALTER TABLE public.contact_media
  ADD COLUMN IF NOT EXISTS usage_scope text NOT NULL DEFAULT 'estimate_only'
    CHECK (usage_scope = 'estimate_only');
