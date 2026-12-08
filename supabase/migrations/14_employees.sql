-- Table: employees

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  first_name text not null check (btrim(first_name) <> ''),
  middle_name text not null default '',
  last_name text not null default '',
  work_email text not null default '',
  work_phone text not null default '',
  joining_date date,
  exit_date date,
  status text not null default 'active' check (status in ('active', 'on_leave', 'exited')),
  user_id uuid references auth.users (id), -- empty when the employee has no ERP login
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (company_id, user_id),
  unique (id, company_id),
  check (exit_date is null or joining_date is null or exit_date >= joining_date)
);

create index on public.employees (company_id);

create index on public.employees (user_id);

create trigger touch before insert or update on public.employees for each row execute function private.touch();

create trigger assign_code before insert on public.employees for each row execute function private.assign_code();

create trigger on_exit after update of status on public.employees for each row execute function private.on_employee_exit();

create trigger guard_user_link before update of user_id on public.employees for each row execute function private.guard_user_link();

alter table public.employees enable row level security;
revoke all on public.employees from anon, authenticated;

grant select, insert, update on public.employees to authenticated;

create policy read on public.employees for select to authenticated using (
  private.authorize('employee.read', company_id, null, null, user_id) or private.authorize_employee('employee.read', id));

create policy add on public.employees for insert to authenticated
  with check (private.authorize('employee.create', company_id) and (user_id is null or private.is_system_admin()));

create policy change on public.employees for update to authenticated
  using (private.authorize_employee('employee.update', id)) with check (private.authorize_employee('employee.update', id));

create trigger audit after insert or update or delete on public.employees for each row execute function private.audit();
