-- Everything (all numbered files) for a NEW project. Run once. All or nothing.

begin;

set local check_function_bodies = off;

-- ===== 01_setup.sql =====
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

-- ===== 02_audit_log.sql =====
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

-- ===== 03_companies.sql =====
-- Table: companies

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  brand text not null default '',
  sector text not null default '',
  company_type text not null default '',
  taglines text[] not null default '{}',
  website text not null default '',
  currency text not null default 'INR',
  address1 text not null default '',
  address2 text not null default '',
  city text not null default '',
  taluka text not null default '',
  district text not null default '',
  state text not null default '',
  country text not null default 'India',
  pin text not null default '',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.companies for each row execute function private.touch();

create trigger assign_code before insert on public.companies for each row execute function private.assign_code();

alter table public.companies enable row level security;
revoke all on public.companies from anon, authenticated;

grant select, insert, update on public.companies to authenticated;

create policy read on public.companies for select to authenticated using (private.is_member(id));

create policy add on public.companies for insert to authenticated with check (private.is_system_admin());

create policy change on public.companies for update to authenticated
  using (private.authorize('company.update', id)) with check (private.authorize('company.update', id));

create trigger audit after insert or update or delete on public.companies for each row execute function private.audit();

-- ===== 04_company_owners.sql =====
-- Table: company_owners

-- Proprietor, partners or directors.
create table public.company_owners (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  salutation text not null default '',
  name text not null check (btrim(name) <> ''),
  designation text not null default '',
  mobile text not null default '',
  email text not null default '',
  share_pct numeric(5, 2) check (share_pct between 0 and 100),
  profit_pct numeric(5, 2) check (profit_pct between 0 and 100),
  loss_pct numeric(5, 2) check (loss_pct between 0 and 100),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id)
);

create index on public.company_owners (company_id);

create trigger touch before insert or update on public.company_owners for each row execute function private.touch();

create trigger assign_code before insert on public.company_owners for each row execute function private.assign_code();

alter table public.company_owners enable row level security;
revoke all on public.company_owners from anon, authenticated;

grant select, insert, update on public.company_owners to authenticated;

create policy read on public.company_owners for select to authenticated using (private.authorize('company.read', company_id));
create policy add on public.company_owners for insert to authenticated with check (private.authorize('company.update', company_id));
create policy change on public.company_owners for update to authenticated using (private.authorize('company.update', company_id)) with check (private.authorize('company.update', company_id));
create policy remove on public.company_owners for delete to authenticated using (private.authorize('company.update', company_id));

create trigger audit after insert or update or delete on public.company_owners for each row execute function private.audit();

-- ===== 05_company_contacts.sql =====
-- Table: company_contacts

create table public.company_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department text not null default '',
  label text not null default '',
  email text not null default '',
  mobile text not null default '',
  whatsapp text not null default '',
  sort_order int not null default 0
);

create index on public.company_contacts (company_id);

alter table public.company_contacts enable row level security;
revoke all on public.company_contacts from anon, authenticated;

grant select, insert, update, delete on public.company_contacts to authenticated;

create policy read on public.company_contacts for select to authenticated using (private.authorize('company.read', company_id));
create policy add on public.company_contacts for insert to authenticated with check (private.authorize('company.update', company_id));
create policy change on public.company_contacts for update to authenticated using (private.authorize('company.update', company_id)) with check (private.authorize('company.update', company_id));
create policy remove on public.company_contacts for delete to authenticated using (private.authorize('company.update', company_id));

create trigger audit after insert or update or delete on public.company_contacts for each row execute function private.audit();

-- ===== 06_company_social_links.sql =====
-- Table: company_social_links

create table public.company_social_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  platform text not null default '',
  url text not null default ''
);

create index on public.company_social_links (company_id);

alter table public.company_social_links enable row level security;
revoke all on public.company_social_links from anon, authenticated;

grant select, insert, update, delete on public.company_social_links to authenticated;

create policy read on public.company_social_links for select to authenticated using (private.authorize('company.read', company_id));
create policy add on public.company_social_links for insert to authenticated with check (private.authorize('company.update', company_id));
create policy change on public.company_social_links for update to authenticated using (private.authorize('company.update', company_id)) with check (private.authorize('company.update', company_id));
create policy remove on public.company_social_links for delete to authenticated using (private.authorize('company.update', company_id));

create trigger audit after insert or update or delete on public.company_social_links for each row execute function private.audit();

-- ===== 07_branches.sql =====
-- Table: branches

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  telephone text not null default '',
  fax text not null default '',
  address1 text not null default '',
  address2 text not null default '',
  city text not null default '',
  taluka text not null default '',
  district text not null default '',
  state text not null default '',
  country text not null default 'India',
  pin text not null default '',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id)
);

create index on public.branches (company_id);

create trigger touch before insert or update on public.branches for each row execute function private.touch();

create trigger assign_code before insert on public.branches for each row execute function private.assign_code();

alter table public.branches enable row level security;
revoke all on public.branches from anon, authenticated;

grant select, insert, update on public.branches to authenticated;

create policy read on public.branches for select to authenticated using (private.authorize('branch.read', company_id, id));

create policy add on public.branches for insert to authenticated with check (private.authorize('branch.create', company_id));

create policy change on public.branches for update to authenticated
  using (private.authorize('branch.update', company_id, id)) with check (private.authorize('branch.update', company_id, id));

create trigger audit after insert or update or delete on public.branches for each row execute function private.audit();

-- ===== 08_branch_contacts.sql =====
-- Table: branch_contacts

create table public.branch_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  branch_id uuid not null,
  name text not null default '',
  mobile text not null default '',
  whatsapp text not null default '',
  email text not null default '',
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);

create index on public.branch_contacts (branch_id);

alter table public.branch_contacts enable row level security;
revoke all on public.branch_contacts from anon, authenticated;

grant select, insert, update, delete on public.branch_contacts to authenticated;

create policy read on public.branch_contacts for select to authenticated using (private.authorize('branch.read', company_id, branch_id));

create policy add on public.branch_contacts for insert to authenticated with check (private.authorize('branch.update', company_id, branch_id));

create policy change on public.branch_contacts for update to authenticated
  using (private.authorize('branch.update', company_id, branch_id)) with check (private.authorize('branch.update', company_id, branch_id));

create policy remove on public.branch_contacts for delete to authenticated using (private.authorize('branch.update', company_id, branch_id));

create trigger audit after insert or update or delete on public.branch_contacts for each row execute function private.audit();

-- ===== 09_departments.sql =====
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

-- ===== 10_branch_departments.sql =====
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

-- ===== 11_designations.sql =====
-- Table: designations

create table public.designations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  level int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);

create unique index designations_name_key on public.designations (company_id, lower(name)) where archived_at is null;

create trigger touch before insert or update on public.designations for each row execute function private.touch();

alter table public.designations enable row level security;
revoke all on public.designations from anon, authenticated;

grant select, insert, update on public.designations to authenticated;

create policy read on public.designations for select to authenticated using (private.is_member(company_id));

create policy add on public.designations for insert to authenticated with check (private.authorize('designation.manage', company_id));

