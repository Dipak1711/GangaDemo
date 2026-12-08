-- Table: branch_departments

create table public.branch_departments (
  company_id uuid not null,
  branch_id uuid not null,
  department_id uuid not null,
  primary key (branch_id, department_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);

create index on public.branch_departments (department_id);

alter table public.branch_departments enable row level security;
revoke all on public.branch_departments from anon, authenticated;

grant select, insert, delete on public.branch_departments to authenticated;

create policy read on public.branch_departments for select to authenticated using (private.is_member(company_id));

create policy add on public.branch_departments for insert to authenticated with check (private.authorize('department.manage', company_id));

create policy remove on public.branch_departments for delete to authenticated using (private.authorize('department.manage', company_id));

create trigger audit after insert or update or delete on public.branch_departments for each row execute function private.audit();
