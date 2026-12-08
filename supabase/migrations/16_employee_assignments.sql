-- Table: employee_assignments

-- Posts held over time. A transfer closes one row and opens another.
create table public.employee_assignments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  branch_id uuid not null,
  department_id uuid not null,
  designation_id uuid not null,
  reporting_manager_id uuid,
  is_primary boolean not null default true,
  effective_from date not null,
  effective_to date,
  reason text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (designation_id, company_id) references public.designations (id, company_id),
  foreign key (reporting_manager_id, company_id) references public.employees (id, company_id),
  check (reporting_manager_id is distinct from employee_id),
  check (effective_to is null or effective_to >= effective_from)
);

create unique index one_current_primary_assignment on public.employee_assignments (employee_id)
  where is_primary and effective_to is null;

create index on public.employee_assignments (employee_id);

create index on public.employee_assignments (branch_id);

create index on public.employee_assignments (department_id);

create index on public.employee_assignments (reporting_manager_id);

create trigger touch before insert or update on public.employee_assignments for each row execute function private.touch();

create trigger check_loop before insert or update on public.employee_assignments
  for each row execute function private.check_reporting_loop();

alter table public.employee_assignments enable row level security;
revoke all on public.employee_assignments from anon, authenticated;

grant select, insert on public.employee_assignments to authenticated; -- later changes go through transfer_employee

create policy read on public.employee_assignments for select to authenticated using (private.authorize_employee('employee.read', employee_id));

create policy add on public.employee_assignments for insert to authenticated with check (
  private.authorize('employee.create', company_id)
  and not private.has_assignment(employee_id));

-- Transfer: the old post is closed and the new one opened together, or neither.
create function public.transfer_employee(
  p_employee uuid,
  p_branch uuid,
  p_department uuid,
  p_designation uuid,
  p_manager uuid,
  p_effective_from date,
  p_reason text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_current public.employee_assignments;
  v_id uuid;
begin
  select company_id into v_company from public.employees where id = p_employee for update;
  if v_company is null
     or not private.authorize_employee('employee.update', p_employee)
     -- the destination must also be within the caller's reach
     or not private.authorize('employee.update', v_company, p_branch, p_department,
                              (select user_id from public.employees where id = p_employee)) then
    raise exception 'You are not allowed to change this employee.' using errcode = '42501';
  end if;

  select * into v_current from public.employee_assignments
  where employee_id = p_employee and is_primary and effective_to is null;
  if v_current.id is not null then
    if p_effective_from <= v_current.effective_from then
      raise exception 'The new post must start after the current one (%).', v_current.effective_from;
    end if;
    update public.employee_assignments set effective_to = p_effective_from - 1 where id = v_current.id;
  end if;

  insert into public.employee_assignments
    (company_id, employee_id, branch_id, department_id, designation_id, reporting_manager_id, effective_from, reason)
  values (v_company, p_employee, p_branch, p_department, p_designation, p_manager, p_effective_from, coalesce(p_reason, ''))
  returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.transfer_employee(uuid, uuid, uuid, uuid, uuid, date, text) from public, anon;

grant execute on function public.transfer_employee(uuid, uuid, uuid, uuid, uuid, date, text) to authenticated;

create trigger audit after insert or update or delete on public.employee_assignments for each row execute function private.audit();
