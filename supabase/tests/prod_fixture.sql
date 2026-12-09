-- Test data for Department C checks. For a LOCAL scratch database only. Never run on a live project.
-- One company, five people (administrator, design engineer, production manager, QC inspector, sales manager) and two products.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'adm@test.local'), ('00000000-0000-0000-0000-0000000000e1', 'eng@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'mgr@test.local'), ('00000000-0000-0000-0000-0000000000c1', 'qc@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'sales@test.local')
on conflict do nothing;
insert into public.companies (id, code, name) values ('00000000-0000-0000-0000-00000000c0c0', 'T1', 'Test Co') on conflict do nothing;
insert into public.system_admins (user_id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into public.user_role_assignments (user_id, role_id, company_id)
select u.id, r.id, '00000000-0000-0000-0000-00000000c0c0'
from (values ('00000000-0000-0000-0000-0000000000e1'::uuid, 'Design Engineer'), ('00000000-0000-0000-0000-0000000000b1', 'Production Manager'),
             ('00000000-0000-0000-0000-0000000000c1', 'QC Inspector'), ('00000000-0000-0000-0000-0000000000d1', 'Sales Manager')) as u (id, role)
join public.roles r on r.name = u.role
on conflict do nothing;
insert into public.items (id, name, item_type) values
  ('00000000-0000-0000-0000-00000000f001', 'Test Gate', 'product'), ('00000000-0000-0000-0000-00000000f002', 'Test Steel Sheet', 'raw_material')
on conflict do nothing;
-- Slice C3 onward: two branches, a warehouse, a customer, and a user whose production rights are limited to branch B1.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'br@test.local') on conflict do nothing;
insert into public.branches (id, company_id, code, name) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000c0c0', 'B1', 'Branch One'),
  ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-00000000c0c0', 'B2', 'Branch Two') on conflict do nothing;
insert into public.warehouses (id, company_id, code, name) values ('00000000-0000-0000-0000-00000000a0a0', '00000000-0000-0000-0000-00000000c0c0', 'W1', 'Main store') on conflict do nothing;
insert into public.customers (id, name) values ('00000000-0000-0000-0000-00000000cc01', 'Test Customer') on conflict do nothing;
insert into public.roles (name, description) select 'Branch Planner', 'Test: production limited to own branch' where not exists (select 1 from public.roles where name = 'Branch Planner');
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, k, 'branch' from public.roles r, unnest(array['prod.read', 'prod.manage', 'prod.shopfloor']) k where r.name = 'Branch Planner' on conflict do nothing;
insert into public.user_role_assignments (user_id, role_id, company_id)
select '00000000-0000-0000-0000-0000000000f1', id, '00000000-0000-0000-0000-00000000c0c0' from public.roles where name = 'Branch Planner' on conflict do nothing;
do $$
declare e uuid; d uuid; g uuid;
begin
  if exists (select 1 from public.employees where user_id = '00000000-0000-0000-0000-0000000000f1') then return; end if;
  insert into public.employees (company_id, code, first_name, user_id) values ('00000000-0000-0000-0000-00000000c0c0', 'E-BR', 'Branch', '00000000-0000-0000-0000-0000000000f1') returning id into e;
  select id into d from public.departments where company_id = '00000000-0000-0000-0000-00000000c0c0' and code = 'C';
  insert into public.designations (company_id, name) values ('00000000-0000-0000-0000-00000000c0c0', 'Planner') returning id into g;
  insert into public.branch_departments (company_id, branch_id, department_id) values ('00000000-0000-0000-0000-00000000c0c0', '00000000-0000-0000-0000-00000000b001', d) on conflict do nothing;
  insert into public.employee_assignments (company_id, employee_id, branch_id, department_id, designation_id, effective_from)
  values ('00000000-0000-0000-0000-00000000c0c0', e, '00000000-0000-0000-0000-00000000b001', d, g, current_date - 1);
end $$;
