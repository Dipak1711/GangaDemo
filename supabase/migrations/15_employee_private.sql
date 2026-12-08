-- Table: employee_private

-- Private details are kept apart so they can have their own permission.
create table public.employee_private (
  employee_id uuid primary key,
  company_id uuid not null,
  birth_date date,
  personal_email text not null default '',
  personal_phone text not null default '',
  home_address text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);

create trigger touch before insert or update on public.employee_private for each row execute function private.touch();

alter table public.employee_private enable row level security;
revoke all on public.employee_private from anon, authenticated;

grant select, insert, update on public.employee_private to authenticated;

create policy read on public.employee_private for select to authenticated using (private.authorize_employee('employee_private.read', employee_id));

create policy add on public.employee_private for insert to authenticated with check (private.authorize_employee('employee_private.update', employee_id));

create policy change on public.employee_private for update to authenticated
  using (private.authorize_employee('employee_private.update', employee_id))
  with check (private.authorize_employee('employee_private.update', employee_id));

create trigger audit after insert or update or delete on public.employee_private for each row execute function private.audit();
