BEGIN;
ALTER POLICY quote_pricing_lessons_tenant_write ON public.quote_pricing_lessons
  USING (
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
    AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active)
    AND (public.is_agency() OR public.is_tenant_owner(tenant_id))
  );
COMMIT;
