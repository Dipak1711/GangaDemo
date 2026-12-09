-- Table: mgmt_responsibilities (administrative responsibilities; archived, never removed)
create table public.mgmt_responsibilities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department_id uuid not null,
  employee_id uuid,
  title text not null check (btrim(title) <> ''),
  details text not null default '',
  effective_from date not null,
  effective_to date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (effective_to is null or effective_to >= effective_from),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_responsibilities (company_id, department_id);
create trigger touch before insert or update on public.mgmt_responsibilities for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_responsibilities for each row execute function private.keep_fixed('company_id');

alter table public.mgmt_responsibilities enable row level security;
revoke all on public.mgmt_responsibilities from anon, authenticated;
grant select, insert, update on public.mgmt_responsibilities to authenticated;
create policy read on public.mgmt_responsibilities for select to authenticated using (private.is_member(company_id));
create policy add on public.mgmt_responsibilities for insert to authenticated with check (private.authorize('management.manage', company_id));
create policy change on public.mgmt_responsibilities for update to authenticated using (private.authorize('management.manage', company_id)) with check (private.authorize('management.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_responsibilities for each row execute function private.audit();
