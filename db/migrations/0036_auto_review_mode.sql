-- Per-client Auto-Review Mode toggle (controllable from Settings and AI Assistant chat).
alter table public.tenants
  add column if not exists auto_review_enabled boolean not null default false;

grant update (auto_review_enabled) on public.tenants to omni_app;
