-- Table: audit_log

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  company_id uuid,
  table_name text not null,
  record_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_values jsonb,
  new_values jsonb
);

create index on public.audit_log (company_id, at desc);

create index on public.audit_log (table_name, record_id);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;

grant select on public.audit_log to authenticated; -- nobody can write, change or delete it

create policy read on public.audit_log for select to authenticated using (
  case when company_id is null then private.is_system_admin() else private.authorize('audit.read', company_id) end);
