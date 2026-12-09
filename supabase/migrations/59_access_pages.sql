-- Access control by page (see docs/SECURITY_DESIGN.md).
-- Hidden, Read and Write are worked out from the permissions a role already holds, so there is no second system.
-- Run once, after files 53 to 58. The whole file is one statement: it applies completely or not at all.
do $migration$
declare
  m record;
  t text;
  p record;
  clause text;
begin
  -- A failed earlier run may have left these behind.
  drop table if exists public.page_permissions;
  drop table if exists public.app_pages;

  -- ------------------------------------------------------------ the pages
  create table public.app_pages (
    key text primary key,
    module text not null,
    title text not null,
    sort_order int not null,
    -- null: the page can always be read (any member of the company); only writing can be switched
    read_permission text references public.permissions (key)
  );

  -- What a level needs: write rows are added to the read permission.
  create table public.page_permissions (
    page_key text not null references public.app_pages (key) on delete cascade,
    permission_key text not null references public.permissions (key),
    primary key (page_key, permission_key)
  );

  alter table public.app_pages enable row level security;
  alter table public.page_permissions enable row level security;
  revoke all on public.app_pages, public.page_permissions from anon, authenticated;
  grant select on public.app_pages, public.page_permissions to authenticated;
  create policy read on public.app_pages for select to authenticated using (private.is_active_user());
  create policy read on public.page_permissions for select to authenticated using (private.is_active_user());

  -- ------------------------------------------------------------ one pair of permissions per master page
  create temp table master_pages (page text, perm text, title text, tables text[]) on commit drop;
  insert into master_pages values
    ('customers', 'customers', 'Customers', '{customers,customer_contacts,customer_addresses}'),
    ('vendors', 'vendors', 'Vendors', '{vendors,vendor_contacts,vendor_addresses}'),
    ('items', 'items', 'Products and materials', '{items}'),
    ('categories', 'categories', 'Item categories', '{item_categories}'),
    ('units', 'units', 'Units', '{units}'),
    ('conversions', 'conversions', 'Unit conversions', '{unit_conversions}'),
    ('warehouses', 'warehouses', 'Warehouses', '{warehouses,storage_locations}'),
    ('transporters', 'transporters', 'Transporters', '{transporters}'),
    ('tax-codes', 'tax_codes', 'Tax codes', '{tax_codes}'),
    ('countries', 'countries', 'Countries', '{countries}'),
    ('states', 'states', 'States', '{states}'),
    ('currencies', 'currencies', 'Currencies', '{currencies}');

  insert into public.permissions (key, description)
  select perm || '.read', 'View ' || lower(title) from master_pages
  union all
  select perm || '.manage', 'Add and edit ' || lower(title) from master_pages;

  -- Everyone keeps what they had: each new permission copies the old one's grants.
  insert into public.role_permissions (role_id, permission_key, scope)
  select rp.role_id, mp.perm || '.read', rp.scope from public.role_permissions rp, master_pages mp where rp.permission_key = 'master.read';
  insert into public.role_permissions (role_id, permission_key, scope)
  select rp.role_id, mp.perm || '.manage', rp.scope from public.role_permissions rp, master_pages mp where rp.permission_key = 'master.manage';

  -- The policies of each master table now ask for its own page's permission.
  for m in select * from master_pages loop
    foreach t in array m.tables loop
      for p in select * from pg_policies where schemaname = 'public' and tablename = t loop
        clause := '';
        if p.qual is not null then
          clause := clause || ' using (' || replace(replace(p.qual, '''master.read''', quote_literal(m.perm || '.read')), '''master.manage''', quote_literal(m.perm || '.manage')) || ')';
        end if;
        if p.with_check is not null then
          clause := clause || ' with check (' || replace(replace(p.with_check, '''master.read''', quote_literal(m.perm || '.read')), '''master.manage''', quote_literal(m.perm || '.manage')) || ')';
        end if;
        execute format('drop policy %I on public.%I', p.policyname, t);
        execute format('create policy %I on public.%I as %s for %s to %s%s', p.policyname, t, p.permissive, p.cmd, array_to_string(p.roles, ', '), clause);
      end loop;
    end loop;
  end loop;

  -- The two shared permissions are no longer used by anything.
  delete from public.role_permissions where permission_key in ('master.read', 'master.manage');
  delete from public.permissions where key in ('master.read', 'master.manage');

  -- ------------------------------------------------------------ the page list
  create temp table page_list (key text, module text, title text, ord int, read_perm text, write_perms text[]) on commit drop;
  insert into page_list values
    ('documents', 'Main', 'Documents', 10, 'document.read', '{document.upload}'),
    ('confidential-documents', 'Main', 'Confidential documents', 11, 'document.confidential', '{}'),
    ('tasks', 'Main', 'Tasks', 12, null, '{task.create}'),
    ('all-tasks', 'Main', 'Other people''s tasks', 13, 'task.read', '{}'),
    ('management', 'Management', 'Management', 20, 'management.read', '{management.manage}'),
    ('company', 'Company profile', 'Company profile', 30, 'company.read', '{company.update}'),
    ('branches', 'Company profile', 'Branches', 31, 'branch.read', '{branch.create,branch.update}'),
    ('departments', 'Company profile', 'Departments', 32, null, '{department.manage}'),
    ('designations', 'Company profile', 'Designations', 33, null, '{designation.manage}'),
    ('employees', 'Company profile', 'Employees', 34, 'employee.read', '{employee.create,employee.update}'),
    ('employee-private', 'Company profile', 'Employee private details', 35, 'employee_private.read', '{employee_private.update}'),
    ('workflows', 'Admin', 'Workflows', 90, null, '{workflow.manage}'),
    ('activity', 'Admin', 'Activity history', 91, 'audit.read', '{}');

  -- Master data: the warehouse list can always be read, because each company's own staff need it.
  insert into page_list
  select page, 'Master data', title, 40 + row_number() over (), case when page = 'warehouses' then null else perm || '.read' end, array[perm || '.manage']
  from master_pages;

  insert into public.app_pages (key, module, title, sort_order, read_permission) select key, module, title, ord, read_perm from page_list;
  insert into public.page_permissions (page_key, permission_key)
  select key, unnest(write_perms) from page_list
  union
  select key, read_perm from page_list where read_perm is not null;

  -- ------------------------------------------------------------ changing a role's level on a page
  create function public.set_role_page_access(p_role uuid, p_page text, p_level text) returns void
  language plpgsql security definer set search_path = '' as $$
  declare
    v_page public.app_pages;
    v_scope public.access_scope;
  begin
    if not private.is_system_admin() then
      raise exception 'Only an administrator can change access.' using errcode = '42501';
    end if;
    if p_level not in ('hidden', 'read', 'write') then raise exception 'Choose Hidden, Read or Write.'; end if;
    select * into v_page from public.app_pages where key = p_page;
    if v_page.key is null then raise exception 'That page does not exist.'; end if;
    if exists (select 1 from public.roles where id = p_role and name = 'Administrator') then
      raise exception 'The Administrator always has full access.';
    end if;
    if not exists (select 1 from public.roles where id = p_role) then raise exception 'That role does not exist.'; end if;
    if p_level = 'hidden' and v_page.read_permission is null then raise exception 'This page can always be read.'; end if;
    if p_level = 'write' and not exists (select 1 from public.page_permissions pp where pp.page_key = p_page and pp.permission_key is distinct from v_page.read_permission) then
      raise exception 'This page can only be read.';
    end if;

    -- Keep the scope the role already had on this page.
    select rp.scope into v_scope from public.role_permissions rp
    join public.page_permissions pp on pp.permission_key = rp.permission_key
    where rp.role_id = p_role and pp.page_key = p_page limit 1;

    delete from public.role_permissions rp using public.page_permissions pp
    where rp.role_id = p_role and pp.page_key = p_page and rp.permission_key = pp.permission_key;

    insert into public.role_permissions (role_id, permission_key, scope)
    select p_role, pp.permission_key, coalesce(v_scope, 'company')
    from public.page_permissions pp
    where pp.page_key = p_page
      and (p_level = 'write' or (p_level = 'read' and pp.permission_key is not distinct from v_page.read_permission));
  end $$;

  revoke execute on function public.set_role_page_access(uuid, text, text) from public, anon;
  grant execute on function public.set_role_page_access(uuid, text, text) to authenticated;

  -- ------------------------------------------------------------ one role per person in each company
  if exists (select 1 from public.user_role_assignments where revoked_at is null group by user_id, company_id having count(*) > 1) then
    raise exception 'Some people hold more than one role in a company. Remove the extra roles, then run this file again.';
  end if;
  create unique index if not exists one_live_role_per_company on public.user_role_assignments (user_id, company_id) where revoked_at is null;

  create or replace function public.grant_role(p_user uuid, p_role uuid, p_company uuid, p_valid_to date default null) returns uuid
  language plpgsql security definer set search_path = '' as $$
  declare v_id uuid;
  begin
    if p_user = auth.uid() then
      raise exception 'You cannot change your own roles.' using errcode = '42501';
    end if;
    if exists (select 1 from public.user_role_assignments where user_id = p_user and company_id = p_company and revoked_at is null) then
      raise exception 'This person already has a role in this company. Remove it first.';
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
end
$migration$;
