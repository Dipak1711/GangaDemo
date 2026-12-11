-- Department G, G01 (file p2_g_01_hr_foundation.sql), for a project that already has files 01 to 105 and Department B (p1_b_01 to p1_b_08). Run once, in order.
begin;
-- Department G (Person 2), G0 and G1: HR foundation and employee management.
-- Permissions, two HR roles, Access control pages, HR document types, three small helpers,
-- and two tables that extend the shared employee master without copying it:
--   p2_g_01_employee_profiles  employment type and HR status of an employee
--   p2_g_02_employee_contacts  emergency contacts (private details)
-- Reuses: employees, employee_private, employee_assignments (posts, reporting manager, history), departments,
-- designations, branches, documents (employee papers), dropdown_items (document types), roles and permissions.
-- Runs once, after the numbered files and the Department B files (p1_b_*). Nothing here replaces an existing function.

-- ------------------------------------------------------------ permissions
insert into public.permissions (key, description) values
  ('hr.dashboard.read', 'View the HR dashboard and HR reports'),
  ('hr.recruit.read', 'View manpower requests, job openings, candidates and interviews'),
  ('hr.recruit.manage', 'Raise manpower requests, manage openings and candidates, schedule interviews, hire'),
  ('hr.recruit.approve', 'Approve or reject manpower requests'),
  ('hr.lifecycle.manage', 'Run onboarding and exit checklists and separations'),
  ('hr.attendance.read', 'View attendance, shifts, corrections and overtime'),
  ('hr.attendance.manage', 'Mark attendance, manage shifts and shift assignments'),
  ('hr.attendance.approve', 'Approve attendance corrections, shift changes and overtime'),
  ('hr.leave.read', 'View leave applications and balances'),
  ('hr.leave.manage', 'Manage leave types, balances and holidays; apply leave for others'),
  ('hr.leave.approve', 'Approve or reject leave'),
  ('hr.payroll.read', 'View salary structures and payroll inputs (confidential)'),
  ('hr.payroll.manage', 'Edit salary structures and prepare monthly payroll inputs'),
  ('hr.payroll.approve', 'Approve monthly payroll inputs for Finance'),
  ('hr.training.read', 'View training programmes, participants and skills'),
  ('hr.training.manage', 'Plan training, record attendance, completion and skills'),
  ('hr.appraisal.read', 'View performance appraisals (confidential)'),
  ('hr.appraisal.manage', 'Run appraisal cycles and assign reviewers'),
  ('hr.appraisal.approve', 'Approve appraisals'),
  ('hr.helpdesk.manage', 'Handle HR requests and complaints, including confidential ones')
on conflict (key) do nothing;

-- ------------------------------------------------------------ roles
insert into public.roles (name, description)
select v.name, v.description from (values
  ('HR Manager', 'Runs HR: employees, recruitment, attendance, leave, payroll inputs, training and appraisals'),
  ('HR Executive', 'Day-to-day HR work, without salary or appraisal access')
) as v (name, description)
where not exists (select 1 from public.roles r where r.name = v.name);

-- Salary, appraisals and confidential requests stay with HR Manager, Administrator and Director.
-- Accountant reads payroll inputs and attendance: the hand-off to Finance (Department E).
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.key, 'company'::public.access_scope
from public.roles r
join (
  select 'Administrator' as role_name, key from public.permissions where key like 'hr.%'
  union all select 'HR Manager', key from public.permissions where key like 'hr.%'
  union all select 'HR Manager', k from unnest(array['employee.read', 'employee.create', 'employee.update', 'employee_private.read', 'employee_private.update',
    'document.read', 'document.upload', 'document.confidential', 'policy.read', 'policy.manage', 'branch.read', 'company.read']) k
  union all select 'HR Executive', k from unnest(array['hr.dashboard.read', 'hr.recruit.read', 'hr.recruit.manage', 'hr.lifecycle.manage', 'hr.attendance.read', 'hr.attendance.manage',
    'hr.leave.read', 'hr.leave.manage', 'hr.training.read', 'hr.training.manage', 'hr.helpdesk.manage',
    'employee.read', 'employee.create', 'employee.update', 'employee_private.read', 'document.read', 'document.upload', 'policy.read', 'branch.read', 'company.read']) k
  union all select 'Director', k from unnest(array['hr.dashboard.read', 'hr.recruit.read', 'hr.recruit.approve', 'hr.attendance.read', 'hr.leave.read', 'hr.leave.approve',
    'hr.payroll.read', 'hr.payroll.approve', 'hr.training.read', 'hr.appraisal.read', 'hr.appraisal.approve']) k
  union all select 'Accountant', k from unnest(array['hr.payroll.read', 'hr.attendance.read']) k
) as g on g.role_name = r.name
join public.permissions p on p.key = g.key
on conflict (role_id, permission_key) do nothing;

