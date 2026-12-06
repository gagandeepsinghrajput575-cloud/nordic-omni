-- Distinguish between real paying client workspaces and prospect demo workspaces.
alter table public.tenants
  add column if not exists workspace_type text not null default 'demo';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tenants_workspace_type_check'
  ) then
    alter table public.tenants
      add constraint tenants_workspace_type_check
      check (workspace_type in ('demo', 'client'));
  end if;
end $$;
