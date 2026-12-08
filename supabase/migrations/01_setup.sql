-- Shared helpers used by the table files. Run this first.
-- The functions here mention tables that later files create, so their bodies are not checked yet.
set check_function_bodies = off;


create schema if not exists private; -- helpers the API does not expose

-- Keeps created/updated details and the version used to refuse stale saves.
create function private.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
    new.row_version := 1;
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.row_version := old.row_version + 1;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- Running numbers for codes such as CO01 and EMP-0001.
create table private.code_counters (
  key text primary key,
  last_number int not null
);

create function private.next_code(p_key text, p_prefix text, p_pad int) returns text
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into private.code_counters as c (key, last_number) values (p_key, 1)
  on conflict (key) do update set last_number = c.last_number + 1
  returning last_number into n;
  return p_prefix || case when length(n::text) >= p_pad then n::text else lpad(n::text, p_pad, '0') end;
end $$;

-- Codes are issued by the database so two people cannot get the same one.
create function private.assign_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'companies' then
    new.code := private.next_code('company', 'CO', 2);
  elsif tg_table_name = 'company_owners' then
    new.code := private.next_code('owner:' || new.company_id, 'OWN-', 2);
  elsif tg_table_name = 'branches' then
    new.code := private.next_code('branch:' || new.company_id, 'BR', 2);
  else
    new.code := private.next_code('employee:' || new.company_id, 'EMP-', 4);
  end if;
  return new;
end $$;

-- A department cannot sit under itself, and nobody can report to their own report.
create function private.check_department_tree() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and exists (
    with recursive up as (
      select new.parent_id as id
      union
      select d.parent_id from public.departments d join up on d.id = up.id where d.parent_id is not null
    )
    select 1 from up where id = new.id
  ) then
    raise exception 'A department cannot be placed under itself.';
  end if;
  return new;
end $$;

create function private.check_reporting_loop() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reporting_manager_id is not null and new.effective_to is null and exists (
    with recursive up as (
      select new.reporting_manager_id as id
      union
      select a.reporting_manager_id from public.employee_assignments a join up on a.employee_id = up.id
      where a.effective_to is null and a.is_primary and a.reporting_manager_id is not null
    )
    select 1 from up where id = new.employee_id
  ) then
    raise exception 'This reporting manager would create a loop.';
  end if;
  return new;
end $$;

-- Every new company starts with its own editable copy of departments A to K.
create function private.add_standard_departments() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.departments (company_id, code, name)
  select new.id, d.code, d.name
  from (values
    ('A', 'Management & Administration'),
    ('B', 'Sales & Marketing'),
    ('C', 'Engineering, Design & Production'),
    ('D', 'Purchase, Supply Chain & Warehouse'),
    ('E', 'Finance & Accounts'),
    ('F', 'Legal & Compliance'),
    ('G', 'HR & Administration'),
    ('H', 'Assets & Maintenance'),
    ('I', 'IT, ERP & Digital Systems'),
    ('J', 'Business Extensions (Export, Import, Tender, Exhibition & After-Sales Service)'),
    ('K', 'Government Information & Compliance Centre')
  ) as d (code, name);
  return new;
end $$;

-- Every sign-in account gets a profile. It has no access until a role is granted.
create function private.add_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_profiles (id, display_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)), coalesce(new.email, ''));
  return new;
end $$;

create function private.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_profiles where id = auth.uid() and status = 'active')
$$;

create function private.is_system_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and exists (select 1 from public.system_admins where user_id = auth.uid())
$$;

-- Holds any current role in the company.
create function private.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_system_admin() or (private.is_active_user() and exists (
    select 1 from public.user_role_assignments
    where user_id = auth.uid() and company_id = p_company and revoked_at is null
      and valid_from <= current_date and (valid_to is null or valid_to >= current_date)
  ))
$$;

