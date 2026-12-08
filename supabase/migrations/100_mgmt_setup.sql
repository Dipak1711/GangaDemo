-- Department A, Management & Administration: permissions. Run files 100 onwards after files 01 to 52.
insert into public.permissions (key, description) values
  ('management.read', 'View management records'),
  ('management.manage', 'Add and edit management records');

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.permission_key, 'company'::public.access_scope
from (values
  ('ERP Administrator', 'management.read'),
  ('ERP Administrator', 'management.manage'),
  ('Management', 'management.read'),
  ('Management', 'management.manage')
) as g (role_name, permission_key)
join public.roles r on r.name = g.role_name;
