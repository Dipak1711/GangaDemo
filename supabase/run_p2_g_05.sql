-- Department G, G05 (file p2_g_05_leave_overtime.sql), after run_p2_g_04.sql. Run once, in order.
begin;
-- Department G (Person 2), G6 and G7: leave, holidays and overtime, and the one approval function for HR requests.
--   p2_g_13_leave_types         leave policy: yearly quota, paid, carry forward, half day
--   p2_g_14_leave_balances      opening, allotted and adjusted days per employee, type and year (used days are counted from approved leave)
--   p2_g_15_leave_applications  apply, approve or reject, cancel; approval marks the days on leave in attendance
--   p2_g_16_holidays            holiday calendar, company-wide or for one branch
--   p2_g_17_overtime            overtime requests and approvals; approved hours feed the monthly payroll inputs
-- p2_g_decide approves, rejects or cancels leave, attendance corrections, overtime, shift changes and manpower requests.
-- Approvers: the employee's reporting manager, or holders of the approve permission within its scope. Nobody approves their own.
-- Reuses: employees, employee_assignments (manager, branch), branches, notifications.

-- ------------------------------------------------------------ p2_g_13_leave_types
create table public.p2_g_13_leave_types (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  annual_quota numeric check (annual_quota between 0 and 366),
  paid boolean not null default true,
  carry_forward boolean not null default false,
  max_carry numeric not null default 0 check (max_carry >= 0),
  allow_half_day boolean not null default true,
  needs_document boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.p2_g_13_leave_types (company_id, lower(code));

-- ------------------------------------------------------------ p2_g_14_leave_balances
create table public.p2_g_14_leave_balances (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  leave_type_id uuid not null,
  year int not null check (year between 2000 and 2100),
  opening numeric not null default 0,
  allotted numeric not null default 0,
  adjustment numeric not null default 0,
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (employee_id, leave_type_id, year),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (leave_type_id, company_id) references public.p2_g_13_leave_types (id, company_id)
);
create index on public.p2_g_14_leave_balances (company_id, year);

-- ------------------------------------------------------------ p2_g_15_leave_applications
create table public.p2_g_15_leave_applications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  leave_type_id uuid not null,
  from_date date not null,
  to_date date not null,
  half_day boolean not null default false,
  days numeric not null default 0,
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'cancelled')),
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (leave_type_id, company_id) references public.p2_g_13_leave_types (id, company_id),
  check (to_date >= from_date),
  check (not half_day or to_date = from_date)
);
create index on public.p2_g_15_leave_applications (employee_id, from_date);
create index on public.p2_g_15_leave_applications (company_id, status);

-- ------------------------------------------------------------ p2_g_16_holidays
create table public.p2_g_16_holidays (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  holiday_date date not null,
  name text not null check (btrim(name) <> ''),
  branch_id uuid,
  optional boolean not null default false,
  notified_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);
create unique index p2_g_16_one_holiday_a_day on public.p2_g_16_holidays (company_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), holiday_date);

-- ------------------------------------------------------------ p2_g_17_overtime
create table public.p2_g_17_overtime (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  work_date date not null check (work_date <= current_date),
  hours numeric not null check (hours > 0 and hours <= 16),
  rate numeric not null default 1.5 check (rate in (1, 1.5, 2)),
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'cancelled')),
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_17_overtime (company_id, work_date);
create unique index p2_g_17_one_claim_a_day on public.p2_g_17_overtime (employee_id, work_date) where status in ('submitted', 'approved');

-- ------------------------------------------------------------ working days and balances
-- Days in a range that are neither a (non-optional) holiday for the employee's branch nor a weekly off of their shift (Sunday without a shift).
create function private.p2_g_working_days(p_employee uuid, p_from date, p_to date) returns numeric
language sql stable security definer set search_path = '' as $$
  select count(*)::numeric
  from generate_series(p_from, p_to, interval '1 day') g (d)
  cross join lateral (select e.company_id,
                        (select a.branch_id from public.employee_assignments a where a.employee_id = e.id and a.is_primary
                           and a.effective_from <= g.d::date and (a.effective_to is null or a.effective_to >= g.d::date) order by a.effective_from desc limit 1) as branch_id
                      from public.employees e where e.id = p_employee) e
  where not exists (select 1 from public.p2_g_16_holidays h where h.company_id = e.company_id and h.holiday_date = g.d::date and not h.optional
                      and (h.branch_id is null or h.branch_id = e.branch_id))
    and not (extract(dow from g.d)::int = any (coalesce((select s.weekly_off from public.p2_g_09_shifts s where s.id = private.p2_g_shift_of(p_employee, g.d::date)), '{0}')))