-- Departments of the signed-in user's current posts, including sub-departments.
create function private.my_departments(p_company uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with recursive mine as (
    select a.department_id as id
    from public.employee_assignments a
    join public.employees e on e.id = a.employee_id
    where e.user_id = auth.uid() and e.company_id = p_company and e.status <> 'exited'
      and a.effective_from <= current_date and (a.effective_to is null or a.effective_to >= current_date)
    union
    select d.id from public.departments d join mine on d.parent_id = mine.id
  )
  select id from mine
$$;

create function private.my_branches(p_company uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.branch_id
  from public.employee_assignments a
  join public.employees e on e.id = a.employee_id
  where e.user_id = auth.uid() and e.company_id = p_company and e.status <> 'exited'
    and a.effective_from <= current_date and (a.effective_to is null or a.effective_to >= current_date)
$$;

-- The one permission check. Pass what the record belongs to; scopes match against it.
create function private.authorize(
  p_permission text,
  p_company uuid,
  p_branch uuid default null,
  p_department uuid default null,
  p_owner uuid default null
) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_system_admin() or (private.is_active_user() and exists (
    select 1
    from public.user_role_assignments ura
    join public.role_permissions rp on rp.role_id = ura.role_id
    where ura.user_id = auth.uid() and ura.company_id = p_company and ura.revoked_at is null
      and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)
      and rp.permission_key = p_permission
      and (
        rp.scope = 'company'
        or (rp.scope = 'branch' and p_branch in (select private.my_branches(p_company)))
        or (rp.scope = 'department' and p_department in (select private.my_departments(p_company)))
        or (rp.scope = 'own' and p_owner = auth.uid())
      )
  ))
$$;

-- Same check for an employee, whose branch and department come from current posts.
create function private.authorize_employee(p_permission text, p_employee uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.employees e
    left join public.employee_assignments a
      on a.employee_id = e.id and (a.effective_to is null or a.effective_to >= current_date)
    where e.id = p_employee
      and private.authorize(p_permission, e.company_id, a.branch_id, a.department_id, e.user_id)
  )
$$;

-- An employee who leaves loses ERP access with them, unless another company still employs them.
create function private.on_employee_exit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'exited' and old.status <> 'exited' and new.user_id is not null then
    update public.user_role_assignments set revoked_at = now(), revoked_by = auth.uid()
    where user_id = new.user_id and company_id = new.company_id and revoked_at is null;
    if not exists (select 1 from public.employees where user_id = new.user_id and id <> new.id and status <> 'exited')
       and not exists (select 1 from public.system_admins where user_id = new.user_id) then
      update public.user_profiles set status = 'disabled' where id = new.user_id;
    end if;
  end if;
  return new;
end $$;

-- Linking a login to an employee changes what that login can see, so only a System Administrator may do it.
create function private.guard_user_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id and auth.uid() is not null and not private.is_system_admin() then
    raise exception 'Only a System Administrator can link a login to an employee.' using errcode = '42501';
  end if;
  return new;
end $$;

-- Only the first post is added directly; changes are transfers.
create function private.has_assignment(p_employee uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employee_assignments where employee_id = p_employee)
$$;

create function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_row jsonb;
  v_private jsonb;
begin
  v_row := coalesce(v_new, v_old);
  -- Private details are noted as changed, but their values are not copied here.
  if tg_table_name = 'employee_private' then
    select jsonb_object_agg(k, '(private)') into v_private
    from jsonb_object_keys(v_row) as k
    where tg_op <> 'UPDATE' or v_old -> k is distinct from v_new -> k;
    v_old := null;
    v_new := v_private;
  end if;
  insert into public.audit_log (user_id, company_id, table_name, record_id, action, old_values, new_values)
  values (
    auth.uid(),
    case when tg_table_name = 'companies' then (v_row ->> 'id')::uuid else (v_row ->> 'company_id')::uuid end,
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'employee_id', v_row ->> 'branch_id', v_row ->> 'role_id', v_row ->> 'user_id'),
    lower(tg_op),
    v_old,
    v_new
  );
  return null;
end $$;

-- Only signed-in users may use the helpers, and only the ones policies need.

grant usage on schema private to authenticated;

revoke all on private.code_counters from anon, authenticated;

revoke execute on all functions in schema private from public;

grant execute on function
  private.is_active_user(), private.is_system_admin(), private.is_member(uuid), private.my_departments(uuid),
  private.my_branches(uuid), private.authorize(text, uuid, uuid, uuid, uuid), private.authorize_employee(text, uuid)
  to authenticated;

grant execute on function private.touch() to authenticated;

revoke execute on function private.has_assignment(uuid) from public;

grant execute on function private.has_assignment(uuid) to authenticated;
