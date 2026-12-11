-- Department G, G06 (file p2_g_06_payroll.sql), after run_p2_g_05.sql. Run once, in order.
begin;
-- Department G (Person 2), G8: payroll coordination. HR prepares the monthly payroll inputs; Finance (Department E) pays and accounts.
--   p2_g_18_salary_structures  salary basis of an employee from a date, with bank and statutory numbers (confidential)
--   p2_g_19_salary_components  allowances and deductions of a structure: fixed amounts or a percentage of basic
--   p2_g_20_payroll_runs       one per month: draft, submitted, approved, sent to Finance
--   p2_g_21_payroll_lines      per employee: attendance, leave and overtime inputs, earned gross, adjustments, net, payslip document
-- This is not a second payroll or accounting system: there are no ledgers, payments or vouchers here. When Department E is built,
-- it reads approved runs (status sent_to_finance) and their lines; Accountant already holds hr.payroll.read for that hand-off.
-- Reuses: employees, p2_g_11_attendance, p2_g_15_leave_applications, p2_g_17_overtime, documents (payslips, entity type employee).
-- No audit trigger on these tables: the shared activity history copies values, and salaries must not appear there.

-- ------------------------------------------------------------ p2_g_18_salary_structures
create table public.p2_g_18_salary_structures (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  effective_from date not null,
  effective_to date,
  basic numeric not null check (basic >= 0),
  payment_mode text not null default 'bank' check (payment_mode in ('bank', 'cash', 'cheque')),
  bank_name text not null default '',
  bank_account text not null default '',
  ifsc text not null default '',
  pan text not null default '',
  uan text not null default '',
  esic_no text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (employee_id, effective_from),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  check (effective_to is null or effective_to >= effective_from)
);

-- ------------------------------------------------------------ p2_g_19_salary_components
create table public.p2_g_19_salary_components (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  structure_id uuid not null,
  name text not null check (btrim(name) <> ''),
  kind text not null default 'earning' check (kind in ('earning', 'deduction')),
  calc text not null default 'fixed' check (calc in ('fixed', 'percent_of_basic')),
  value numeric not null default 0 check (value >= 0),
  seq int not null default 10,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (structure_id, company_id) references public.p2_g_18_salary_structures (id, company_id) on delete cascade
);
create index on public.p2_g_19_salary_components (structure_id);

-- ------------------------------------------------------------ p2_g_20_payroll_runs
create table public.p2_g_20_payroll_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  month date not null check (extract(day from month) = 1),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'sent_to_finance')),
  notes text not null default '',
  prepared_at timestamptz, prepared_by uuid,
  submitted_at timestamptz, submitted_by uuid,
  decided_at timestamptz, decided_by uuid, decision_comment text not null default '',
  sent_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (company_id, month)
);

-- ------------------------------------------------------------ p2_g_21_payroll_lines
create table public.p2_g_21_payroll_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  run_id uuid not null,
  employee_id uuid not null,
  days_in_month int not null,
  present_days numeric not null default 0,
  half_days numeric not null default 0,
  weekly_off_days numeric not null default 0,
  holiday_days numeric not null default 0,
  paid_leave_days numeric not null default 0,
  unpaid_leave_days numeric not null default 0,
  absent_days numeric not null default 0,
  unmarked_days numeric not null default 0,
  payable_days numeric not null default 0,
  ot_hours numeric not null default 0,
  fixed_gross numeric not null default 0,
  earned_gross numeric not null default 0,
  ot_amount numeric not null default 0,
  deductions numeric not null default 0,
  other_additions numeric not null default 0 check (other_additions >= 0),
  other_deductions numeric not null default 0 check (other_deductions >= 0),
  adjustment_note text not null default '',
  net_pay numeric not null default 0,
  payslip_document_id uuid references public.documents (id),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (run_id, employee_id),
  foreign key (run_id, company_id) references public.p2_g_20_payroll_runs (id, company_id) on delete cascade,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_21_payroll_lines (employee_id);

-- ------------------------------------------------------------ triggers
-- A new structure ends the previous open one the day before.
create function private.p2_g_structure_close() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.p2_g_18_salary_structures set effective_to = new.effective_from - 1
  where employee_id = new.employee_id and id <> new.id and effective_from < new.effective_from and (effective_to is null or effective_to >= new.effective_from);
  return new;
end $$;

-- Adjustments change the net; only a draft run can be changed, except attaching the payslip.
create function private.p2_g_line_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare st text;
begin
  select status into st from public.p2_g_20_payroll_runs where id = new.run_id;
  if (new.other_additions, new.other_deductions, new.adjustment_note) is distinct from (old.other_additions, old.other_deductions, old.adjustment_note) and st <> 'draft' then
    raise exception 'Adjustments can only be changed while the run is a draft.';
  end if;
  new.net_pay := round(new.earned_gross + new.ot_amount + new.other_additions - new.deductions - new.other_deductions, 2);
  return new;