-- ------------------------------------------------------------ Access control pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('hr-dashboard', 'HR and Administration', 'HR dashboard and reports', 170, 'hr.dashboard.read'),
  ('hr-employees', 'HR and Administration', 'Employees and records', 171, 'employee.read'),
  ('hr-recruitment', 'HR and Administration', 'Recruitment', 172, 'hr.recruit.read'),
  ('hr-recruit-approval', 'HR and Administration', 'Manpower request approval', 173, null),
  ('hr-lifecycle', 'HR and Administration', 'Onboarding and exit', 174, 'employee.read'),
  ('hr-attendance', 'HR and Administration', 'Attendance, shifts and overtime', 175, 'hr.attendance.read'),
  ('hr-attendance-approval', 'HR and Administration', 'Correction, shift and overtime approval', 176, null),
  ('hr-leave', 'HR and Administration', 'Leave and holidays', 177, 'hr.leave.read'),
  ('hr-leave-approval', 'HR and Administration', 'Leave approval', 178, null),
  ('hr-payroll', 'HR and Administration', 'Payroll inputs (confidential)', 179, 'hr.payroll.read'),
  ('hr-payroll-approval', 'HR and Administration', 'Payroll approval', 180, null),
  ('hr-training', 'HR and Administration', 'Training and skills', 181, 'hr.training.read'),
  ('hr-appraisal', 'HR and Administration', 'Performance appraisal (confidential)', 182, 'hr.appraisal.read'),
  ('hr-appraisal-approval', 'HR and Administration', 'Appraisal approval', 183, null),
  ('hr-helpdesk', 'HR and Administration', 'HR helpdesk', 184, null)
on conflict (key) do nothing;

insert into public.page_permissions (page_key, permission_key) values
  ('hr-dashboard', 'hr.dashboard.read'),
  ('hr-employees', 'employee.read'), ('hr-employees', 'employee.create'), ('hr-employees', 'employee.update'),
  ('hr-recruitment', 'hr.recruit.read'), ('hr-recruitment', 'hr.recruit.manage'),
  ('hr-recruit-approval', 'hr.recruit.approve'),
  ('hr-lifecycle', 'employee.read'), ('hr-lifecycle', 'hr.lifecycle.manage'),
  ('hr-attendance', 'hr.attendance.read'), ('hr-attendance', 'hr.attendance.manage'),
  ('hr-attendance-approval', 'hr.attendance.approve'),
  ('hr-leave', 'hr.leave.read'), ('hr-leave', 'hr.leave.manage'),
  ('hr-leave-approval', 'hr.leave.approve'),
  ('hr-payroll', 'hr.payroll.read'), ('hr-payroll', 'hr.payroll.manage'),
  ('hr-payroll-approval', 'hr.payroll.approve'),
  ('hr-training', 'hr.training.read'), ('hr-training', 'hr.training.manage'),
  ('hr-appraisal', 'hr.appraisal.read'), ('hr-appraisal', 'hr.appraisal.manage'),
  ('hr-appraisal-approval', 'hr.appraisal.approve'),
  ('hr-helpdesk', 'hr.helpdesk.manage')
on conflict do nothing;

