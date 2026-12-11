-- Department G, G04 (file p2_g_04_attendance_shifts.sql), after run_p2_g_03.sql. Run once, in order.
begin;
-- Department G (Person 2), G4 and G5: attendance, shifts and working schedules.
--   p2_g_09_shifts                 shift master: timings, grace, weekly off days, overtime eligibility
--   p2_g_10_shift_assignments      employee-wise or department-wise shift from a date; change requests wait for approval
--   p2_g_11_attendance             one row per employee per day: present, absent, half day, weekly off, holiday, on leave
--   p2_g_12_attendance_corrections employee asks to correct a day; approval writes the attendance
-- Attendance is written only through p2_g_attendance_save (manual entry, needs hr.attendance.manage) and approved corrections or leave,
-- so late arrival, early departure and extra time are always worked out from the shift the same way.
-- Reuses: employees, employee_assignments (department for department-wise shifts), departments.

-- ------------------------------------------------------------ p2_g_09_shifts
create table public.p2_g_09_shifts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  start_time time not null,
  end_time time not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 240),
  grace_minutes int not null default 10 check (grace_minutes between 0 and 120),
  weekly_off int[] not null default '{0}' check (weekly_off <@ array[0, 1, 2, 3, 4, 5, 6]),
  ot_eligible boolean not null default true,
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.p2_g_09_shifts (company_id, lower(code));
-- The company's default shift applies to anyone without an employee or department assignment.
create unique index p2_g_09_one_default on public.p2_g_09_shifts (company_id) where is_default;

-- ------------------------------------------------------------ p2_g_10_shift_assignments
create table public.p2_g_10_shift_assignments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  shift_id uuid not null,
  employee_id uuid,
  department_id uuid,
  effective_from date not null,
  effective_to date,
  reason text not null default '',
  status text not null default 'approved' check (status in ('submitted', 'approved', 'rejected', 'cancelled')),
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (shift_id, company_id) references public.p2_g_09_shifts (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  check (num_nonnulls(employee_id, department_id) = 1),
  check (effective_to is null or effective_to >= effective_from)
);
create index on public.p2_g_10_shift_assignments (employee_id, effective_from);
create index on public.p2_g_10_shift_assignments (department_id, effective_from);

-- ------------------------------------------------------------ p2_g_11_attendance
create table public.p2_g_11_attendance (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  work_date date not null,
  status text not null check (status in ('present', 'absent', 'half_day', 'weekly_off', 'holiday', 'on_leave')),
  shift_id uuid,
  in_time time,
  out_time time,
  late_minutes int not null default 0,
  early_minutes int not null default 0,
  extra_minutes int not null default 0,
  source text not null default 'manual' check (source in ('manual', 'correction', 'leave', 'device')),
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (employee_id, work_date),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (shift_id, company_id) references public.p2_g_09_shifts (id, company_id)
);
create index on public.p2_g_11_attendance (company_id, work_date);

-- ------------------------------------------------------------ p2_g_12_attendance_corrections
create table public.p2_g_12_attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  employee_id uuid not null,
  work_date date not null check (work_date <= current_date),
  requested_status text not null default 'present' check (requested_status in ('present', 'absent', 'half_day', 'weekly_off', 'holiday')),
  in_time time,
  out_time time,
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'cancelled')),
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_12_attendance_corrections (employee_id, status);
create unique index p2_g_12_one_open_correction on public.p2_g_12_attendance_corrections (employee_id, work_date) where status = 'submitted';

-- ------------------------------------------------------------ shift of an employee on a day
-- The employee's own approved assignment first, then their department's (nearest department up the tree), then the company default.
create function private.p2_g_shift_of(p_employee uuid, p_day date) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.shift_id from public.p2_g_10_shift_assignments s
     where s.employee_id = p_employee and s.status = 'approved' and s.effective_from <= p_day and (s.effective_to is null or s.effective_to >= p_day)
     order by s.effective_from desc limit 1),
    (with recursive up as (
       select d.id, d.parent_id, 0 as depth from public.departments d
       where d.id = (select a.department_id from public.employee_assignments a
                     where a.employee_id = p_employee and a.is_primary and a.effective_from <= p_day and (a.effective_to is null or a.effective_to >= p_day)
                     order by a.effective_from desc limit 1)
       union all
       select d.id, d.parent_id, up.depth + 1 from public.departments d join up on d.id = up.parent_id)
     select s.shift_id from up join public.p2_g_10_shift_assignments s on s.department_id = up.id
     where s.status = 'approved' and s.effective_from <= p_day and (s.effective_to is null or s.effective_to >= p_day)
     order by up.depth, s.effective_from desc limit 1),
    (select s.id from public.p2_g_09_shifts s join public.employees e on e.company_id = s.company_id
     where e.id = p_employee and s.is_default and s.active limit 1))
