-- All 22 files of supabase/migrations in one. Run once, on a new project.
-- Use this OR the numbered files, not both. It is all or nothing: if any part fails, nothing is created.

begin;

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

commit;
