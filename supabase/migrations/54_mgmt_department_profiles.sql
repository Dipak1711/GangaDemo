-- Table: mgmt_department_profiles (head and purpose of a department; the department itself belongs to the Foundation)
create table public.mgmt_department_profiles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department_id uuid not null,
  head_employee_id uuid,
  purpose text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (department_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (head_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_department_profiles (company_id);
create trigger touch before insert or update on public.mgmt_department_profiles for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_department_profiles for each row execute function private.keep_fixed('company_id', 'department_id');

alter table public.mgmt_department_profiles enable row level security;
revoke all on public.mgmt_department_profiles from anon, authenticated;
grant select, insert, update on public.mgmt_department_profiles to authenticated;
create policy read on public.mgmt_department_profiles for select to authenticated using (private.is_member(company_id));
create policy add on public.mgmt_department_profiles for insert to authenticated with check (private.authorize('management.manage', company_id));
create policy change on public.mgmt_department_profiles for update to authenticated using (private.authorize('management.manage', company_id)) with check (private.authorize('management.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_department_profiles for each row execute function private.audit();
