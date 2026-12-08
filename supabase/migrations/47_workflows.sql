-- Table: workflows (an approval route)
create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.workflows (company_id, lower(name));
create trigger touch before insert or update on public.workflows for each row execute function private.touch();
create trigger keep_fixed before update on public.workflows for each row execute function private.keep_fixed('company_id');
alter table public.workflows enable row level security;
revoke all on public.workflows from anon, authenticated;
grant select, insert, update on public.workflows to authenticated;
create policy read on public.workflows for select to authenticated using (private.is_member(company_id));
create policy add on public.workflows for insert to authenticated with check (private.authorize('workflow.manage', company_id));
create policy change on public.workflows for update to authenticated using (private.authorize('workflow.manage', company_id)) with check (private.authorize('workflow.manage', company_id));
create trigger audit after insert or update or delete on public.workflows for each row execute function private.audit();
