-- Table: departments

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  parent_id uuid,
  code text not null default '', -- A to K for the standard departments
  name text not null check (btrim(name) <> ''),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (parent_id, company_id) references public.departments (id, company_id)
);

create unique index departments_name_key on public.departments (company_id, lower(name)) where archived_at is null;

create index on public.departments (parent_id);

create trigger touch before insert or update on public.departments for each row execute function private.touch();

create trigger check_tree before insert or update of parent_id on public.departments
  for each row execute function private.check_department_tree();

create trigger add_departments after insert on public.companies
  for each row execute function private.add_standard_departments();

alter table public.departments enable row level security;
revoke all on public.departments from anon, authenticated;

grant select, insert, update on public.departments to authenticated;

-- Names of departments and designations are needed on most screens, so any member may read them.
create policy read on public.departments for select to authenticated using (private.is_member(company_id));

create policy add on public.departments for insert to authenticated with check (private.authorize('department.manage', company_id));

create policy change on public.departments for update to authenticated
  using (private.authorize('department.manage', company_id, null, id)) with check (private.authorize('department.manage', company_id, null, id));

create trigger audit after insert or update or delete on public.departments for each row execute function private.audit();