$$;

-- Approved days of a type taken in a year (by start date).
create function private.p2_g_leave_used(p_employee uuid, p_type uuid, p_year int) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(days), 0) from public.p2_g_15_leave_applications
  where employee_id = p_employee and leave_type_id = p_type and status = 'approved' and extract(year from from_date)::int = p_year
$$;

-- Days left: opening + allotted + adjustment - used. Null when the type has no yearly limit.
create function public.p2_g_leave_available(p_employee uuid, p_type uuid, p_year int) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when t.annual_quota is null then null
    else coalesce((select b.opening + b.allotted + b.adjustment from public.p2_g_14_leave_balances b where b.employee_id = p_employee and b.leave_type_id = p_type and b.year = p_year), 0)
         - private.p2_g_leave_used(p_employee, p_type, p_year) end
  from public.p2_g_13_leave_types t
  where t.id = p_type and private.p2_g_sees('hr.leave.read', p_employee)
$$;

-- Gives every current employee the yearly quota of each limited, active leave type, carrying forward what the type allows.
create function public.p2_g_leave_allot(p_company uuid, p_year int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.authorize('hr.leave.manage', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  insert into public.p2_g_14_leave_balances (company_id, employee_id, leave_type_id, year, opening, allotted, note)
  select p_company, e.id, t.id, p_year,
    case when t.carry_forward then least(t.max_carry, greatest(0, coalesce(
      (select b.opening + b.allotted + b.adjustment from public.p2_g_14_leave_balances b where b.employee_id = e.id and b.leave_type_id = t.id and b.year = p_year - 1), 0)
      - private.p2_g_leave_used(e.id, t.id, p_year - 1))) else 0 end,
    t.annual_quota, 'Yearly allotment'
  from public.employees e cross join public.p2_g_13_leave_types t
  where e.company_id = p_company and e.status <> 'exited' and t.company_id = p_company and t.active and t.annual_quota is not null
  on conflict (employee_id, leave_type_id, year) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Tells everyone in the company the holiday list for a year.
create function public.p2_g_holidays_announce(p_company uuid, p_year int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; u record;
begin
  if not private.authorize('hr.leave.manage', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  select count(*) into n from public.p2_g_16_holidays where company_id = p_company and extract(year from holiday_date)::int = p_year;
  if n = 0 then raise exception 'There are no holidays for % yet.', p_year; end if;
  for u in select p.id from public.user_profiles p where private.user_in_company(p.id, p_company) loop
    perform private.notify(u.id, p_company, 'Holiday list ' || p_year || ' published (' || n || ' days)', '/hr/policies');
  end loop;
  update public.p2_g_16_holidays set notified_at = now() where company_id = p_company and extract(year from holiday_date)::int = p_year;
  return n;
end $$;

-- ------------------------------------------------------------ triggers
create function private.p2_g_leave_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.p2_g_13_leave_types;
begin
  select * into t from public.p2_g_13_leave_types where id = new.leave_type_id;
  if tg_op = 'INSERT' and not t.active then raise exception 'This leave type is not in use.'; end if;
  if new.half_day and not t.allow_half_day then raise exception '% cannot be taken as a half day.', t.name; end if;
  if exists (select 1 from public.p2_g_15_leave_applications a where a.employee_id = new.employee_id and a.id <> new.id and a.status in ('submitted', 'approved')
             and a.from_date <= new.to_date and a.to_date >= new.from_date) then
    raise exception 'There is already a leave application for some of these days.';
  end if;
  new.days := private.p2_g_working_days(new.employee_id, new.from_date, new.to_date) - case when new.half_day then 0.5 else 0 end;
  if new.days <= 0 then raise exception 'These dates are all holidays or weekly offs.'; end if;
  return new;
end $$;

create function private.p2_g_on_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(new);
begin
  if tg_table_name = 'p2_g_15_leave_applications' then
    perform private.p2_g_notify_manager(new.employee_id, 'Leave request: ' || (r ->> 'days') || ' day(s) from ' || to_char((r ->> 'from_date')::date, 'DD Mon'), '/hr/leave/applications?id=' || new.id);
  else
    perform private.p2_g_notify_manager(new.employee_id, 'Overtime request: ' || (r ->> 'hours') || ' h on ' || to_char((r ->> 'work_date')::date, 'DD Mon'), '/hr/attendance/overtime?id=' || new.id);
  end if;
  return new;
end $$;

-- Overtime only for shifts that allow it.
create function private.p2_g_overtime_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.p2_g_09_shifts s where s.id = private.p2_g_shift_of(new.employee_id, new.work_date) and not s.ot_eligible) then
    raise exception 'The employee''s shift on that day is not eligible for overtime.';
  end if;
  return new;
end $$;
revoke execute on function private.p2_g_working_days(uuid, date, date), private.p2_g_leave_used(uuid, uuid, int),
  private.p2_g_leave_check(), private.p2_g_on_request(), private.p2_g_overtime_check() from public;
revoke execute on function public.p2_g_leave_available(uuid, uuid, int), public.p2_g_leave_allot(uuid, int), public.p2_g_holidays_announce(uuid, int) from public, anon;
grant execute on function public.p2_g_leave_available(uuid, uuid, int), public.p2_g_leave_allot(uuid, int), public.p2_g_holidays_announce(uuid, int) to authenticated;

create trigger touch before insert or update on public.p2_g_13_leave_types for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_13_leave_types for each row execute function private.keep_fixed('company_id');
create trigger touch before insert or update on public.p2_g_14_leave_balances for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_14_leave_balances for each row execute function private.keep_fixed('company_id', 'employee_id', 'leave_type_id', 'year');
create trigger touch before insert or update on public.p2_g_15_leave_applications for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_15_leave_applications for each row execute function private.keep_fixed('company_id', 'employee_id');
create trigger za_fill before insert on public.p2_g_15_leave_applications for each row execute function private.p2_g_fill_me();
create trigger zz_guard before insert or update on public.p2_g_15_leave_applications for each row execute function private.p2_g_request_guard();
create trigger zz_check before insert or update of from_date, to_date, half_day, leave_type_id on public.p2_g_15_leave_applications for each row execute function private.p2_g_leave_check();
create trigger zz_after after insert on public.p2_g_15_leave_applications for each row execute function private.p2_g_on_request();
create trigger audit after insert or update or delete on public.p2_g_15_leave_applications for each row execute function private.audit();
create trigger touch before insert or update on public.p2_g_16_holidays for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_16_holidays for each row execute function private.keep_fixed('company_id');
create trigger touch before insert or update on public.p2_g_17_overtime for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_17_overtime for each row execute function private.keep_fixed('company_id', 'employee_id');
create trigger za_fill before insert on public.p2_g_17_overtime for each row execute function private.p2_g_fill_me();
create trigger zz_guard before insert or update on public.p2_g_17_overtime for each row execute function private.p2_g_request_guard();
create trigger zz_check before insert or update of work_date on public.p2_g_17_overtime for each row execute function private.p2_g_overtime_check();
create trigger zz_after after insert on public.p2_g_17_overtime for each row execute function private.p2_g_on_request();

-- ------------------------------------------------------------ row level security
alter table public.p2_g_13_leave_types enable row level security;
revoke all on public.p2_g_13_leave_types from anon, authenticated;
grant select on public.p2_g_13_leave_types to authenticated;
grant insert (company_id, code, name, annual_quota, paid, carry_forward, max_carry, allow_half_day, needs_document, active) on public.p2_g_13_leave_types to authenticated;
grant update (code, name, annual_quota, paid, carry_forward, max_carry, allow_half_day, needs_document, active) on public.p2_g_13_leave_types to authenticated;
create policy read on public.p2_g_13_leave_types for select to authenticated using (private.is_member(company_id));
create policy add on public.p2_g_13_leave_types for insert to authenticated with check (private.authorize('hr.leave.manage', company_id));
create policy change on public.p2_g_13_leave_types for update to authenticated using (private.authorize('hr.leave.manage', company_id)) with check (private.authorize('hr.leave.manage', company_id));

alter table public.p2_g_14_leave_balances enable row level security;
revoke all on public.p2_g_14_leave_balances from anon, authenticated;
grant select on public.p2_g_14_leave_balances to authenticated;
grant insert (company_id, employee_id, leave_type_id, year, opening, allotted, adjustment, note) on public.p2_g_14_leave_balances to authenticated;
grant update (opening, allotted, adjustment, note) on public.p2_g_14_leave_balances to authenticated;
create policy read on public.p2_g_14_leave_balances for select to authenticated using (private.p2_g_sees('hr.leave.read', employee_id));
create policy add on public.p2_g_14_leave_balances for insert to authenticated with check (private.authorize_employee('hr.leave.manage', employee_id));
create policy change on public.p2_g_14_leave_balances for update to authenticated
  using (private.authorize_employee('hr.leave.manage', employee_id)) with check (private.authorize_employee('hr.leave.manage', employee_id));

alter table public.p2_g_15_leave_applications enable row level security;
revoke all on public.p2_g_15_leave_applications from anon, authenticated;
grant select on public.p2_g_15_leave_applications to authenticated;
grant insert (company_id, employee_id, leave_type_id, from_date, to_date, half_day, reason) on public.p2_g_15_leave_applications to authenticated;
grant update (leave_type_id, from_date, to_date, half_day, reason) on public.p2_g_15_leave_applications to authenticated;
create policy read on public.p2_g_15_leave_applications for select to authenticated
  using (private.p2_g_sees('hr.leave.read', employee_id) or private.authorize_employee('hr.leave.approve', employee_id));
create policy add on public.p2_g_15_leave_applications for insert to authenticated
  with check (private.owns(employee_id) or private.authorize_employee('hr.leave.manage', employee_id));
create policy change on public.p2_g_15_leave_applications for update to authenticated
  using (private.owns(employee_id) or private.authorize_employee('hr.leave.manage', employee_id))
  with check (private.owns(employee_id) or private.authorize_employee('hr.leave.manage', employee_id));

alter table public.p2_g_16_holidays enable row level security;
revoke all on public.p2_g_16_holidays from anon, authenticated;
grant select, delete on public.p2_g_16_holidays to authenticated;
grant insert (company_id, holiday_date, name, branch_id, optional) on public.p2_g_16_holidays to authenticated;
grant update (holiday_date, name, branch_id, optional) on public.p2_g_16_holidays to authenticated;
create policy read on public.p2_g_16_holidays for select to authenticated using (private.is_member(company_id));
create policy add on public.p2_g_16_holidays for insert to authenticated with check (private.authorize('hr.leave.manage', company_id));
create policy change on public.p2_g_16_holidays for update to authenticated using (private.authorize('hr.leave.manage', company_id)) with check (private.authorize('hr.leave.manage', company_id));
create policy remove on public.p2_g_16_holidays for delete to authenticated using (private.authorize('hr.leave.manage', company_id));

alter table public.p2_g_17_overtime enable row level security;
revoke all on public.p2_g_17_overtime from anon, authenticated;
grant select on public.p2_g_17_overtime to authenticated;
grant insert (company_id, employee_id, work_date, hours, rate, reason) on public.p2_g_17_overtime to authenticated;
grant update (work_date, hours, rate, reason) on public.p2_g_17_overtime to authenticated;
create policy read on public.p2_g_17_overtime for select to authenticated
  using (private.p2_g_sees('hr.attendance.read', employee_id) or private.authorize_employee('hr.attendance.approve', employee_id));
create policy add on public.p2_g_17_overtime for insert to authenticated
  with check (private.owns(employee_id) or private.authorize_employee('hr.attendance.manage', employee_id) or private.p2_g_manages(employee_id));
create policy change on public.p2_g_17_overtime for update to authenticated
  using (private.owns(employee_id) or private.authorize_employee('hr.attendance.manage', employee_id))
  with check (private.owns(employee_id) or private.authorize_employee('hr.attendance.manage', employee_id));

-- ------------------------------------------------------------ one approval function
-- p_kind: leave, correction, overtime, shift, manpower. p_decision: approved, rejected, cancelled.
create function public.p2_g_decide(p_kind text, p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid; v_emp uuid; v_status text; v_owner boolean; v_approver boolean; v_title text; v_link text;
  lv public.p2_g_15_leave_applications; cr public.p2_g_12_attendance_corrections; sa public.p2_g_10_shift_assignments; mp public.p2_g_03_manpower_requests;
  t public.p2_g_13_leave_types; left_days numeric; d date;
begin
  if p_decision not in ('approved', 'rejected', 'cancelled') then raise exception 'Unknown decision.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for rejecting.'; end if;

  if p_kind = 'leave' then
    select * into lv from public.p2_g_15_leave_applications where id = p_id for update;
    v_company := lv.company_id; v_emp := lv.employee_id; v_status := lv.status;
    v_approver := private.authorize_employee('hr.leave.approve', v_emp) or private.p2_g_manages(v_emp);
    v_owner := private.owns(v_emp) or private.authorize_employee('hr.leave.manage', v_emp);
    v_link := '/hr/leave/applications?id=' || p_id;
  elsif p_kind = 'correction' then
    select * into cr from public.p2_g_12_attendance_corrections where id = p_id for update;
    v_company := cr.company_id; v_emp := cr.employee_id; v_status := cr.status;
    v_approver := private.authorize_employee('hr.attendance.approve', v_emp) or private.p2_g_manages(v_emp);
    v_owner := private.owns(v_emp) or private.authorize_employee('hr.attendance.manage', v_emp);
    v_link := '/hr/attendance/corrections?id=' || p_id;
  elsif p_kind = 'overtime' then
    select company_id, employee_id, status into v_company, v_emp, v_status from public.p2_g_17_overtime where id = p_id for update;
    v_approver := private.authorize_employee('hr.attendance.approve', v_emp) or private.p2_g_manages(v_emp);
    v_owner := private.owns(v_emp) or private.authorize_employee('hr.attendance.manage', v_emp);
    v_link := '/hr/attendance/overtime?id=' || p_id;
  elsif p_kind = 'shift' then
    select * into sa from public.p2_g_10_shift_assignments where id = p_id for update;
    v_company := sa.company_id; v_emp := sa.employee_id; v_status := sa.status;
    v_approver := case when v_emp is not null then private.authorize_employee('hr.attendance.approve', v_emp)
                       else private.authorize('hr.attendance.approve', v_company, null, sa.department_id) end;
    v_owner := sa.created_by = auth.uid() or (v_emp is not null and private.authorize_employee('hr.attendance.manage', v_emp));
    v_link := '/hr/attendance/shift-assignments?id=' || p_id;
  elsif p_kind = 'manpower' then
    select * into mp from public.p2_g_03_manpower_requests where id = p_id for update;
    v_company := mp.company_id; v_status := mp.status;
    v_approver := private.authorize('hr.recruit.approve', v_company, mp.branch_id, mp.department_id);
    v_owner := mp.created_by = auth.uid() or private.authorize('hr.recruit.manage', v_company, mp.branch_id, mp.department_id);
    v_link := '/hr/recruitment/requests?id=' || p_id;
  else
    raise exception 'Unknown request kind.';
  end if;
  if v_company is null then raise exception 'Request not found.'; end if;

  if p_decision = 'cancelled' then
    if not coalesce(v_owner, false) then raise exception 'You are not allowed to cancel this.' using errcode = '42501'; end if;
    -- Approved leave can still be cancelled before it starts; anything else only while it waits.
    if not (v_status = 'submitted' or (p_kind = 'leave' and v_status = 'approved' and lv.from_date > current_date)) then
      raise exception 'This can no longer be cancelled.';
    end if;
  else
    if not coalesce(v_approver, false) then raise exception 'You are not allowed to approve or reject this.' using errcode = '42501'; end if;
    if (v_emp is not null and private.owns(v_emp)) or (p_kind = 'manpower' and mp.created_by = auth.uid()) then
      raise exception 'You cannot decide your own request.' using errcode = '42501';
    end if;
    if v_status <> 'submitted' then raise exception 'This has already been decided.'; end if;
  end if;

  -- What an approval changes elsewhere.
  if p_kind = 'leave' and p_decision = 'approved' then
    select * into t from public.p2_g_13_leave_types where id = lv.leave_type_id;
    if t.annual_quota is not null then
      left_days := coalesce((select b.opening + b.allotted + b.adjustment from public.p2_g_14_leave_balances b
                             where b.employee_id = v_emp and b.leave_type_id = t.id and b.year = extract(year from lv.from_date)::int), 0)
                   - private.p2_g_leave_used(v_emp, t.id, extract(year from lv.from_date)::int);
      if lv.days > left_days then raise exception 'Only % day(s) of % are left for %.', greatest(left_days, 0), t.name, extract(year from lv.from_date)::int; end if;
    end if;
    for d in select g::date from generate_series(lv.from_date, lv.to_date, interval '1 day') g loop
      -- A day already marked present stays present; holidays and weekly offs are not leave days.
      if private.p2_g_working_days(v_emp, d, d) > 0
         and not exists (select 1 from public.p2_g_11_attendance a where a.employee_id = v_emp and a.work_date = d and a.status in ('present', 'half_day')) then
        perform private.p2_g_attendance_put(v_emp, d, case when lv.half_day then 'half_day' else 'on_leave' end, null, null, 'leave', t.name || ' (approved leave)');
      end if;
    end loop;
  elsif p_kind = 'leave' and p_decision = 'cancelled' and v_status = 'approved' then
    delete from public.p2_g_11_attendance where employee_id = v_emp and source = 'leave' and work_date between lv.from_date and lv.to_date;
  elsif p_kind = 'correction' and p_decision = 'approved' then
    perform private.p2_g_attendance_put(v_emp, cr.work_date, cr.requested_status, cr.in_time, cr.out_time, 'correction', 'Correction: ' || cr.reason);
  end if;

  if p_kind = 'leave' then update public.p2_g_15_leave_applications set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_comment = coalesce(p_comment, '') where id = p_id;
  elsif p_kind = 'correction' then update public.p2_g_12_attendance_corrections set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_comment = coalesce(p_comment, '') where id = p_id;
  elsif p_kind = 'overtime' then update public.p2_g_17_overtime set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_comment = coalesce(p_comment, '') where id = p_id;
  elsif p_kind = 'shift' then update public.p2_g_10_shift_assignments set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_comment = coalesce(p_comment, '') where id = p_id;
  else update public.p2_g_03_manpower_requests set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_comment = coalesce(p_comment, '') where id = p_id;
  end if;

  if p_decision <> 'cancelled' then
    v_title := initcap(p_kind) || ' request ' || p_decision || case when btrim(coalesce(p_comment, '')) <> '' then ': ' || left(p_comment, 80) else '' end;
    if v_emp is not null then perform private.p2_g_notify_employee(v_emp, v_title, v_link);
    elsif p_kind = 'manpower' then perform private.notify(mp.created_by, v_company, v_title, v_link);
    end if;
  end if;
end $$;
revoke execute on function public.p2_g_decide(text, uuid, text, text) from public, anon;
grant execute on function public.p2_g_decide(text, uuid, text, text) to authenticated;

-- ------------------------------------------------------------ standard leave types and a General shift for every company
create function private.p2_g_company_defaults(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.p2_g_13_leave_types (company_id, code, name, annual_quota, paid, carry_forward, max_carry, allow_half_day)
  select p_company, t.code, t.name, t.quota, t.paid, t.carry, t.max_carry, t.half
  from (values
    ('CL', 'Casual leave', 12::numeric, true, false, 0::numeric, true),
    ('SL', 'Sick leave', 12::numeric, true, false, 0::numeric, true),
    ('EL', 'Earned leave', 15::numeric, true, true, 30::numeric, false),
    ('LWP', 'Leave without pay', null::numeric, false, false, 0::numeric, true)
  ) as t (code, name, quota, paid, carry, max_carry, half)
  where not exists (select 1 from public.p2_g_13_leave_types x where x.company_id = p_company and lower(x.code) = lower(t.code));
  insert into public.p2_g_09_shifts (company_id, code, name, start_time, end_time, break_minutes, grace_minutes, weekly_off, ot_eligible, is_default)
  select p_company, 'GEN', 'General shift', '09:30', '18:00', 30, 10, '{0}', true, not exists (select 1 from public.p2_g_09_shifts d where d.company_id = p_company and d.is_default)
  where not exists (select 1 from public.p2_g_09_shifts s where s.company_id = p_company and lower(s.code) = 'gen');
end $$;
create function private.p2_g_on_company() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.p2_g_company_defaults(new.id); return new; end $$;
revoke execute on function private.p2_g_company_defaults(uuid), private.p2_g_on_company() from public, anon, authenticated;
create trigger p2_g_hr_defaults after insert on public.companies for each row execute function private.p2_g_on_company();
select private.p2_g_company_defaults(id) from public.companies;

commit;
