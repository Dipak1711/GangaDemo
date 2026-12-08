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