-- ------------------------------------------------------------ HR document types (rows in the shared list)
-- A new section "hr" limits these types to employee and candidate papers. Types that already showed in every section keep doing so.
alter table public.dropdown_items drop constraint if exists dropdown_items_sections_check;
alter table public.dropdown_items add constraint dropdown_items_sections_check
  check (sections <@ array['owner', 'company', 'branch', 'department', 'sales', 'hr']::text[]);
alter table public.dropdown_items alter column sections set default '{owner,company,branch,department,sales,hr}'::text[];
update public.dropdown_items set sections = sections || '{hr}'::text[]
where list_key = 'documentTypes' and not ('hr' = any (sections))
  and (sections @> '{owner,company,branch,department,sales}'::text[] or lower(label) in ('aadhar', 'pan card', 'bank passbook'));

insert into public.dropdown_items (list_key, label, sort_order, is_identity, sections)
select 'documentTypes', t.label, 200 + t.ord, false, '{hr}'::text[]
from unnest(array['Resume', 'Offer Letter', 'Appointment Letter', 'Employment Agreement', 'Declaration', 'Address Proof', 'Passport', 'Driving Licence',
  'Photograph', 'Educational Certificate', 'Experience Letter', 'Relieving Letter', 'Training Certificate', 'Payslip', 'Medical Certificate']) with ordinality as t (label, ord)
on conflict do nothing;

-- Candidate papers (resumes, offer copies) are documents attached to a candidate.
select private.prod_widen_check('public.documents', 'entity_type', array['hr_candidate']);