end $$;

create function private.p2_g_run_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'draft'; new.prepared_at := null; new.submitted_at := null; new.decided_at := null; new.sent_at := null; return new;
  end if;
  if (new.status, new.prepared_at, new.submitted_at, new.decided_at, new.sent_at) is distinct from (old.status, old.prepared_at, old.submitted_at, old.decided_at, old.sent_at) then
    raise exception 'Use the payroll actions to change the status.';
  end if;
  return new;
end $$;
revoke execute on function private.p2_g_structure_close(), private.p2_g_line_guard(), private.p2_g_run_guard() from public;

create trigger touch before insert or update on public.p2_g_18_salary_structures for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_18_salary_structures for each row execute function private.keep_fixed('company_id', 'employee_id');
create trigger zz_close after insert on public.p2_g_18_salary_structures for each row execute function private.p2_g_structure_close();
create trigger touch before insert or update on public.p2_g_19_salary_components for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_19_salary_components for each row execute function private.keep_fixed('company_id', 'structure_id');
create trigger touch before insert or update on public.p2_g_20_payroll_runs for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_20_payroll_runs for each row execute function private.keep_fixed('company_id', 'month');
create trigger zz_guard before insert or update on public.p2_g_20_payroll_runs for each row execute function private.p2_g_run_guard();
create trigger touch before insert or update on public.p2_g_21_payroll_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_21_payroll_lines for each row execute function private.keep_fixed('company_id', 'run_id', 'employee_id');
create trigger zz_guard before update on public.p2_g_21_payroll_lines for each row execute function private.p2_g_line_guard();

-- ------------------------------------------------------------ row level security
alter table public.p2_g_18_salary_structures enable row level security;
revoke all on public.p2_g_18_salary_structures from anon, authenticated;
grant select on public.p2_g_18_salary_structures to authenticated;
grant insert (company_id, employee_id, effective_from, effective_to, basic, payment_mode, bank_name, bank_account, ifsc, pan, uan, esic_no, note) on public.p2_g_18_salary_structures to authenticated;
grant update (effective_to, basic, payment_mode, bank_name, bank_account, ifsc, pan, uan, esic_no, note) on public.p2_g_18_salary_structures to authenticated;
-- Salary and bank details: payroll permission, or the employee's own.
create policy read on public.p2_g_18_salary_structures for select to authenticated using (private.authorize_employee('hr.payroll.read', employee_id) or private.owns(employee_id));
create policy add on public.p2_g_18_salary_structures for insert to authenticated with check (private.authorize_employee('hr.payroll.manage', employee_id));
create policy change on public.p2_g_18_salary_structures for update to authenticated
  using (private.authorize_employee('hr.payroll.manage', employee_id)) with check (private.authorize_employee('hr.payroll.manage', employee_id));

alter table public.p2_g_19_salary_components enable row level security;
revoke all on public.p2_g_19_salary_components from anon, authenticated;
grant select, delete on public.p2_g_19_salary_components to authenticated;
grant insert (company_id, structure_id, name, kind, calc, value, seq) on public.p2_g_19_salary_components to authenticated;
grant update (name, kind, calc, value, seq) on public.p2_g_19_salary_components to authenticated;
create policy read on public.p2_g_19_salary_components for select to authenticated using (exists (select 1 from public.p2_g_18_salary_structures s where s.id = structure_id));
create policy add on public.p2_g_19_salary_components for insert to authenticated
  with check (exists (select 1 from public.p2_g_18_salary_structures s where s.id = structure_id and private.authorize_employee('hr.payroll.manage', s.employee_id)));
create policy change on public.p2_g_19_salary_components for update to authenticated
  using (exists (select 1 from public.p2_g_18_salary_structures s where s.id = structure_id and private.authorize_employee('hr.payroll.manage', s.employee_id)))
  with check (exists (select 1 from public.p2_g_18_salary_structures s where s.id = structure_id and private.authorize_employee('hr.payroll.manage', s.employee_id)));
create policy remove on public.p2_g_19_salary_components for delete to authenticated
  using (exists (select 1 from public.p2_g_18_salary_structures s where s.id = structure_id and private.authorize_employee('hr.payroll.manage', s.employee_id)));

