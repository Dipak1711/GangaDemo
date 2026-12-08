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