-- ------------------------------------------------------------ helpers
-- The employee record of the signed-in person in a company.
create function private.p2_g_me(p_company uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.employees where user_id = auth.uid() and company_id = p_company and status <> 'exited' limit 1
$$;

-- Is the signed-in person the current reporting manager of the employee?
create function private.p2_g_manages(p_employee uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employee_assignments a
    join public.employees m on m.id = a.reporting_manager_id
    where a.employee_id = p_employee and a.is_primary and a.effective_to is null
      and m.user_id = auth.uid() and m.status <> 'exited' and private.is_active_user())
$$;

-- Who may see an employee's HR record: holders of the permission (by its scope), the employee, and their manager.
create function private.p2_g_sees(p_permission text, p_employee uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize_employee(p_permission, p_employee) or private.owns(p_employee) or private.p2_g_manages(p_employee)
$$;

-- Self-service rows may leave employee_id empty: it becomes the signed-in person's own record.
create function private.p2_g_fill_me() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.employee_id is null then
    new.employee_id := private.p2_g_me(new.company_id);
    if new.employee_id is null then raise exception 'Your login is not linked to an employee record in this company.'; end if;
  end if;
  return new;
end $$;

-- Tells the employee's reporting manager about something waiting for them.
create function private.p2_g_notify_manager(p_employee uuid, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  select private.notify(m.user_id, e.company_id, p_title, p_link)
  from public.employees e
  join public.employee_assignments a on a.employee_id = e.id and a.is_primary and a.effective_to is null
  join public.employees m on m.id = a.reporting_manager_id
  where e.id = p_employee
$$;

-- Tells the employee.
create function private.p2_g_notify_employee(p_employee uuid, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  select private.notify(e.user_id, e.company_id, p_title, p_link) from public.employees e where e.id = p_employee
$$;

revoke execute on function private.p2_g_me(uuid), private.p2_g_manages(uuid), private.p2_g_sees(text, uuid), private.p2_g_fill_me(),
  private.p2_g_notify_manager(uuid, text, text), private.p2_g_notify_employee(uuid, text, text) from public;
grant execute on function private.p2_g_me(uuid), private.p2_g_manages(uuid), private.p2_g_sees(text, uuid) to authenticated;

-- ------------------------------------------------------------ p2_g_01_employee_profiles
create table public.p2_g_01_employee_profiles (
  employee_id uuid primary key,
  company_id uuid not null,
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'trainee', 'intern', 'consultant', 'temporary')),
  hr_status text not null default 'active' check (hr_status in ('active', 'inactive', 'resigned', 'terminated')),
  probation_end_on date,
  confirmed_on date,
  notice_days int check (notice_days between 0 and 365),
  work_location text not null default '',
  remarks text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_01_employee_profiles (company_id);

-- Resigned and terminated are set by completing a separation, so the employee record, posts and login change together.
create function private.p2_g_profile_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.hr_status in ('resigned', 'terminated')
     and (tg_op = 'INSERT' or new.hr_status is distinct from old.hr_status) then
    raise exception 'Resigned and terminated are set by completing the exit (Onboarding & Exit → Exits).';
  end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.hr_status in ('resigned', 'terminated') and new.hr_status is distinct from old.hr_status then
    raise exception 'This employee has left. Re-hire them as a new employee instead.';
  end if;
  return new;
end $$;
revoke execute on function private.p2_g_profile_guard() from public;

create trigger touch before insert or update on public.p2_g_01_employee_profiles for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_01_employee_profiles for each row execute function private.keep_fixed('company_id', 'employee_id');
create trigger zz_guard before insert or update on public.p2_g_01_employee_profiles for each row execute function private.p2_g_profile_guard();
create trigger audit after insert or update or delete on public.p2_g_01_employee_profiles for each row execute function private.audit();

alter table public.p2_g_01_employee_profiles enable row level security;
revoke all on public.p2_g_01_employee_profiles from anon, authenticated;
grant select on public.p2_g_01_employee_profiles to authenticated;
grant insert (employee_id, company_id, employment_type, hr_status, probation_end_on, confirmed_on, notice_days, work_location, remarks) on public.p2_g_01_employee_profiles to authenticated;
grant update (employment_type, hr_status, probation_end_on, confirmed_on, notice_days, work_location, remarks) on public.p2_g_01_employee_profiles to authenticated;
create policy read on public.p2_g_01_employee_profiles for select to authenticated using (private.p2_g_sees('employee.read', employee_id));
create policy add on public.p2_g_01_employee_profiles for insert to authenticated
  with check (private.authorize('employee.create', company_id) or private.authorize_employee('employee.update', employee_id));
create policy change on public.p2_g_01_employee_profiles for update to authenticated
  using (private.authorize_employee('employee.update', employee_id)) with check (private.authorize_employee('employee.update', employee_id));

-- ------------------------------------------------------------ p2_g_02_employee_contacts
create table public.p2_g_02_employee_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  name text not null check (btrim(name) <> ''),
  relation text not null default '',
  phone text not null check (btrim(phone) <> ''),
  alt_phone text not null default '',
  address text not null default '',
  is_primary boolean not null default false,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_02_employee_contacts (employee_id);
create trigger touch before insert or update on public.p2_g_02_employee_contacts for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_02_employee_contacts for each row execute function private.keep_fixed('company_id', 'employee_id');

alter table public.p2_g_02_employee_contacts enable row level security;
revoke all on public.p2_g_02_employee_contacts from anon, authenticated;
grant select, delete on public.p2_g_02_employee_contacts to authenticated;
grant insert (company_id, employee_id, name, relation, phone, alt_phone, address, is_primary) on public.p2_g_02_employee_contacts to authenticated;
grant update (name, relation, phone, alt_phone, address, is_primary) on public.p2_g_02_employee_contacts to authenticated;
-- Private details: their own permission, and the employee themself.
create policy read on public.p2_g_02_employee_contacts for select to authenticated
  using (private.authorize_employee('employee_private.read', employee_id) or private.owns(employee_id));
create policy add on public.p2_g_02_employee_contacts for insert to authenticated
  with check (private.authorize_employee('employee_private.update', employee_id) or private.owns(employee_id));
create policy change on public.p2_g_02_employee_contacts for update to authenticated
  using (private.authorize_employee('employee_private.update', employee_id) or private.owns(employee_id))
  with check (private.authorize_employee('employee_private.update', employee_id) or private.owns(employee_id));
create policy remove on public.p2_g_02_employee_contacts for delete to authenticated
  using (private.authorize_employee('employee_private.update', employee_id) or private.owns(employee_id));

commit;