create policy change on public.designations for update to authenticated
  using (private.authorize('designation.manage', company_id)) with check (private.authorize('designation.manage', company_id));

create trigger audit after insert or update or delete on public.designations for each row execute function private.audit();

-- ===== 12_user_profiles.sql =====
-- Table: user_profiles

create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  email text not null default '',
  status text not null default 'active' check (status in ('active', 'disabled')),
  active_company_id uuid references public.companies (id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.user_profiles for each row execute function private.touch();

create trigger add_profile after insert on auth.users for each row execute function private.add_profile();

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;

grant select on public.user_profiles to authenticated;

grant update (display_name, active_company_id) on public.user_profiles to authenticated;

create policy read on public.user_profiles for select to authenticated using (id = auth.uid() or private.is_system_admin());

create policy change on public.user_profiles for update to authenticated
  using (id = auth.uid() and private.is_active_user())
  with check (id = auth.uid() and (active_company_id is null or private.is_member(active_company_id)));

create function public.set_user_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_system_admin() or p_user = auth.uid() then
    raise exception 'You are not allowed to change this account.' using errcode = '42501';
  end if;
  update public.user_profiles set status = p_status where id = p_user;
end $$;

revoke execute on function public.set_user_status(uuid, text) from public, anon;

grant execute on function public.set_user_status(uuid, text) to authenticated;

create trigger audit after insert or update or delete on public.user_profiles for each row execute function private.audit();

-- ===== 13_system_admins.sql =====
-- Table: system_admins

-- Filled only from the Supabase SQL editor, never from the application.
create table public.system_admins (
  user_id uuid primary key references public.user_profiles (id)
);

alter table public.system_admins enable row level security;
revoke all on public.system_admins from anon, authenticated;

grant select on public.system_admins to authenticated;

create policy read on public.system_admins for select to authenticated using (user_id = auth.uid() or private.is_system_admin());

create trigger audit after insert or update or delete on public.system_admins for each row execute function private.audit();

-- ===== 14_employees.sql =====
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

-- ===== 15_employee_private.sql =====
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

-- ===== 16_employee_assignments.sql =====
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

-- ===== 17_permissions.sql =====
-- Table: permissions

create table public.permissions (
  key text primary key, -- e.g. employee.read
  description text not null
);

alter table public.permissions enable row level security;
revoke all on public.permissions from anon, authenticated;

grant select on public.permissions to authenticated;

create policy read on public.permissions for select to authenticated using (private.is_active_user());

insert into public.permissions (key, description) values
  ('company.read', 'View company profile'),
  ('company.update', 'Edit company profile'),
  ('branch.read', 'View branches'),
  ('branch.create', 'Add branches'),
  ('branch.update', 'Edit branches'),
  ('department.manage', 'Add and edit departments'),
  ('designation.manage', 'Add and edit designations'),
  ('employee.read', 'View employees'),
  ('employee.create', 'Add employees'),
  ('employee.update', 'Edit and transfer employees'),
  ('employee_private.read', 'View private employee details'),
  ('employee_private.update', 'Edit private employee details'),
  ('role.assign', 'Give and remove roles'),
  ('audit.read', 'View activity history');

-- ===== 18_roles.sql =====
-- Table: roles

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  description text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.roles for each row execute function private.touch();

alter table public.roles enable row level security;
revoke all on public.roles from anon, authenticated;

grant select, insert, update, delete on public.roles to authenticated;

create policy read on public.roles for select to authenticated using (private.is_active_user());

create policy add on public.roles for insert to authenticated with check (private.is_system_admin());

create policy change on public.roles for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

create policy remove on public.roles for delete to authenticated using (private.is_system_admin());

insert into public.roles (name, description) values
  ('ERP Administrator', 'Full access within a company'),
  ('Management', 'Views the whole company'),
  ('HR Officer', 'Manages employees'),
  ('Department Manager', 'Views their own department'),
  ('Department Employee', 'Views their own record');

create trigger audit after insert or update or delete on public.roles for each row execute function private.audit();

-- ===== 19_role_permissions.sql =====
-- Table: role_permissions

create type public.access_scope as enum ('own', 'department', 'branch', 'company');

create table public.role_permissions (
  role_id uuid not null references public.roles (id) on delete cascade,
  permission_key text not null references public.permissions (key),
  scope public.access_scope not null default 'company',
  primary key (role_id, permission_key)
);

alter table public.role_permissions enable row level security;
revoke all on public.role_permissions from anon, authenticated;

grant select, insert, update, delete on public.role_permissions to authenticated;

create policy read on public.role_permissions for select to authenticated using (private.is_active_user());

create policy add on public.role_permissions for insert to authenticated with check (private.is_system_admin());

create policy change on public.role_permissions for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

create policy remove on public.role_permissions for delete to authenticated using (private.is_system_admin());

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company' from public.roles r cross join public.permissions p where r.name = 'ERP Administrator';

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.permission_key, g.scope::public.access_scope
from (values
  ('Management', 'company.read', 'company'),
  ('Management', 'branch.read', 'company'),
  ('Management', 'employee.read', 'company'),
  ('Management', 'audit.read', 'company'),
  ('HR Officer', 'company.read', 'company'),
  ('HR Officer', 'branch.read', 'company'),
  ('HR Officer', 'designation.manage', 'company'),
  ('HR Officer', 'employee.read', 'company'),
  ('HR Officer', 'employee.create', 'company'),
  ('HR Officer', 'employee.update', 'company'),
  ('HR Officer', 'employee_private.read', 'company'),
  ('HR Officer', 'employee_private.update', 'company'),
  ('Department Manager', 'company.read', 'company'),
  ('Department Manager', 'branch.read', 'company'),
  ('Department Manager', 'employee.read', 'department'),
  ('Department Employee', 'branch.read', 'branch'),
  ('Department Employee', 'employee.read', 'own')
) as g (role_name, permission_key, scope)
join public.roles r on r.name = g.role_name;

create trigger audit after insert or update or delete on public.role_permissions for each row execute function private.audit();

-- ===== 20_user_role_assignments.sql =====
-- Table: user_role_assignments

-- Roles are revoked, never deleted, so the history stays.
create table public.user_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles (id),
  role_id uuid not null references public.roles (id),
  company_id uuid not null references public.companies (id),
  valid_from date not null default current_date,
  valid_to date,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_by uuid,
  revoked_at timestamptz,
  check (valid_to is null or valid_to >= valid_from)
);

create unique index one_live_role on public.user_role_assignments (user_id, role_id, company_id) where revoked_at is null;

create index on public.user_role_assignments (user_id, company_id);

alter table public.user_role_assignments enable row level security;
revoke all on public.user_role_assignments from anon, authenticated;

grant select on public.user_role_assignments to authenticated;

create policy read on public.user_role_assignments for select to authenticated
  using (user_id = auth.uid() or private.authorize('role.assign', company_id));

