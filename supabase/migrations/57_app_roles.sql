-- The application's five roles. All have full access for now; only the Administrator manages users and roles.
update public.roles set name = 'Administrator', description = 'Full access, including users and roles' where name = 'ERP Administrator';

insert into public.roles (name, description) values
  ('Sales Manager', 'Full access for now'),
  ('Accountant', 'Full access for now'),
  ('Store Keeper', 'Full access for now'),
  ('Director', 'Full access for now');

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company'::public.access_scope
from public.roles r cross join public.permissions p
where r.name in ('Administrator', 'Sales Manager', 'Accountant', 'Store Keeper', 'Director')
  and (r.name = 'Administrator' or p.key <> 'role.assign')
on conflict (role_id, permission_key) do update set scope = 'company';

-- The roles that came with the first setup are dropped, unless somebody has been given one.
delete from public.roles r
where r.name in ('Management', 'HR Officer', 'Department Manager', 'Department Employee')
  and not exists (select 1 from public.user_role_assignments a where a.role_id = r.id);
