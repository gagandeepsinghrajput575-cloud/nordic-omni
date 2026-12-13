BEGIN;

CREATE POLICY knowledge_receptionist_setup_owner_insert ON public.knowledge_items
  FOR INSERT TO omni_app
  WITH CHECK (
    public.is_tenant_owner(tenant_id)
    AND category = 'onboarding_profile'
    AND title LIKE 'Receptionist setup – %'
  );

CREATE POLICY knowledge_receptionist_setup_owner_update ON public.knowledge_items
  FOR UPDATE TO omni_app
  USING (
    public.is_tenant_owner(tenant_id)
    AND category = 'onboarding_profile'
    AND title LIKE 'Receptionist setup – %'
  )
  WITH CHECK (
    public.is_tenant_owner(tenant_id)
    AND category = 'onboarding_profile'
    AND title LIKE 'Receptionist setup – %'
  );

COMMIT;
