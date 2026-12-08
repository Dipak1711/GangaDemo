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