alter table public.p2_g_20_payroll_runs enable row level security;
revoke all on public.p2_g_20_payroll_runs from anon, authenticated;
grant select on public.p2_g_20_payroll_runs to authenticated;
grant insert (company_id, month, notes) on public.p2_g_20_payroll_runs to authenticated;
grant update (notes) on public.p2_g_20_payroll_runs to authenticated;
-- Employees also see the month of a released run that has their own line (for their payslip).
create policy read on public.p2_g_20_payroll_runs for select to authenticated using (private.authorize('hr.payroll.read', company_id) or private.authorize('hr.payroll.manage', company_id)
  or (status in ('approved', 'sent_to_finance') and exists (select 1 from public.p2_g_21_payroll_lines l where l.run_id = p2_g_20_payroll_runs.id and private.owns(l.employee_id))));
create policy add on public.p2_g_20_payroll_runs for insert to authenticated with check (private.authorize('hr.payroll.manage', company_id));
create policy change on public.p2_g_20_payroll_runs for update to authenticated using (private.authorize('hr.payroll.manage', company_id)) with check (private.authorize('hr.payroll.manage', company_id));

alter table public.p2_g_21_payroll_lines enable row level security;
revoke all on public.p2_g_21_payroll_lines from anon, authenticated;
grant select on public.p2_g_21_payroll_lines to authenticated;
grant update (other_additions, other_deductions, adjustment_note, payslip_document_id) on public.p2_g_21_payroll_lines to authenticated;
-- The employee sees their own line once the month is approved (the run itself stays hidden from them).
create function private.p2_g_run_released(p_run uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.p2_g_20_payroll_runs r where r.id = p_run and r.status in ('approved', 'sent_to_finance'))
$$;
revoke execute on function private.p2_g_run_released(uuid) from public;
grant execute on function private.p2_g_run_released(uuid) to authenticated;
create policy read on public.p2_g_21_payroll_lines for select to authenticated using (
  private.authorize_employee('hr.payroll.read', employee_id) or (private.owns(employee_id) and private.p2_g_run_released(run_id)));
create policy change on public.p2_g_21_payroll_lines for update to authenticated
  using (private.authorize_employee('hr.payroll.manage', employee_id)) with check (private.authorize_employee('hr.payroll.manage', employee_id));

