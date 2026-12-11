-- Department G, G08 (file p2_g_08_helpdesk_reports_integrations.sql), after run_p2_g_07.sql. Run once, in order.
begin;
-- Department G (Person 2), G13, G14 and the integrations with Departments A, B and C.
--   p2_g_27_hr_requests       employee requests, queries and complaints: category, assignment, status, resolution
--   p2_g_28_hr_request_notes  the history of a request: replies, internal notes and status changes
-- Functions (read-only, no copies of other departments' data):
--   p2_g_document_reminders    G11 renewal reminders for employee papers about to expire
--   p2_g_hr_summary            G14 HR dashboard figures; also Department A's management view of HR (aggregates only)
--   p2_g_sync_targets          G ↔ A: feeds approved Department A targets whose source is an HR figure
--   p2_g_sales_team            G ↔ B: sales people by vertical with designation and reporting manager, for sales team allocation
--   p2_g_production_workforce  G ↔ C: production and engineering staff with shift, today's attendance and skills
-- Reuses: employees, employee_assignments, departments (A–K tree), mgmt_targets, mgmt_target_updates, mgmt_goals, mgmt_data_sources, documents, notifications.

-- ------------------------------------------------------------ p2_g_27_hr_requests
create table public.p2_g_27_hr_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  employee_id uuid not null,
  category text not null default 'general' check (category in ('general', 'leave_attendance', 'payroll', 'documents_letters', 'policy', 'it_assets', 'complaint', 'grievance', 'other')),
  subject text not null check (btrim(subject) <> ''),
  details text not null default '',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  confidential boolean not null default false,
  assigned_to uuid,
  status text not null default 'open' check (status in ('open', 'in_progress', 'on_hold', 'resolved', 'closed', 'rejected')),
  resolution text not null default '',
  resolved_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (assigned_to, company_id) references public.employees (id, company_id)
);
create unique index on public.p2_g_27_hr_requests (company_id, code);
create index on public.p2_g_27_hr_requests (company_id, status);
create index on public.p2_g_27_hr_requests (employee_id);

-- ------------------------------------------------------------ p2_g_28_hr_request_notes
create table public.p2_g_28_hr_request_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  request_id uuid not null,
  note text not null check (btrim(note) <> ''),
  internal boolean not null default false,
  status text,
  created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  foreign key (request_id, company_id) references public.p2_g_27_hr_requests (id, company_id) on delete cascade
);
create index on public.p2_g_28_hr_request_notes (request_id, created_at);