-- Nobody can grant themselves anything, or grant more than they hold.
create function public.grant_role(p_user uuid, p_role uuid, p_company uuid, p_valid_to date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_user = auth.uid() then
    raise exception 'You cannot change your own roles.' using errcode = '42501';
  end if;
  if not private.is_system_admin() and (
    not private.authorize('role.assign', p_company)
    or exists (
      select 1 from public.role_permissions wanted
      where wanted.role_id = p_role and not exists (
        select 1
        from public.user_role_assignments ura
        join public.role_permissions held on held.role_id = ura.role_id
        where ura.user_id = auth.uid() and ura.company_id = p_company and ura.revoked_at is null
          and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)
          and held.permission_key = wanted.permission_key
          and (held.scope = 'company' or held.scope = wanted.scope)
      )
    )
  ) then
    raise exception 'You are not allowed to grant this role.' using errcode = '42501';
  end if;

  insert into public.user_role_assignments (user_id, role_id, company_id, valid_to, granted_by)
  values (p_user, p_role, p_company, p_valid_to, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.revoke_role(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.user_role_assignments;
begin
  select * into v from public.user_role_assignments where id = p_assignment and revoked_at is null;
  if v.id is null or v.user_id = auth.uid() or not private.authorize('role.assign', v.company_id) then
    raise exception 'You are not allowed to remove this role.' using errcode = '42501';
  end if;
  update public.user_role_assignments set revoked_at = now(), revoked_by = auth.uid() where id = p_assignment;
end $$;

revoke execute on function public.grant_role(uuid, uuid, uuid, date) from public, anon;

revoke execute on function public.revoke_role(uuid) from public, anon;

grant execute on function public.grant_role(uuid, uuid, uuid, date) to authenticated;

grant execute on function public.revoke_role(uuid) to authenticated;

create trigger audit after insert or update or delete on public.user_role_assignments for each row execute function private.audit();

-- ===== 21_dropdown_items.sql =====
-- Table: dropdown_items

create table public.dropdown_items (
  id uuid primary key default gen_random_uuid(),
  list_key text not null check (list_key in ('documentTypes', 'companyTypes', 'salutations')),
  label text not null check (btrim(label) <> ''),
  active boolean not null default true,
  is_identity boolean not null default false,
  sort_order int not null default 0
);

create unique index on public.dropdown_items (list_key, lower(label));

alter table public.dropdown_items enable row level security;
revoke all on public.dropdown_items from anon, authenticated;

grant select, insert, update, delete on public.dropdown_items to authenticated;

create policy read on public.dropdown_items for select to authenticated using (private.is_active_user());

create policy add on public.dropdown_items for insert to authenticated with check (private.is_system_admin());

create policy change on public.dropdown_items for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

create policy remove on public.dropdown_items for delete to authenticated using (private.is_system_admin());

insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select 'documentTypes', label, ord, label in ('Aadhar', 'PAN Card', 'Bank Passbook')
from unnest(array['Aadhar', 'Bank Passbook', 'Firm Document', 'GST No Certificate', 'IEC Number Certificate', 'MSME Certificate',
  'PAN Card', 'TAN Number', 'TIN No Certificate', 'Rent Agreement', 'Tagline Registration', 'Trademark Certificate'])
  with ordinality as t (label, ord)
union all
select 'companyTypes', label, ord, false
from unnest(array['Proprietorship', 'Partnership', 'LLP', 'Private Limited']) with ordinality as t (label, ord)
union all
select 'salutations', label, ord, false
from unnest(array['Mr.', 'Mrs.', 'Ms.']) with ordinality as t (label, ord);

create trigger audit after insert or update or delete on public.dropdown_items for each row execute function private.audit();

-- ===== 22_app_settings.sql =====
-- Table: app_settings

create table public.app_settings (
  id boolean primary key default true check (id), -- a single row
  financial_year_start date not null
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

grant select, update on public.app_settings to authenticated;

create policy read on public.app_settings for select to authenticated using (private.is_active_user());

create policy change on public.app_settings for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

insert into public.app_settings (financial_year_start)
values (make_date(extract(year from current_date - interval '3 months')::int, 4, 1));

create trigger audit after insert or update or delete on public.app_settings for each row execute function private.audit();

-- ===== 23_setup_part2.sql =====
-- Shared helpers for master data, documents, tasks and approvals. Run before files 24 onwards.
set check_function_bodies = off;

-- For records shared by all companies: holding the permission in any company is enough.
create function private.has_anywhere(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_system_admin() or (private.is_active_user() and exists (
    select 1 from public.user_role_assignments ura
    join public.role_permissions rp on rp.role_id = ura.role_id
    where ura.user_id = auth.uid() and rp.permission_key = p_permission and ura.revoked_at is null
      and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)
  ))
$$;

create function private.user_in_company(p_user uuid, p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_profiles p where p.id = p_user and p.status = 'active' and (
    exists (select 1 from public.system_admins s where s.user_id = p_user)
    or exists (select 1 from public.user_role_assignments u where u.user_id = p_user and u.company_id = p_company and u.revoked_at is null
               and u.valid_from <= current_date and (u.valid_to is null or u.valid_to >= current_date))))
$$;

create function private.notify(p_user uuid, p_company uuid, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, company_id, title, link)
  select p_user, p_company, p_title, p_link where p_user is not null and p_user is distinct from auth.uid()
$$;

-- Columns named in the trigger keep the value they were created with.
create function private.keep_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin
  new := jsonb_populate_record(new, (select jsonb_object_agg(k, to_jsonb(old) -> k) from unnest(tg_argv) as k));
  return new;
end $$;

create function private.master_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code(tg_table_name, tg_argv[0] || '-', 4);
  return new;
end $$;

revoke execute on function private.has_anywhere(text), private.user_in_company(uuid, uuid),
  private.notify(uuid, uuid, text, text), private.master_code(), private.keep_fixed() from public;
grant execute on function private.has_anywhere(text), private.user_in_company(uuid, uuid) to authenticated;

insert into public.permissions (key, description) values
  ('master.read', 'View master data'),
  ('master.manage', 'Add and edit master data'),
  ('document.read', 'View documents'),
  ('document.upload', 'Add documents and versions'),
  ('document.confidential', 'View confidential documents'),
  ('task.create', 'Create tasks'),
  ('task.read', 'View other people''s tasks'),
  ('workflow.manage', 'Set up approval workflows');

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company' from public.roles r cross join public.permissions p
where r.name = 'ERP Administrator' and not exists (select 1 from public.role_permissions x where x.role_id = r.id and x.permission_key = p.key);

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.permission_key, g.scope::public.access_scope
from (values
  ('Management', 'master.read', 'company'),
  ('Management', 'document.read', 'company'),
  ('Management', 'task.read', 'company'),
  ('Management', 'task.create', 'company'),
  ('HR Officer', 'master.read', 'company'),
  ('HR Officer', 'document.read', 'company'),
  ('HR Officer', 'document.upload', 'company'),
  ('HR Officer', 'document.confidential', 'company'),
  ('HR Officer', 'task.create', 'company'),
  ('Department Manager', 'master.read', 'company'),
  ('Department Manager', 'document.read', 'department'),
  ('Department Manager', 'document.upload', 'department'),
  ('Department Manager', 'task.read', 'department'),
  ('Department Manager', 'task.create', 'company'),
  ('Department Employee', 'master.read', 'company'),
  ('Department Employee', 'document.read', 'department'),
  ('Department Employee', 'task.create', 'company')
) as g (role_name, permission_key, scope)
join public.roles r on r.name = g.role_name;

-- ===== 24_countries.sql =====
-- Table: countries (shared by all companies)

create table public.countries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  iso_code text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.countries (lower(name));

create trigger touch before insert or update on public.countries for each row execute function private.touch();

alter table public.countries enable row level security;
revoke all on public.countries from anon, authenticated;
grant select, insert, update on public.countries to authenticated;

create policy read on public.countries for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.countries for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.countries for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.countries (name, iso_code) values ('India', 'IN'), ('United Arab Emirates', 'AE'), ('United States', 'US'), ('Kenya', 'KE'), ('Nepal', 'NP');

create trigger audit after insert or update or delete on public.countries for each row execute function private.audit();

-- ===== 25_states.sql =====
-- Table: states (shared by all companies)

create table public.states (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null references public.countries (id),
  name text not null check (btrim(name) <> ''),
  gst_code text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.states (country_id, lower(name));

create trigger touch before insert or update on public.states for each row execute function private.touch();

alter table public.states enable row level security;
revoke all on public.states from anon, authenticated;
grant select, insert, update on public.states to authenticated;

create policy read on public.states for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.states for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.states for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.states (country_id, name, gst_code)
select c.id, s.name, s.gst from public.countries c, (values
  ('Andhra Pradesh','37'),('Arunachal Pradesh','12'),('Assam','18'),('Bihar','10'),('Chhattisgarh','22'),('Goa','30'),('Gujarat','24'),
  ('Haryana','06'),('Himachal Pradesh','02'),('Jharkhand','20'),('Karnataka','29'),('Kerala','32'),('Madhya Pradesh','23'),
  ('Maharashtra','27'),('Manipur','14'),('Meghalaya','17'),('Mizoram','15'),('Nagaland','13'),('Odisha','21'),('Punjab','03'),
  ('Rajasthan','08'),('Sikkim','11'),('Tamil Nadu','33'),('Telangana','36'),('Tripura','16'),('Uttar Pradesh','09'),
  ('Uttarakhand','05'),('West Bengal','19'),('Delhi','07')) as s (name, gst)
where c.name = 'India';

create trigger audit after insert or update or delete on public.states for each row execute function private.audit();

-- ===== 26_currencies.sql =====
-- Table: currencies (shared by all companies)

create table public.currencies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  symbol text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.currencies for each row execute function private.touch();

alter table public.currencies enable row level security;
revoke all on public.currencies from anon, authenticated;
grant select, insert, update on public.currencies to authenticated;

create policy read on public.currencies for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.currencies for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.currencies for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.currencies (code, name, symbol) values ('INR', 'Indian Rupee', '₹'), ('USD', 'US Dollar', '$'), ('EUR', 'Euro', '€'), ('AED', 'UAE Dirham', 'AED');

create trigger audit after insert or update or delete on public.currencies for each row execute function private.audit();

-- ===== 27_tax_codes.sql =====
-- Table: tax_codes (shared by all companies)

create table public.tax_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null check (btrim(name) <> ''),
  rate numeric(5, 2) not null default 0 check (rate between 0 and 100),
  effective_from date not null default current_date,
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.tax_codes (lower(code), effective_from);

create trigger touch before insert or update on public.tax_codes for each row execute function private.touch();

alter table public.tax_codes enable row level security;
revoke all on public.tax_codes from anon, authenticated;
grant select, insert, update on public.tax_codes to authenticated;

create policy read on public.tax_codes for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.tax_codes for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.tax_codes for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.tax_codes for each row execute function private.audit();

-- ===== 28_units.sql =====
-- Table: units (shared by all companies)

create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.units (lower(code));

create trigger touch before insert or update on public.units for each row execute function private.touch();

alter table public.units enable row level security;
revoke all on public.units from anon, authenticated;
grant select, insert, update on public.units to authenticated;

create policy read on public.units for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.units for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.units for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.units (code, name) values ('NOS', 'Numbers'), ('KG', 'Kilogram'), ('MT', 'Metric tonne'), ('MTR', 'Metre'), ('LTR', 'Litre'), ('SET', 'Set'), ('BOX', 'Box');

create trigger audit after insert or update or delete on public.units for each row execute function private.audit();

-- ===== 29_unit_conversions.sql =====
-- Table: unit_conversions (shared by all companies)

create table public.unit_conversions (
  id uuid primary key default gen_random_uuid(),
  from_unit_id uuid not null references public.units (id),
  to_unit_id uuid not null references public.units (id),
  factor numeric(18, 6) not null check (factor > 0),
  unique (from_unit_id, to_unit_id),
  check (from_unit_id <> to_unit_id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.unit_conversions for each row execute function private.touch();

alter table public.unit_conversions enable row level security;
revoke all on public.unit_conversions from anon, authenticated;
grant select, insert, update on public.unit_conversions to authenticated;

create policy read on public.unit_conversions for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.unit_conversions for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.unit_conversions for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.unit_conversions for each row execute function private.audit();

-- ===== 30_item_categories.sql =====
-- Table: item_categories (shared by all companies)

create table public.item_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  item_type text not null default 'product' check (item_type in ('product', 'raw_material', 'packing_material', 'consumable')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.item_categories (item_type, lower(name));

create trigger touch before insert or update on public.item_categories for each row execute function private.touch();

alter table public.item_categories enable row level security;
revoke all on public.item_categories from anon, authenticated;
grant select, insert, update on public.item_categories to authenticated;

create policy read on public.item_categories for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.item_categories for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.item_categories for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.item_categories for each row execute function private.audit();

-- ===== 31_items.sql =====
-- Table: items (shared by all companies)

create table public.items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  item_type text not null default 'product' check (item_type in ('product', 'raw_material', 'packing_material', 'consumable')),
  category_id uuid references public.item_categories (id),
  unit_id uuid references public.units (id),
  tax_code_id uuid references public.tax_codes (id),
  description text not null default '',
  tracking text not null default 'none' check (tracking in ('none', 'batch', 'serial')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.items (lower(name));

create trigger master_code before insert on public.items for each row execute function private.master_code('ITM');

create trigger touch before insert or update on public.items for each row execute function private.touch();

alter table public.items enable row level security;
revoke all on public.items from anon, authenticated;
grant select, insert, update on public.items to authenticated;

create policy read on public.items for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.items for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.items for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.items for each row execute function private.audit();

-- ===== 32_customers.sql =====
-- Table: customers (shared by all companies)

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  category text not null default '',
  gstin text not null default '',
  pan text not null default '',
  email text not null default '',
  phone text not null default '',
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  city text not null default '',
  address text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.customers (lower(name), lower(city));

create unique index on public.customers (upper(gstin)) where gstin <> '';

create trigger master_code before insert on public.customers for each row execute function private.master_code('CUS');

create trigger touch before insert or update on public.customers for each row execute function private.touch();

alter table public.customers enable row level security;
revoke all on public.customers from anon, authenticated;
grant select, insert, update on public.customers to authenticated;

create policy read on public.customers for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customers for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customers for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customers for each row execute function private.audit();

-- ===== 33_customer_contacts.sql =====
-- Table: customer_contacts

create table public.customer_contacts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  name text not null check (btrim(name) <> ''),
  designation text not null default '',
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.customer_contacts (customer_id);

create trigger touch before insert or update on public.customer_contacts for each row execute function private.touch();

alter table public.customer_contacts enable row level security;
revoke all on public.customer_contacts from anon, authenticated;
grant select, insert, update, delete on public.customer_contacts to authenticated;

create policy read on public.customer_contacts for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customer_contacts for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customer_contacts for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.customer_contacts for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customer_contacts for each row execute function private.audit();

-- ===== 34_customer_addresses.sql =====
-- Table: customer_addresses

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  label text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default '',
  country text not null default '',
  pin text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.customer_addresses (customer_id);

create trigger touch before insert or update on public.customer_addresses for each row execute function private.touch();

alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from anon, authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;

create policy read on public.customer_addresses for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customer_addresses for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customer_addresses for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.customer_addresses for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customer_addresses for each row execute function private.audit();

-- ===== 35_vendors.sql =====
-- Table: vendors (shared by all companies)

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  category text not null default '',
  gstin text not null default '',
  pan text not null default '',
  email text not null default '',
  phone text not null default '',
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  city text not null default '',
  address text not null default '',
  payment_terms text not null default '',
  qualification text not null default 'pending' check (qualification in ('pending', 'approved', 'rejected')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.vendors (lower(name), lower(city));

create unique index on public.vendors (upper(gstin)) where gstin <> '';

create trigger master_code before insert on public.vendors for each row execute function private.master_code('VEN');

create trigger touch before insert or update on public.vendors for each row execute function private.touch();

alter table public.vendors enable row level security;
revoke all on public.vendors from anon, authenticated;
grant select, insert, update on public.vendors to authenticated;

create policy read on public.vendors for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendors for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendors for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendors for each row execute function private.audit();

-- ===== 36_vendor_contacts.sql =====
-- Table: vendor_contacts

create table public.vendor_contacts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  name text not null check (btrim(name) <> ''),
  designation text not null default '',
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.vendor_contacts (vendor_id);

create trigger touch before insert or update on public.vendor_contacts for each row execute function private.touch();

alter table public.vendor_contacts enable row level security;
revoke all on public.vendor_contacts from anon, authenticated;
grant select, insert, update, delete on public.vendor_contacts to authenticated;

create policy read on public.vendor_contacts for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendor_contacts for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendor_contacts for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.vendor_contacts for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendor_contacts for each row execute function private.audit();

-- ===== 37_vendor_addresses.sql =====
-- Table: vendor_addresses

create table public.vendor_addresses (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  label text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default '',
  country text not null default '',
  pin text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.vendor_addresses (vendor_id);

create trigger touch before insert or update on public.vendor_addresses for each row execute function private.touch();

alter table public.vendor_addresses enable row level security;
revoke all on public.vendor_addresses from anon, authenticated;
grant select, insert, update, delete on public.vendor_addresses to authenticated;

create policy read on public.vendor_addresses for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendor_addresses for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendor_addresses for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.vendor_addresses for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendor_addresses for each row execute function private.audit();

-- ===== 38_transporters.sql =====
-- Table: transporters (shared by all companies)

create table public.transporters (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  gstin text not null default '',
  contact_person text not null default '',
  phone text not null default '',
  email text not null default '',
  city text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.transporters (lower(name));

create trigger master_code before insert on public.transporters for each row execute function private.master_code('TRN');

create trigger touch before insert or update on public.transporters for each row execute function private.touch();

alter table public.transporters enable row level security;
revoke all on public.transporters from anon, authenticated;
grant select, insert, update on public.transporters to authenticated;

create policy read on public.transporters for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.transporters for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.transporters for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.transporters for each row execute function private.audit();

-- ===== 39_warehouses.sql =====
-- Table: warehouses (each belongs to a company)

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  branch_id uuid,
  code text not null,
  name text not null check (btrim(name) <> ''),
  address text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);

create unique index on public.warehouses (company_id, lower(code));

create trigger touch before insert or update on public.warehouses for each row execute function private.touch();

create trigger keep_fixed before update on public.warehouses for each row execute function private.keep_fixed('company_id');

alter table public.warehouses enable row level security;
revoke all on public.warehouses from anon, authenticated;
grant select, insert, update on public.warehouses to authenticated;

create policy read on public.warehouses for select to authenticated using (private.is_member(company_id));
create policy add on public.warehouses for insert to authenticated with check (private.authorize('master.manage', company_id));
create policy change on public.warehouses for update to authenticated using (private.authorize('master.manage', company_id)) with check (private.authorize('master.manage', company_id));

create trigger audit after insert or update or delete on public.warehouses for each row execute function private.audit();

-- ===== 40_storage_locations.sql =====
-- Table: storage_locations

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  warehouse_id uuid not null,
  code text not null,
  rack text not null default '',
  bin text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);

create unique index on public.storage_locations (warehouse_id, lower(code));

create trigger touch before insert or update on public.storage_locations for each row execute function private.touch();

alter table public.storage_locations enable row level security;
revoke all on public.storage_locations from anon, authenticated;
grant select, insert, update on public.storage_locations to authenticated;

create policy read on public.storage_locations for select to authenticated using (private.is_member(company_id));
create policy add on public.storage_locations for insert to authenticated with check (private.authorize('master.manage', company_id));
create policy change on public.storage_locations for update to authenticated using (private.authorize('master.manage', company_id)) with check (private.authorize('master.manage', company_id));

create trigger audit after insert or update or delete on public.storage_locations for each row execute function private.audit();

-- ===== 41_documents.sql =====
-- Table: documents (the record; the files are in document_versions)
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  title text not null check (btrim(title) <> ''),
  category text not null default '',
  number text not null default '',
  department_id uuid,
  entity_type text not null default 'company' check (entity_type in ('company', 'branch', 'employee', 'customer', 'vendor')),
  entity_id uuid,
  confidentiality text not null default 'internal' check (confidentiality in ('internal', 'confidential')),
  expiry_date date,
  owner_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.documents (company_id);
create index on public.documents (entity_type, entity_id);

create function private.document_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('document:' || new.company_id, 'DOC-', 4);
  new.owner_id := auth.uid();
  return new;
end $$;
revoke execute on function private.document_code() from public;
create trigger document_code before insert on public.documents for each row execute function private.document_code();
create trigger touch before insert or update on public.documents for each row execute function private.touch();
create trigger keep_fixed before update on public.documents for each row execute function private.keep_fixed('company_id', 'code', 'owner_id', 'entity_type', 'entity_id');

-- Who may see a document: confidential ones need their own permission. People always see their own papers.
create function private.document_visible(p_company uuid, p_department uuid, p_confidentiality text, p_owner uuid, p_entity_type text, p_entity uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and (
    p_owner = auth.uid()
    or (p_entity_type = 'employee' and exists (select 1 from public.employees e where e.id = p_entity and e.user_id = auth.uid()))
    or (private.authorize('document.read', p_company, null, p_department)
        and (p_confidentiality = 'internal' or private.authorize('document.confidential', p_company)))
  )
$$;
create function private.document_writable(p_company uuid, p_department uuid, p_confidentiality text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('document.upload', p_company, null, p_department)
     and (p_confidentiality = 'internal' or private.authorize('document.confidential', p_company))
$$;
revoke execute on function private.document_visible(uuid, uuid, text, uuid, text, uuid), private.document_writable(uuid, uuid, text) from public;
grant execute on function private.document_visible(uuid, uuid, text, uuid, text, uuid), private.document_writable(uuid, uuid, text) to authenticated;

alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, insert, update on public.documents to authenticated;
create policy read on public.documents for select to authenticated
  using (private.document_visible(company_id, department_id, confidentiality, owner_id, entity_type, entity_id));
create policy add on public.documents for insert to authenticated
  with check (private.document_writable(company_id, department_id, confidentiality));
create policy change on public.documents for update to authenticated
  using (private.document_writable(company_id, department_id, confidentiality))
  with check (private.document_writable(company_id, department_id, confidentiality));

create trigger audit after insert or update or delete on public.documents for each row execute function private.audit();

-- ===== 42_document_versions.sql =====
-- Table: document_versions (never changed or removed), with the private file bucket
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id),
  company_id uuid not null,
  version_no int not null,
  storage_path text not null unique,
  file_name text not null,
  mime text not null default '',
  size int not null default 0 check (size between 0 and 5242880),
  note text not null default '',
  uploaded_by uuid,
  uploaded_at timestamptz not null default now(),
  unique (document_id, version_no)
);

create function public.add_document_version(p_document uuid, p_path text, p_file_name text, p_mime text, p_size int, p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.documents; v_id uuid;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.document_writable(d.company_id, d.department_id, d.confidentiality) then
    raise exception 'You are not allowed to add to this document.' using errcode = '42501';
  end if;
  if p_path not like d.company_id || '/' || d.id || '/%' then
    raise exception 'The file is not stored with this document.';
  end if;
  insert into public.document_versions (document_id, company_id, version_no, storage_path, file_name, mime, size, note, uploaded_by)
  values (d.id, d.company_id, coalesce((select max(version_no) from public.document_versions where document_id = d.id), 0) + 1,
          p_path, p_file_name, coalesce(p_mime, ''), p_size, coalesce(p_note, ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.add_document_version(uuid, text, text, text, int, text) from public, anon;
grant execute on function public.add_document_version(uuid, text, text, text, int, text) to authenticated;

alter table public.document_versions enable row level security;
revoke all on public.document_versions from anon, authenticated;
grant select on public.document_versions to authenticated;
-- Visible exactly when the document is.
create policy read on public.document_versions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array[
  'application/pdf', 'image/jpeg', 'image/png', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

-- Paths are company/document/file. No update or delete rules, so files are never overwritten.
create function private.can_store(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.documents d
    where d.id::text = split_part(p_path, '/', 2) and d.company_id::text = split_part(p_path, '/', 1)
      and private.document_writable(d.company_id, d.department_id, d.confidentiality))
$$;
revoke execute on function private.can_store(text) from public;
grant execute on function private.can_store(text) to authenticated;

create policy ganga_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and exists (select 1 from public.document_versions v where v.storage_path = objects.name));
create policy ganga_documents_add on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and private.can_store(objects.name));

create trigger audit after insert or update or delete on public.document_versions for each row execute function private.audit();

-- ===== 43_document_access_events.sql =====
-- Table: document_access_events (who opened what)
create table public.document_access_events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id),
  company_id uuid not null,
  user_id uuid not null,
  action text not null check (action in ('view', 'download')),
  at timestamptz not null default now()
);

create function public.log_document_access(p_document uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or not private.document_visible(d.company_id, d.department_id, d.confidentiality, d.owner_id, d.entity_type, d.entity_id) then
    raise exception 'You are not allowed to open this document.' using errcode = '42501';
  end if;
  insert into public.document_access_events (document_id, company_id, user_id, action) values (d.id, d.company_id, auth.uid(), p_action);
end $$;
revoke execute on function public.log_document_access(uuid, text) from public, anon;
grant execute on function public.log_document_access(uuid, text) to authenticated;

alter table public.document_access_events enable row level security;
revoke all on public.document_access_events from anon, authenticated;
grant select on public.document_access_events to authenticated;
create policy read on public.document_access_events for select to authenticated using (private.authorize('audit.read', company_id));

-- ===== 44_notifications.sql =====
-- Table: notifications (written by the database, read by their owner)
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  company_id uuid references public.companies (id),
  title text not null,
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, read_at);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy read on public.notifications for select to authenticated using (user_id = auth.uid() and private.is_active_user());
create policy change on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== 45_tasks.sql =====
-- Table: tasks
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department_id uuid,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'blocked', 'completed', 'cancelled')),
  due_date date,
  assigned_to uuid references public.user_profiles (id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.tasks (company_id, status);
create index on public.tasks (assigned_to);

create function private.on_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not private.user_in_company(new.assigned_to, new.company_id) then
    raise exception 'That person has no access to this company.';
  end if;
  new.completed_at := case when new.status = 'completed' then coalesce(new.completed_at, now()) end;
  if tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to then
    perform private.notify(new.assigned_to, new.company_id, 'Task assigned: ' || new.title, '/tasks?id=' || new.id);
  elsif new.status is distinct from old.status then
    perform private.notify(new.created_by, new.company_id, 'Task ' || replace(new.status, '_', ' ') || ': ' || new.title, '/tasks?id=' || new.id);
  end if;
  return new;
end $$;
revoke execute on function private.on_task() from public;
create trigger touch before insert or update on public.tasks for each row execute function private.touch();
create trigger keep_fixed before update on public.tasks for each row execute function private.keep_fixed('company_id');
create trigger zz_on_task before insert or update on public.tasks for each row execute function private.on_task();

alter table public.tasks enable row level security;
revoke all on public.tasks from anon, authenticated;
grant select, insert, update on public.tasks to authenticated;
create policy read on public.tasks for select to authenticated using (
  private.is_member(company_id) and (created_by = auth.uid() or assigned_to = auth.uid() or private.authorize('task.read', company_id, null, department_id)));
create policy add on public.tasks for insert to authenticated with check (private.authorize('task.create', company_id));
create policy change on public.tasks for update to authenticated
  using (private.is_member(company_id) and (created_by = auth.uid() or assigned_to = auth.uid() or private.is_system_admin()))
  with check (private.is_member(company_id));

create trigger audit after insert or update or delete on public.tasks for each row execute function private.audit();

-- ===== 46_task_comments.sql =====
-- Table: task_comments
create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  company_id uuid not null,
  body text not null check (btrim(body) <> ''),
  author_name text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index on public.task_comments (task_id);

create function private.on_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.company_id := (select company_id from public.tasks where id = new.task_id);
  new.author_name := coalesce((select display_name from public.user_profiles where id = auth.uid()), '');
  return new;
end $$;
revoke execute on function private.on_comment() from public;
create trigger on_comment before insert on public.task_comments for each row execute function private.on_comment();

alter table public.task_comments enable row level security;
revoke all on public.task_comments from anon, authenticated;
grant select, insert on public.task_comments to authenticated;
create policy read on public.task_comments for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy add on public.task_comments for insert to authenticated with check (exists (select 1 from public.tasks t where t.id = task_id));

-- ===== 47_workflows.sql =====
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

-- ===== 48_workflow_steps.sql =====
-- Table: workflow_steps (steps run one after another)
create table public.workflow_steps (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null,
  company_id uuid not null,
  step_no int not null check (step_no > 0),
  name text not null check (btrim(name) <> ''),
  approver_type text not null check (approver_type in ('role', 'user', 'manager')),
  role_id uuid references public.roles (id),
  user_id uuid references public.user_profiles (id),
  min_amount numeric(14, 2), -- the step applies only from this amount upwards
  unique (workflow_id, step_no),
  check ((approver_type = 'role' and role_id is not null) or (approver_type = 'user' and user_id is not null) or approver_type = 'manager'),
  foreign key (workflow_id, company_id) references public.workflows (id, company_id)
);
alter table public.workflow_steps enable row level security;
revoke all on public.workflow_steps from anon, authenticated;
grant select, insert, update, delete on public.workflow_steps to authenticated;
create policy read on public.workflow_steps for select to authenticated using (private.is_member(company_id));
create policy add on public.workflow_steps for insert to authenticated with check (private.authorize('workflow.manage', company_id));
create policy change on public.workflow_steps for update to authenticated using (private.authorize('workflow.manage', company_id)) with check (private.authorize('workflow.manage', company_id));
create policy remove on public.workflow_steps for delete to authenticated using (private.authorize('workflow.manage', company_id));
create trigger audit after insert or update or delete on public.workflow_steps for each row execute function private.audit();

-- ===== 49_workflow_instances.sql =====
-- Table: workflow_instances (one request going through a route)
create table public.workflow_instances (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  workflow_id uuid not null references public.workflows (id),
  workflow_name text not null,
  title text not null check (btrim(title) <> ''),
  details text not null default '',
  amount numeric(14, 2),
  status text not null default 'pending' check (status in ('pending', 'returned', 'approved', 'rejected', 'cancelled')),
  current_step int not null default 1,
  requested_by uuid not null,
  requested_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.workflow_instances (company_id, status);

-- ===== 50_workflow_instance_steps.sql =====
-- Table: workflow_instance_steps (a copy of the route when the request was made, so later edits do not change it)
create table public.workflow_instance_steps (
  instance_id uuid not null references public.workflow_instances (id),
  company_id uuid not null,
  step_no int not null check (step_no > 0),
  name text not null check (btrim(name) <> ''),
  approver_type text not null check (approver_type in ('role', 'user', 'manager')),
  role_id uuid references public.roles (id),
  user_id uuid references public.user_profiles (id),
  primary key (instance_id, step_no)
);

-- ===== 51_approval_actions.sql =====
-- Table: approval_actions (history, never edited), with the approval functions
create table public.approval_actions (
  id bigint generated always as identity primary key,
  instance_id uuid not null references public.workflow_instances (id),
  company_id uuid not null,
  step_no int not null,
  action text not null check (action in ('submitted', 'approved', 'rejected', 'returned', 'resubmitted', 'cancelled')),
  comment text not null default '',
  user_id uuid not null,
  user_name text not null default '',
  at timestamptz not null default now()
);
create index on public.approval_actions (instance_id);

-- Is this person an approver of this step? The requester never approves their own request.
create function private.approves(p_instance uuid, p_step int, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workflow_instances i
    join public.workflow_instance_steps s on s.instance_id = i.id and s.step_no = p_step
    where i.id = p_instance and i.requested_by <> p_user and private.user_in_company(p_user, i.company_id) and (
      (s.approver_type = 'user' and s.user_id = p_user)
      or (s.approver_type = 'role' and exists (
            select 1 from public.user_role_assignments u where u.user_id = p_user and u.role_id = s.role_id and u.company_id = i.company_id
              and u.revoked_at is null and u.valid_from <= current_date and (u.valid_to is null or u.valid_to >= current_date)))
      or (s.approver_type = 'manager' and exists (
            select 1 from public.employees me
            join public.employee_assignments a on a.employee_id = me.id and a.is_primary and a.effective_to is null
            join public.employees boss on boss.id = a.reporting_manager_id
            where me.user_id = i.requested_by and me.company_id = i.company_id and boss.user_id = p_user))
    ))
$$;

create function private.sees_approval(p_instance uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and exists (
    select 1 from public.workflow_instances i where i.id = p_instance and (
      i.requested_by = auth.uid()
      or private.authorize('workflow.manage', i.company_id)
      or exists (select 1 from public.workflow_instance_steps s where s.instance_id = i.id and private.approves(i.id, s.step_no, auth.uid()))))
$$;

create function private.tell_approvers(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; p record;
begin
  select * into i from public.workflow_instances where id = p_instance;
  for p in select id from public.user_profiles where private.approves(i.id, i.current_step, id) loop
    perform private.notify(p.id, i.company_id, 'Approval needed: ' || i.title, '/approvals?id=' || i.id);
  end loop;
end $$;

create function private.record_action(p_instance uuid, p_step int, p_action text, p_comment text) returns void
language sql security definer set search_path = '' as $$
  insert into public.approval_actions (instance_id, company_id, step_no, action, comment, user_id, user_name)
  select i.id, i.company_id, p_step, p_action, coalesce(p_comment, ''), auth.uid(),
         coalesce((select display_name from public.user_profiles where id = auth.uid()), '')
  from public.workflow_instances i where i.id = p_instance
$$;

-- Every step must have somebody able to act, otherwise the request would be stuck.
create function private.check_approvers(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  for s in select step_no, name from public.workflow_instance_steps where instance_id = p_instance order by step_no loop
    if not exists (select 1 from public.user_profiles u where private.approves(p_instance, s.step_no, u.id)) then
      raise exception 'Nobody can approve the step "%". Check the workflow, roles or reporting manager.', s.name;
    end if;
  end loop;
end $$;

create function public.submit_approval(p_workflow uuid, p_title text, p_details text default '', p_amount numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare w public.workflows; v_id uuid;
begin
  select * into w from public.workflows where id = p_workflow and active;
  if w.id is null or not private.is_member(w.company_id) then
    raise exception 'You cannot use this workflow.' using errcode = '42501';
  end if;
  insert into public.workflow_instances (company_id, workflow_id, workflow_name, title, details, amount, requested_by, requested_by_name)
  values (w.company_id, w.id, w.name, p_title, coalesce(p_details, ''), p_amount, auth.uid(),
          coalesce((select display_name from public.user_profiles where id = auth.uid()), ''))
  returning id into v_id;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id, user_id)
  select v_id, w.company_id, row_number() over (order by step_no), name, approver_type, role_id, user_id
  from public.workflow_steps where workflow_id = w.id and (min_amount is null or coalesce(p_amount, 0) >= min_amount);
  if not found then raise exception 'This workflow has no step that applies.'; end if;
  perform private.check_approvers(v_id);
  perform private.record_action(v_id, 1, 'submitted', '');
  perform private.tell_approvers(v_id);
  return v_id;
end $$;

-- p_step is the step the user was looking at, so a double click or a stale screen cannot act twice.
create function public.decide_approval(p_instance uuid, p_step int, p_action text, p_comment text default '')
returns text language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; v_status text;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.status <> 'pending' or i.current_step <> p_step then
    raise exception 'This request has already moved on. Reload the page.';
  end if;
  if not private.approves(i.id, i.current_step, auth.uid()) then
    raise exception 'You are not an approver of this step.' using errcode = '42501';
  end if;
  if p_action not in ('approved', 'rejected', 'returned') then raise exception 'Unknown action.'; end if;
  if p_action <> 'approved' and btrim(coalesce(p_comment, '')) = '' then
    raise exception 'Give a reason when rejecting or returning.';
  end if;
  perform private.record_action(i.id, i.current_step, p_action, p_comment);
  if p_action = 'approved' and exists (select 1 from public.workflow_instance_steps where instance_id = i.id and step_no > i.current_step) then
    update public.workflow_instances set current_step = current_step + 1, updated_at = now() where id = i.id;
    perform private.tell_approvers(i.id);
    return 'pending';
  end if;
  v_status := p_action;
  update public.workflow_instances set status = v_status, updated_at = now() where id = i.id;
  perform private.notify(i.requested_by, i.company_id, 'Request ' || v_status || ': ' || i.title, '/approvals?id=' || i.id);
  return v_status;
end $$;

create function public.resubmit_approval(p_instance uuid, p_title text, p_details text, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.requested_by <> auth.uid() or i.status <> 'returned' or not private.is_member(i.company_id) then
    raise exception 'Only the requester can resubmit a returned request.' using errcode = '42501';
  end if;
  update public.workflow_instances
  set title = p_title, details = coalesce(p_details, ''), amount = p_amount, status = 'pending', current_step = 1, updated_at = now()
  where id = i.id;
  delete from public.workflow_instance_steps where instance_id = i.id;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id, user_id)
  select i.id, i.company_id, row_number() over (order by step_no), name, approver_type, role_id, user_id
  from public.workflow_steps where workflow_id = i.workflow_id and (min_amount is null or coalesce(p_amount, 0) >= min_amount);
  if not found then raise exception 'This workflow has no step that applies.'; end if;
  perform private.check_approvers(i.id);
  perform private.record_action(i.id, 1, 'resubmitted', '');
  perform private.tell_approvers(i.id);
end $$;

create function public.cancel_approval(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.requested_by <> auth.uid() or i.status not in ('pending', 'returned') then
    raise exception 'Only the requester can cancel an open request.' using errcode = '42501';
  end if;
  update public.workflow_instances set status = 'cancelled', updated_at = now() where id = i.id;
  perform private.record_action(i.id, i.current_step, 'cancelled', '');
end $$;

create function public.my_pending_approvals(p_company uuid) returns setof public.workflow_instances
language sql stable security definer set search_path = '' as $$
  select * from public.workflow_instances i
  where i.company_id = p_company and i.status = 'pending' and private.approves(i.id, i.current_step, auth.uid())
  order by i.created_at
$$;

revoke execute on function private.approves(uuid, int, uuid), private.sees_approval(uuid), private.tell_approvers(uuid),
  private.record_action(uuid, int, text, text), private.check_approvers(uuid) from public;
grant execute on function private.sees_approval(uuid) to authenticated;
revoke execute on function public.submit_approval(uuid, text, text, numeric), public.decide_approval(uuid, int, text, text),
  public.resubmit_approval(uuid, text, text, numeric), public.cancel_approval(uuid), public.my_pending_approvals(uuid) from public, anon;
grant execute on function public.submit_approval(uuid, text, text, numeric), public.decide_approval(uuid, int, text, text),
  public.resubmit_approval(uuid, text, text, numeric), public.cancel_approval(uuid), public.my_pending_approvals(uuid) to authenticated;

-- Requests and their history are changed only by the functions above.
alter table public.workflow_instances enable row level security;
revoke all on public.workflow_instances from anon, authenticated;
grant select on public.workflow_instances to authenticated;
create policy read on public.workflow_instances for select to authenticated using (private.sees_approval(id));
alter table public.workflow_instance_steps enable row level security;
revoke all on public.workflow_instance_steps from anon, authenticated;
grant select on public.workflow_instance_steps to authenticated;
create policy read on public.workflow_instance_steps for select to authenticated using (private.sees_approval(instance_id));
alter table public.approval_actions enable row level security;
revoke all on public.approval_actions from anon, authenticated;
grant select on public.approval_actions to authenticated;
create policy read on public.approval_actions for select to authenticated using (private.sees_approval(instance_id));

create trigger audit after insert or update or delete on public.workflow_instances for each row execute function private.audit();

-- ===== 52_search_and_lists.sql =====
-- Functions: names of people in a company, and search across what the caller may already see.
create function public.company_users(p_company uuid) returns table (user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.display_name, ''), p.email) from public.user_profiles p
  where private.is_member(p_company) and private.user_in_company(p.id, p_company)
  order by 2
$$;
revoke execute on function public.company_users(uuid) from public, anon;
grant execute on function public.company_users(uuid) to authenticated;

-- Runs with the caller's own rights, so Row Level Security filters every part.
create function public.search_all(p_company uuid, p_term text) returns table (kind text, id uuid, title text, detail text)
language sql stable security invoker set search_path = '' as $$
  with q as (select '%' || replace(replace(replace(btrim(p_term), '\', '\\'), '%', '\%'), '_', '\_') || '%' as t where length(btrim(p_term)) >= 2)
  (select 'employee', e.id, btrim(e.first_name || ' ' || e.last_name), e.code from public.employees e, q
     where e.company_id = p_company and (e.first_name || ' ' || e.last_name || ' ' || e.code) ilike q.t limit 8)
  union all (select 'customer', c.id, c.name, c.code from public.customers c, q where (c.name || ' ' || c.code || ' ' || c.gstin) ilike q.t limit 8)
  union all (select 'vendor', v.id, v.name, v.code from public.vendors v, q where (v.name || ' ' || v.code || ' ' || v.gstin) ilike q.t limit 8)
  union all (select 'item', i.id, i.name, i.code from public.items i, q where (i.name || ' ' || i.code) ilike q.t limit 8)
  union all (select 'document', d.id, d.title, d.code from public.documents d, q
     where d.company_id = p_company and d.archived_at is null and (d.title || ' ' || d.code || ' ' || d.number) ilike q.t limit 8)
  union all (select 'task', t.id, t.title, t.status from public.tasks t, q where t.company_id = p_company and t.title ilike q.t limit 8)
$$;
revoke execute on function public.search_all(uuid, text) from public, anon;
grant execute on function public.search_all(uuid, text) to authenticated;

commit;