-- ------------------------------------------------------------ prepare the month
-- Builds one line per employee with a salary structure in the month, from attendance, approved leave and approved overtime.
-- Unmarked days are paid; mark them absent to deduct. Gross is prorated by payable days; overtime is basic per hour (8 h day) times hours times rate.
create function public.p2_g_payroll_prepare(p_run uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r public.p2_g_20_payroll_runs; m0 date; m1 date; dim int; n int;
begin
  select * into r from public.p2_g_20_payroll_runs where id = p_run for update;
  if r.id is null or not private.authorize('hr.payroll.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft run can be prepared again.'; end if;
  m0 := r.month; m1 := (r.month + interval '1 month')::date - 1; dim := m1 - m0 + 1;
  delete from public.p2_g_21_payroll_lines where run_id = r.id;

  insert into public.p2_g_21_payroll_lines (company_id, run_id, employee_id, days_in_month, present_days, half_days, weekly_off_days, holiday_days,
    paid_leave_days, unpaid_leave_days, absent_days, unmarked_days, payable_days, ot_hours, fixed_gross, earned_gross, ot_amount, deductions, net_pay)
  select r.company_id, r.id, x.employee_id, dim, x.present, x.half, x.wo, x.hol, x.paid_leave, x.unpaid_leave, x.absent,
    greatest(0, dim - x.marked), x.payable, x.ot_hours, x.fixed_gross,
    round(x.fixed_gross * x.payable / dim, 2),
    round(x.ot_value * x.basic / dim / 8, 2),
    x.deductions,
    round(x.fixed_gross * x.payable / dim, 2) + round(x.ot_value * x.basic / dim / 8, 2) - x.deductions
  from (
    select s.employee_id, s.basic,
      a.present, a.half, a.wo, a.hol, a.absent, a.marked, l.paid_leave, l.unpaid_leave,
      -- Loss of pay: absent days, unpaid leave and the unpaid half of half days (half days taken as approved leave are not counted twice).
      greatest(0, dim - a.absent - l.unpaid_leave - 0.5 * a.half) as payable,
      o.ot_hours, o.ot_value,
      s.basic + coalesce((select sum(case c.calc when 'fixed' then c.value else round(s.basic * c.value / 100, 2) end) from public.p2_g_19_salary_components c where c.structure_id = s.id and c.kind = 'earning'), 0) as fixed_gross,
      coalesce((select sum(case c.calc when 'fixed' then c.value else round(s.basic * c.value / 100, 2) end) from public.p2_g_19_salary_components c where c.structure_id = s.id and c.kind = 'deduction'), 0) as deductions
    from public.p2_g_18_salary_structures s
    join public.employees e on e.id = s.employee_id
    cross join lateral (
      select count(*) filter (where t.status = 'present') as present,
             count(*) filter (where t.status = 'half_day' and t.source <> 'leave') as half,
             count(*) filter (where t.status = 'weekly_off') as wo,
             count(*) filter (where t.status = 'holiday') as hol,
             count(*) filter (where t.status = 'absent') as absent,
             count(*) as marked
      from public.p2_g_11_attendance t where t.employee_id = s.employee_id and t.work_date between m0 and m1) a
    cross join lateral (
      select coalesce(sum(case when lt.paid then d.days end), 0) as paid_leave, coalesce(sum(case when not lt.paid then d.days end), 0) as unpaid_leave
      from public.p2_g_15_leave_applications la
      join public.p2_g_13_leave_types lt on lt.id = la.leave_type_id
      cross join lateral (select case when la.half_day then 0.5 else private.p2_g_working_days(la.employee_id, greatest(la.from_date, m0), least(la.to_date, m1)) end as days) d
      where la.employee_id = s.employee_id and la.status = 'approved' and la.from_date <= m1 and la.to_date >= m0) l
    cross join lateral (
      select coalesce(sum(ot.hours), 0) as ot_hours, coalesce(sum(ot.hours * ot.rate), 0) as ot_value
      from public.p2_g_17_overtime ot where ot.employee_id = s.employee_id and ot.status = 'approved' and ot.work_date between m0 and m1) o
    where s.company_id = r.company_id and s.effective_from <= m1 and (s.effective_to is null or s.effective_to >= m0)
      and (e.exit_date is null or e.exit_date >= m0) and (e.joining_date is null or e.joining_date <= m1)
      -- the structure in force at the end of the month (or the last one in it)
      and s.effective_from = (select max(s2.effective_from) from public.p2_g_18_salary_structures s2 where s2.employee_id = s.employee_id and s2.effective_from <= m1)
  ) x;
  get diagnostics n = row_count;
  update public.p2_g_20_payroll_runs set prepared_at = now(), prepared_by = auth.uid() where id = r.id;
  return n;
end $$;

-- submitted (by HR), approved or rejected (by an approver who did not prepare or submit it; rejected goes back to draft), sent_to_finance.
create function public.p2_g_payroll_set(p_run uuid, p_status text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.p2_g_20_payroll_runs; u record;
begin
  select * into r from public.p2_g_20_payroll_runs where id = p_run for update;
  if r.id is null then raise exception 'Payroll run not found.'; end if;
  if p_status = 'submitted' then
    if not private.authorize('hr.payroll.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if r.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
    if not exists (select 1 from public.p2_g_21_payroll_lines where run_id = r.id) then raise exception 'Prepare the inputs first.'; end if;
    update public.p2_g_20_payroll_runs set status = 'submitted', submitted_at = now(), submitted_by = auth.uid(), decision_comment = '' where id = r.id;
    for u in select distinct ura.user_id from public.user_role_assignments ura join public.role_permissions rp on rp.role_id = ura.role_id
             where ura.company_id = r.company_id and ura.revoked_at is null and rp.permission_key = 'hr.payroll.approve' loop
      perform private.notify(u.user_id, r.company_id, 'Payroll inputs for ' || to_char(r.month, 'Mon YYYY') || ' wait for approval', '/hr/payroll/runs?id=' || r.id);
    end loop;
  elsif p_status in ('approved', 'rejected') then
    if not private.authorize('hr.payroll.approve', r.company_id) then raise exception 'You are not allowed to approve payroll.' using errcode = '42501'; end if;
    if r.status <> 'submitted' then raise exception 'Only a submitted run can be decided.'; end if;
    if auth.uid() in (r.prepared_by, r.submitted_by) then raise exception 'Someone other than the person who prepared or submitted it must decide.' using errcode = '42501'; end if;
    if p_status = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for rejecting.'; end if;
    update public.p2_g_20_payroll_runs set status = case when p_status = 'approved' then 'approved' else 'draft' end,
      decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = r.id;
    perform private.notify(r.submitted_by, r.company_id, 'Payroll ' || to_char(r.month, 'Mon YYYY') || ' ' || p_status, '/hr/payroll/runs?id=' || r.id);
  elsif p_status = 'sent_to_finance' then
    if not (private.authorize('hr.payroll.manage', r.company_id) or private.authorize('hr.payroll.approve', r.company_id)) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if r.status <> 'approved' then raise exception 'Only an approved run can be sent to Finance.'; end if;
    update public.p2_g_20_payroll_runs set status = 'sent_to_finance', sent_at = now() where id = r.id;
  else
    raise exception 'Unknown action.';
  end if;
end $$;
revoke execute on function public.p2_g_payroll_prepare(uuid), public.p2_g_payroll_set(uuid, text, text) from public, anon;
grant execute on function public.p2_g_payroll_prepare(uuid), public.p2_g_payroll_set(uuid, text, text) to authenticated;

commit;