$$;

-- Writes one day for one employee, working out late, early and extra minutes from the shift. Callers check permission.
create function private.p2_g_attendance_put(p_employee uuid, p_day date, p_status text, p_in time, p_out time, p_source text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_company uuid; sh public.p2_g_09_shifts; late int := 0; early int := 0; extra int := 0;
begin
  select company_id into v_company from public.employees where id = p_employee;
  select * into sh from public.p2_g_09_shifts where id = private.p2_g_shift_of(p_employee, p_day);
  if p_status not in ('present', 'half_day') then p_in := null; p_out := null; end if;
  if sh.id is not null and sh.end_time > sh.start_time then
    if p_in is not null then late := greatest(0, (extract(epoch from (p_in - sh.start_time)) / 60)::int - sh.grace_minutes); if late > 0 then late := late + sh.grace_minutes; end if; end if;
    if p_out is not null and p_status = 'present' then
      early := greatest(0, (extract(epoch from (sh.end_time - p_out)) / 60)::int);
      extra := greatest(0, (extract(epoch from (p_out - sh.end_time)) / 60)::int);
    end if;
  end if;
  insert into public.p2_g_11_attendance (company_id, employee_id, work_date, status, shift_id, in_time, out_time, late_minutes, early_minutes, extra_minutes, source, note)
  values (v_company, p_employee, p_day, p_status, sh.id, p_in, p_out, late, early, extra, p_source, coalesce(p_note, ''))
  on conflict (employee_id, work_date) do update
  set status = excluded.status, shift_id = excluded.shift_id, in_time = excluded.in_time, out_time = excluded.out_time,
      late_minutes = excluded.late_minutes, early_minutes = excluded.early_minutes, extra_minutes = excluded.extra_minutes,
      source = excluded.source, note = excluded.note;
end $$;

-- Manual entry for one day: rows of {employee_id, status, in_time, out_time, note}. A row with status "" removes that day's entry.
create function public.p2_g_attendance_save(p_company uuid, p_day date, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; e uuid; n int := 0; st text;
begin
  if p_day > current_date then raise exception 'Attendance cannot be marked for a future date.'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    e := (r ->> 'employee_id')::uuid;
    if not exists (select 1 from public.employees where id = e and company_id = p_company) then raise exception 'Employee not found in this company.'; end if;
    if not private.authorize_employee('hr.attendance.manage', e) then raise exception 'You are not allowed to mark attendance for this employee.' using errcode = '42501'; end if;
    st := coalesce(r ->> 'status', '');
    if st = '' then
      delete from public.p2_g_11_attendance where employee_id = e and work_date = p_day and source <> 'leave';
    else
      if st not in ('present', 'absent', 'half_day', 'weekly_off', 'holiday', 'on_leave') then raise exception 'Unknown attendance status %.', st; end if;
      perform private.p2_g_attendance_put(e, p_day, st, nullif(r ->> 'in_time', '')::time, nullif(r ->> 'out_time', '')::time, 'manual', r ->> 'note');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Totals for a month, one row per employee the caller may see (runs as the caller).
create function public.p2_g_attendance_month(p_company uuid, p_month date)
returns table (employee_id uuid, present bigint, half_day bigint, absent bigint, weekly_off bigint, holiday bigint, on_leave bigint,
  late_days bigint, late_minutes bigint, early_days bigint, extra_minutes bigint, marked bigint)
language sql stable set search_path = '' as $$
  select a.employee_id,
    count(*) filter (where a.status = 'present'), count(*) filter (where a.status = 'half_day'), count(*) filter (where a.status = 'absent'),
    count(*) filter (where a.status = 'weekly_off'), count(*) filter (where a.status = 'holiday'), count(*) filter (where a.status = 'on_leave'),
    count(*) filter (where a.late_minutes > 0), coalesce(sum(a.late_minutes), 0), count(*) filter (where a.early_minutes > 0),
    coalesce(sum(a.extra_minutes), 0), count(*)
  from public.p2_g_11_attendance a
  where a.company_id = p_company and a.work_date >= date_trunc('month', p_month)::date and a.work_date < (date_trunc('month', p_month) + interval '1 month')::date
  group by a.employee_id
$$;

-- ------------------------------------------------------------ triggers
-- Shift assignments: HR's own entries are approved at once; anyone else's is a change request.
create function private.p2_g_shift_assign_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    new.decided_by := null; new.decided_at := null; new.decision_comment := '';
    new.status := case when (new.employee_id is not null and private.authorize_employee('hr.attendance.manage', new.employee_id))
                         or (new.department_id is not null and private.authorize('hr.attendance.manage', new.company_id, null, new.department_id))
                       then 'approved' else 'submitted' end;
    if new.status = 'submitted' and btrim(new.reason) = '' then raise exception 'Give a reason for the shift change.'; end if;
    return new;
  end if;
  if new.status is distinct from old.status or new.decided_by is distinct from old.decided_by then raise exception 'Use Approve, Reject or Cancel to change the status.'; end if;
  return new;
end $$;

-- An approved assignment ends the earlier one for the same employee or department the day before it starts.
create function private.p2_g_shift_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then
    if exists (select 1 from public.p2_g_10_shift_assignments s
               where s.id <> new.id and s.status = 'approved' and s.effective_from >= new.effective_from
                 and s.employee_id is not distinct from new.employee_id and s.department_id is not distinct from new.department_id) then
      raise exception 'Another approved shift already starts on or after this date. Change that one instead.';
    end if;
    update public.p2_g_10_shift_assignments s set effective_to = new.effective_from - 1
    where s.id <> new.id and s.status = 'approved' and s.effective_from < new.effective_from and (s.effective_to is null or s.effective_to >= new.effective_from)
      and s.employee_id is not distinct from new.employee_id and s.department_id is not distinct from new.department_id;
  end if;
  if tg_op = 'INSERT' and new.status = 'submitted' and new.employee_id is not null then
    perform private.p2_g_notify_manager(new.employee_id, 'Shift change requested', '/hr/attendance/shift-assignments?id=' || new.id);
  end if;
  return new;
end $$;

-- Corrections and other requests: always start as submitted.
create function private.p2_g_request_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'submitted'; new.decided_by := null; new.decided_at := null; new.decision_comment := '';
    return new;
  end if;
  if new.status is distinct from old.status or new.decided_by is distinct from old.decided_by then raise exception 'Use Approve, Reject or Cancel to change the status.'; end if;
  if old.status <> 'submitted' then raise exception 'Only a request waiting for approval can be edited.'; end if;
  return new;
end $$;

create function private.p2_g_on_correction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.p2_g_notify_manager(new.employee_id, 'Attendance correction for ' || to_char(new.work_date, 'DD Mon YYYY'), '/hr/attendance/corrections?id=' || new.id);
  return new;
end $$;
revoke execute on function private.p2_g_shift_of(uuid, date), private.p2_g_attendance_put(uuid, date, text, time, time, text, text),
  private.p2_g_shift_assign_guard(), private.p2_g_shift_apply(), private.p2_g_request_guard(), private.p2_g_on_correction() from public;
revoke execute on function public.p2_g_attendance_save(uuid, date, jsonb), public.p2_g_attendance_month(uuid, date) from public, anon;
grant execute on function public.p2_g_attendance_save(uuid, date, jsonb), public.p2_g_attendance_month(uuid, date) to authenticated;

create trigger touch before insert or update on public.p2_g_09_shifts for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_09_shifts for each row execute function private.keep_fixed('company_id');
create trigger touch before insert or update on public.p2_g_10_shift_assignments for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_10_shift_assignments for each row execute function private.keep_fixed('company_id', 'employee_id', 'department_id');
create trigger zz_guard before insert or update on public.p2_g_10_shift_assignments for each row execute function private.p2_g_shift_assign_guard();
create trigger zz_apply after insert or update on public.p2_g_10_shift_assignments for each row execute function private.p2_g_shift_apply();
create trigger touch before insert or update on public.p2_g_11_attendance for each row execute function private.touch();
create trigger audit after insert or update or delete on public.p2_g_11_attendance for each row execute function private.audit();
create trigger touch before insert or update on public.p2_g_12_attendance_corrections for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_12_attendance_corrections for each row execute function private.keep_fixed('company_id', 'employee_id');
create trigger za_fill before insert on public.p2_g_12_attendance_corrections for each row execute function private.p2_g_fill_me();
create trigger zz_guard before insert or update on public.p2_g_12_attendance_corrections for each row execute function private.p2_g_request_guard();
create trigger zz_after after insert on public.p2_g_12_attendance_corrections for each row execute function private.p2_g_on_correction();

-- ------------------------------------------------------------ row level security
alter table public.p2_g_09_shifts enable row level security;
revoke all on public.p2_g_09_shifts from anon, authenticated;
grant select on public.p2_g_09_shifts to authenticated;
grant insert (company_id, code, name, start_time, end_time, break_minutes, grace_minutes, weekly_off, ot_eligible, is_default, active) on public.p2_g_09_shifts to authenticated;
grant update (code, name, start_time, end_time, break_minutes, grace_minutes, weekly_off, ot_eligible, is_default, active) on public.p2_g_09_shifts to authenticated;
create policy read on public.p2_g_09_shifts for select to authenticated using (private.is_member(company_id));
create policy add on public.p2_g_09_shifts for insert to authenticated with check (private.authorize('hr.attendance.manage', company_id));
create policy change on public.p2_g_09_shifts for update to authenticated using (private.authorize('hr.attendance.manage', company_id)) with check (private.authorize('hr.attendance.manage', company_id));

alter table public.p2_g_10_shift_assignments enable row level security;
revoke all on public.p2_g_10_shift_assignments from anon, authenticated;
grant select on public.p2_g_10_shift_assignments to authenticated;
grant insert (company_id, shift_id, employee_id, department_id, effective_from, effective_to, reason) on public.p2_g_10_shift_assignments to authenticated;
grant update (shift_id, effective_from, effective_to, reason) on public.p2_g_10_shift_assignments to authenticated;
create policy read on public.p2_g_10_shift_assignments for select to authenticated using (
  (department_id is not null and private.is_member(company_id)) or (employee_id is not null and private.p2_g_sees('hr.attendance.read', employee_id)));
create policy add on public.p2_g_10_shift_assignments for insert to authenticated with check (
  (employee_id is not null and (private.authorize_employee('hr.attendance.manage', employee_id) or private.owns(employee_id) or private.p2_g_manages(employee_id)))
  or (department_id is not null and private.authorize('hr.attendance.manage', company_id, null, department_id)));
create policy change on public.p2_g_10_shift_assignments for update to authenticated using (
  (employee_id is not null and private.authorize_employee('hr.attendance.manage', employee_id))
  or (department_id is not null and private.authorize('hr.attendance.manage', company_id, null, department_id)))
  with check (private.authorize('hr.attendance.manage', company_id, null, department_id) or private.authorize_employee('hr.attendance.manage', employee_id));

alter table public.p2_g_11_attendance enable row level security;
revoke all on public.p2_g_11_attendance from anon, authenticated;
grant select on public.p2_g_11_attendance to authenticated;
create policy read on public.p2_g_11_attendance for select to authenticated using (private.p2_g_sees('hr.attendance.read', employee_id));

alter table public.p2_g_12_attendance_corrections enable row level security;
revoke all on public.p2_g_12_attendance_corrections from anon, authenticated;
grant select on public.p2_g_12_attendance_corrections to authenticated;
grant insert (company_id, employee_id, work_date, requested_status, in_time, out_time, reason) on public.p2_g_12_attendance_corrections to authenticated;
grant update (requested_status, in_time, out_time, reason) on public.p2_g_12_attendance_corrections to authenticated;
create policy read on public.p2_g_12_attendance_corrections for select to authenticated using (private.p2_g_sees('hr.attendance.read', employee_id));
create policy add on public.p2_g_12_attendance_corrections for insert to authenticated
  with check (private.owns(employee_id) or private.authorize_employee('hr.attendance.manage', employee_id));
create policy change on public.p2_g_12_attendance_corrections for update to authenticated
  using (private.owns(employee_id) or private.authorize_employee('hr.attendance.manage', employee_id))
  with check (private.owns(employee_id) or private.authorize_employee('hr.attendance.manage', employee_id));
-- A General shift for every company is added in file p2_g_05, together with the standard leave types.

commit;