-- Who handles requests: holders of hr.helpdesk.manage, and the person a request is assigned to.
create function private.p2_g_handles(p_company uuid, p_assigned uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('hr.helpdesk.manage', p_company) or private.owns(p_assigned)
$$;

create function private.p2_g_request_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.code := private.next_code('hr-req:' || new.company_id, 'HRQ-', 4); return new; end $$;

-- The requester can only write a new request and close or reopen their own; handlers move it on. Status changes are noted in the history.
create function private.p2_g_request_flow() returns trigger
language plpgsql set search_path = '' as $$
declare handler boolean;
begin
  if current_user <> 'authenticated' then return new; end if;
  handler := private.p2_g_handles(new.company_id, coalesce(old.assigned_to, new.assigned_to));
  if tg_op = 'INSERT' then
    if not handler then new.status := 'open'; new.assigned_to := null; new.resolution := ''; end if;
    return new;
  end if;
  if not handler then
    if (new.assigned_to, new.resolution, new.category, new.priority) is distinct from (old.assigned_to, old.resolution, old.category, old.priority) then
      raise exception 'Only HR changes the assignment, category, priority or resolution.';
    end if;
    if new.status is distinct from old.status and not ((old.status = 'resolved' and new.status in ('closed', 'open')) or (old.status in ('open', 'on_hold') and new.status = 'closed')) then
      raise exception 'You can close your request, or reopen it when it is resolved.';
    end if;
    if (new.subject, new.details) is distinct from (old.subject, old.details) and old.status <> 'open' then raise exception 'The request is being handled; add a note instead.'; end if;
  end if;
  if new.status = 'resolved' and old.status <> 'resolved' then
    if btrim(new.resolution) = '' then raise exception 'Write the resolution first.'; end if;
    new.resolved_at := now();
  elsif new.status in ('open', 'in_progress', 'on_hold') then
    new.resolved_at := null;
  end if;
  return new;
end $$;

create function private.p2_g_on_request_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.p2_g_28_hr_request_notes (company_id, request_id, note, status) values (new.company_id, new.id, 'Request raised', 'open');
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.p2_g_28_hr_request_notes (company_id, request_id, note, status)
    values (new.company_id, new.id, 'Status changed to ' || replace(new.status, '_', ' ') || case when new.status = 'resolved' then ': ' || new.resolution else '' end, new.status);
    if not private.owns(new.employee_id) then
      perform private.p2_g_notify_employee(new.employee_id, 'HR request ' || new.code || ' is ' || replace(new.status, '_', ' '), '/hr/my/requests?id=' || new.id);
    end if;
  end if;
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null then
    insert into public.p2_g_28_hr_request_notes (company_id, request_id, note, internal) values (new.company_id, new.id, 'Assigned', true);
    perform private.p2_g_notify_employee(new.assigned_to, 'HR request ' || new.code || ' assigned to you: ' || new.subject, '/hr/helpdesk?id=' || new.id);
  end if;
  return new;
end $$;
revoke execute on function private.p2_g_handles(uuid, uuid), private.p2_g_request_code(), private.p2_g_request_flow(), private.p2_g_on_request_change() from public;
grant execute on function private.p2_g_handles(uuid, uuid) to authenticated;

create trigger touch before insert or update on public.p2_g_27_hr_requests for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_27_hr_requests for each row execute function private.keep_fixed('company_id', 'code', 'employee_id', 'confidential');
create trigger za_fill before insert on public.p2_g_27_hr_requests for each row execute function private.p2_g_fill_me();
create trigger zz_code before insert on public.p2_g_27_hr_requests for each row execute function private.p2_g_request_code();
create trigger zz_flow before insert or update on public.p2_g_27_hr_requests for each row execute function private.p2_g_request_flow();
create trigger zz_after after insert or update on public.p2_g_27_hr_requests for each row execute function private.p2_g_on_request_change();

alter table public.p2_g_27_hr_requests enable row level security;
revoke all on public.p2_g_27_hr_requests from anon, authenticated;
grant select on public.p2_g_27_hr_requests to authenticated;
grant insert (company_id, employee_id, category, subject, details, priority, confidential, assigned_to, status, resolution) on public.p2_g_27_hr_requests to authenticated;
grant update (category, subject, details, priority, assigned_to, status, resolution) on public.p2_g_27_hr_requests to authenticated;
-- Requests are private to the requester and the people handling them, confidential ones included.
create policy read on public.p2_g_27_hr_requests for select to authenticated using (private.owns(employee_id) or private.p2_g_handles(company_id, assigned_to));
create policy add on public.p2_g_27_hr_requests for insert to authenticated with check (private.owns(employee_id) or private.authorize('hr.helpdesk.manage', company_id));
create policy change on public.p2_g_27_hr_requests for update to authenticated
  using (private.owns(employee_id) or private.p2_g_handles(company_id, assigned_to))
  with check (private.owns(employee_id) or private.authorize('hr.helpdesk.manage', company_id) or private.owns(assigned_to));

alter table public.p2_g_28_hr_request_notes enable row level security;
revoke all on public.p2_g_28_hr_request_notes from anon, authenticated;
grant select on public.p2_g_28_hr_request_notes to authenticated;
grant insert (company_id, request_id, note, internal) on public.p2_g_28_hr_request_notes to authenticated;
-- Internal notes are for the people handling the request.
create policy read on public.p2_g_28_hr_request_notes for select to authenticated using (exists (
  select 1 from public.p2_g_27_hr_requests r where r.id = request_id and (private.p2_g_handles(r.company_id, r.assigned_to) or (not internal and private.owns(r.employee_id)))));
create policy add on public.p2_g_28_hr_request_notes for insert to authenticated with check (exists (
  select 1 from public.p2_g_27_hr_requests r where r.id = request_id and r.status not in ('closed', 'rejected')
    and (private.p2_g_handles(r.company_id, r.assigned_to) or (not internal and private.owns(r.employee_id)))));

-- ------------------------------------------------------------ G14 summary (and A's management view): figures only, no personal details
create function public.p2_g_hr_summary(p_company uuid, p_month date default current_date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m0 date := date_trunc('month', p_month)::date; m1 date := (date_trunc('month', p_month) + interval '1 month')::date - 1; out jsonb;
begin
  if not (private.authorize('hr.dashboard.read', p_company) or private.authorize('dashboard.read', p_company) or private.authorize('management.read', p_company)) then
    raise exception 'You are not allowed to see HR figures.' using errcode = '42501';
  end if;
  with cur as (
    select e.id, e.status, e.joining_date, e.exit_date,
      coalesce(p.employment_type, 'permanent') as employment_type, coalesce(p.hr_status, case e.status when 'exited' then 'resigned' else 'active' end) as hr_status,
      (select a.department_id from public.employee_assignments a where a.employee_id = e.id and a.is_primary and a.effective_to is null limit 1) as department_id
    from public.employees e left join public.p2_g_01_employee_profiles p on p.employee_id = e.id
    where e.company_id = p_company),
  -- the top department (A to K) of each current employee
  top as (
    select c.id, (with recursive up as (select d.id, d.parent_id from public.departments d where d.id = c.department_id
                                        union all select d.id, d.parent_id from public.departments d join up on d.id = up.parent_id)
                  select id from up where parent_id is null limit 1) as top_id
    from cur c where c.status <> 'exited'),
  att as (select status, count(*) n from public.p2_g_11_attendance where company_id = p_company and work_date = current_date group by status),
  attm as (select count(*) filter (where status = 'present') + 0.5 * count(*) filter (where status = 'half_day') as worked,
                  count(*) filter (where status in ('present', 'half_day', 'absent')) as working,
                  count(*) filter (where late_minutes > 0) as late
           from public.p2_g_11_attendance where company_id = p_company and work_date between m0 and least(m1, current_date))
  select jsonb_build_object(
    'month', m0,
    'headcount', (select count(*) from cur where status <> 'exited'),
    'by_status', (select coalesce(jsonb_object_agg(hr_status, n), '{}') from (select hr_status, count(*) n from cur group by 1) x),
    'by_type', (select coalesce(jsonb_object_agg(employment_type, n), '{}') from (select employment_type, count(*) n from cur where status <> 'exited' group by 1) x),
    'by_department', (select coalesce(jsonb_agg(jsonb_build_object('code', d.code, 'name', d.name, 'count', x.n) order by d.code), '[]')
                      from (select top_id, count(*) n from top group by 1) x join public.departments d on d.id = x.top_id),
    'unassigned', (select count(*) from top where top_id is null),
    'joined_month', (select count(*) from cur where joining_date between m0 and m1),
    'exited_month', (select count(*) from cur where exit_date between m0 and m1),
    'joined_year', (select count(*) from cur where extract(year from joining_date) = extract(year from m0)),
    'exited_year', (select count(*) from cur where extract(year from exit_date) = extract(year from m0)),
    'attendance_today', (select coalesce(jsonb_object_agg(status, n), '{}') from att),
    'attendance_month_rate', (select case when working > 0 then round(100 * worked / working, 1) end from attm),
    'late_month', (select late from attm),
    'leave_pending', (select count(*) from public.p2_g_15_leave_applications where company_id = p_company and status = 'submitted'),
    'leave_month', (select coalesce(jsonb_agg(jsonb_build_object('type', t.name, 'days', x.days) order by t.name), '[]')
                    from (select leave_type_id, sum(days) days from public.p2_g_15_leave_applications where company_id = p_company and status = 'approved'
                          and from_date <= m1 and to_date >= m0 group by 1) x join public.p2_g_13_leave_types t on t.id = x.leave_type_id),
    'on_leave_today', (select count(*) from public.p2_g_15_leave_applications where company_id = p_company and status = 'approved' and current_date between from_date and to_date),
    'openings', (select coalesce(sum(vacancies - filled), 0) from public.p2_g_04_job_openings where company_id = p_company and status = 'open'),
    'requests_pending', (select count(*) from public.p2_g_03_manpower_requests where company_id = p_company and status = 'submitted'),
    'candidates', (select coalesce(jsonb_object_agg(stage, n), '{}') from (select stage, count(*) n from public.p2_g_05_candidates where company_id = p_company group by 1) x),
    'interviews_week', (select count(*) from public.p2_g_06_interviews where company_id = p_company and status = 'scheduled' and scheduled_at < now() + interval '7 days' and scheduled_at >= date_trunc('day', now())),
    'onboarding_open', (select count(distinct employee_id) from public.p2_g_07_checklist_items where company_id = p_company and kind = 'onboarding' and status = 'pending'),
    'exits_open', (select count(*) from public.p2_g_08_separations where company_id = p_company and status in ('submitted', 'accepted')),
    'overtime_month_hours', (select coalesce(sum(hours), 0) from public.p2_g_17_overtime where company_id = p_company and status = 'approved' and work_date between m0 and m1),
    'overtime_pending', (select count(*) from public.p2_g_17_overtime where company_id = p_company and status = 'submitted'),
    'corrections_pending', (select count(*) from public.p2_g_12_attendance_corrections where company_id = p_company and status = 'submitted'),
    'training', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.p2_g_22_training_programs where company_id = p_company group by 1) x),
    'training_hours_year', (select coalesce(sum(p.hours), 0) from public.p2_g_23_training_participants t join public.p2_g_22_training_programs p on p.id = t.program_id
                            where t.company_id = p_company and t.status = 'completed' and extract(year from coalesce(t.completed_on, p.ends_on)) = extract(year from m0)),
    'appraisals', (select coalesce(jsonb_object_agg(a.status, a.n), '{}') from (select x.status, count(*) n from public.p2_g_26_appraisals x
                   join public.p2_g_25_appraisal_cycles c on c.id = x.cycle_id where x.company_id = p_company and c.status = 'open' group by 1) a),
    'payroll', (select jsonb_build_object('month', r.month, 'status', r.status, 'employees', (select count(*) from public.p2_g_21_payroll_lines l where l.run_id = r.id))
                from public.p2_g_20_payroll_runs r where r.company_id = p_company order by r.month desc limit 1),
    'helpdesk_open', (select count(*) from public.p2_g_27_hr_requests where company_id = p_company and status in ('open', 'in_progress', 'on_hold')),
    'documents_expiring', (select count(*) from public.documents d where d.company_id = p_company and d.entity_type = 'employee' and d.archived_at is null
                           and d.expiry_date is not null and d.expiry_date <= current_date + 30),
    'documents_expired', (select count(*) from public.documents d where d.company_id = p_company and d.entity_type = 'employee' and d.archived_at is null
                          and d.expiry_date is not null and d.expiry_date < current_date)
  ) into out;
  return out;
end $$;

-- ------------------------------------------------------------ G11 document renewal reminders
-- Tells each employee about their own papers that expire within p_days (or have expired), and the caller gets one summary.
create function public.p2_g_document_reminders(p_company uuid, p_days int default 30) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not (private.authorize('document.upload', p_company) or private.authorize('hr.lifecycle.manage', p_company)) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  for r in
    select e.user_id, count(*) as docs, min(d.expiry_date) as first_expiry
    from public.documents d join public.employees e on e.id = d.entity_id
    where d.company_id = p_company and d.entity_type = 'employee' and d.archived_at is null and e.status <> 'exited'
      and d.expiry_date is not null and d.expiry_date <= current_date + greatest(p_days, 0)
    group by e.user_id
  loop
    n := n + r.docs;
    perform private.notify(r.user_id, p_company, r.docs || ' of your documents expire by ' || to_char(r.first_expiry, 'DD Mon YYYY') || ' or have expired: please renew', '/hr/my/profile');
  end loop;
  return n;
end $$;
revoke execute on function public.p2_g_document_reminders(uuid, int) from public, anon;
grant execute on function public.p2_g_document_reminders(uuid, int) to authenticated;

-- ------------------------------------------------------------ G ↔ A: HR figures feed Department A targets
insert into public.mgmt_data_sources (key, module, label, unit, connected) values
  ('hr.headcount', 'HR', 'Employees on roll', 'count', true),
  ('hr.attendance_rate', 'HR', 'Attendance rate', '%', true),
  ('hr.training_hours', 'HR', 'Training hours completed', 'hours', true),
  ('hr.exits', 'HR', 'Employees who left', 'count', true)
on conflict (key) do update set connected = true;

-- Same rules as Department B's sales_sync_targets: approved goals only, a value only when it changed, the goal's department and its sub-departments.
create function public.p2_g_sync_targets(p_company uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare t record; ids uuid[]; a date; b date; val numeric; last_val numeric; added int := 0;
begin
  if not private.authorize('goals.update', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  for t in
    select tg.id, tg.company_id, tg.source_key, tg.period_start, tg.period_end, g.department_id
    from public.mgmt_targets tg join public.mgmt_goals g on g.id = tg.goal_id
    where tg.company_id = p_company and g.status = 'approved' and tg.source_key like 'hr.%' and tg.period_start <= current_date
  loop
    ids := null;
    if t.department_id is not null then
      with recursive tree as (select id from public.departments where id = t.department_id union all select d.id from public.departments d join tree on d.parent_id = tree.id)
      select array_agg(id) into ids from tree;
    end if;
    a := t.period_start; b := least(t.period_end, current_date);
    if t.source_key = 'hr.headcount' then
      select count(*) into val from public.employees e
      where e.company_id = t.company_id and (e.joining_date is null or e.joining_date <= b) and (e.exit_date is null or e.exit_date > b) and e.status <> 'exited'
        and (ids is null or exists (select 1 from public.employee_assignments x where x.employee_id = e.id and x.is_primary and x.effective_to is null and x.department_id = any (ids)));
    elsif t.source_key = 'hr.attendance_rate' then
      select case when count(*) filter (where status in ('present', 'half_day', 'absent')) > 0 then
        100 * (count(*) filter (where status = 'present') + 0.5 * count(*) filter (where status = 'half_day')) / count(*) filter (where status in ('present', 'half_day', 'absent')) end
      into val from public.p2_g_11_attendance at
      where at.company_id = t.company_id and at.work_date between a and b
        and (ids is null or exists (select 1 from public.employee_assignments x where x.employee_id = at.employee_id and x.is_primary and x.effective_to is null and x.department_id = any (ids)));
      if val is null then continue; end if;
    elsif t.source_key = 'hr.training_hours' then
      select coalesce(sum(p.hours), 0) into val from public.p2_g_23_training_participants tp join public.p2_g_22_training_programs p on p.id = tp.program_id
      where tp.company_id = t.company_id and tp.status = 'completed' and coalesce(tp.completed_on, p.ends_on) between a and b
        and (ids is null or exists (select 1 from public.employee_assignments x where x.employee_id = tp.employee_id and x.is_primary and x.effective_to is null and x.department_id = any (ids)));
    else
      select count(*) into val from public.p2_g_08_separations s
      where s.company_id = t.company_id and s.status = 'completed' and s.last_working_day between a and b
        and (ids is null or exists (select 1 from public.employee_assignments x where x.employee_id = s.employee_id and x.is_primary and x.department_id = any (ids) and x.effective_to >= s.last_working_day));
    end if;
    select u.actual into last_val from public.mgmt_target_updates u where u.target_id = t.id order by u.as_of desc, u.created_at desc limit 1;
    if last_val is distinct from round(val, 2) then
      insert into public.mgmt_target_updates (company_id, target_id, as_of, actual, origin, note)
      values (t.company_id, t.id, b, round(val, 2), 'connected', 'Calculated from HR records');
      added := added + 1;
    end if;
  end loop;
  return added;
end $$;

-- ------------------------------------------------------------ G ↔ B: the sales team, by vertical (department B and its sub-departments)
-- For sales team allocation: who works in Sales, where, as what, reporting to whom, and the login used as owner on CRM records.
create function public.p2_g_sales_team(p_company uuid)
returns table (employee_id uuid, code text, name text, user_id uuid, work_email text, work_phone text, department_id uuid, department_code text, department_name text,
  designation text, manager_id uuid, manager_name text, branch text, employment_type text, joining_date date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.authorize('employee.read', p_company) or private.authorize('crm.assign', p_company) or private.authorize('sales.dashboard.read', p_company)) then
    raise exception 'You are not allowed to see the sales team.' using errcode = '42501';
  end if;
  return query
  with recursive tree as (
    select d.id from public.departments d where d.company_id = p_company and d.code = 'B' and d.parent_id is null
    union all select d.id from public.departments d join tree on d.parent_id = tree.id)
  select e.id, e.code, btrim(e.first_name || ' ' || e.last_name), e.user_id, e.work_email, e.work_phone, d.id, d.code, d.name,
    g.name, m.id, btrim(m.first_name || ' ' || m.last_name), br.name, coalesce(p.employment_type, 'permanent'), e.joining_date
  from public.employee_assignments a
  join public.employees e on e.id = a.employee_id and e.status <> 'exited'
  join public.departments d on d.id = a.department_id
  left join public.designations g on g.id = a.designation_id
  left join public.employees m on m.id = a.reporting_manager_id
  left join public.branches br on br.id = a.branch_id
  left join public.p2_g_01_employee_profiles p on p.employee_id = e.id
  where a.company_id = p_company and a.is_primary and a.effective_to is null and a.department_id in (select id from tree)
  order by d.code, 3;
end $$;

-- ------------------------------------------------------------ G ↔ C: the production and engineering workforce on a day
create function public.p2_g_production_workforce(p_company uuid, p_day date default current_date)
returns table (employee_id uuid, code text, name text, department_code text, department_name text, designation text, manager_name text,
  shift_code text, shift_time text, attendance text, in_time time, out_time time, on_leave boolean, skills text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.authorize('prod.read', p_company) or private.authorize('hr.attendance.read', p_company) or private.authorize('employee.read', p_company)) then
    raise exception 'You are not allowed to see the workforce.' using errcode = '42501';
  end if;
  return query
  with recursive tree as (
    select d.id from public.departments d where d.company_id = p_company and d.code = 'C' and d.parent_id is null
    union all select d.id from public.departments d join tree on d.parent_id = tree.id)
  select e.id, e.code, btrim(e.first_name || ' ' || e.last_name), d.code, d.name, g.name, btrim(m.first_name || ' ' || m.last_name),
    s.code, to_char(s.start_time, 'HH24:MI') || '–' || to_char(s.end_time, 'HH24:MI'),
    at.status, at.in_time, at.out_time,
    exists (select 1 from public.p2_g_15_leave_applications l where l.employee_id = e.id and l.status = 'approved' and p_day between l.from_date and l.to_date),
    (select string_agg(k.name || ' (' || k.level || ')', ', ' order by k.name) from public.p2_g_24_employee_skills k
      where k.employee_id = e.id and k.verified and (k.valid_until is null or k.valid_until >= p_day))
  from public.employee_assignments a
  join public.employees e on e.id = a.employee_id and e.status <> 'exited'
  join public.departments d on d.id = a.department_id
  left join public.designations g on g.id = a.designation_id
  left join public.employees m on m.id = a.reporting_manager_id
  left join public.p2_g_09_shifts s on s.id = private.p2_g_shift_of(e.id, p_day)
  left join public.p2_g_11_attendance at on at.employee_id = e.id and at.work_date = p_day
  where a.company_id = p_company and a.is_primary and a.effective_from <= p_day and (a.effective_to is null or a.effective_to >= p_day)
    and a.department_id in (select id from tree)
  order by d.code, 3;
end $$;

revoke execute on function public.p2_g_hr_summary(uuid, date), public.p2_g_sync_targets(uuid), public.p2_g_sales_team(uuid), public.p2_g_production_workforce(uuid, date) from public, anon;
grant execute on function public.p2_g_hr_summary(uuid, date), public.p2_g_sync_targets(uuid), public.p2_g_sales_team(uuid), public.p2_g_production_workforce(uuid, date) to authenticated;

commit;
