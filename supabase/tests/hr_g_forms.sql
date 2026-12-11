-- Department G screens: each form's save sends exactly these columns (create: every field; edit: every field not fixed on edit).
-- Checks that the column grants and row rules accept what the screens send, and that the saved row reads back.
-- LOCAL scratch database only; never run on a live project. Everything is rolled back.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000101', 'hrm@test.local'), ('00000000-0000-0000-0000-000000000104', 'worker@test.local'), ('00000000-0000-0000-0000-000000000103', 'boss@test.local');
insert into public.roles (name) values ('Test Staff');
insert into public.user_role_assignments (user_id, role_id, company_id)
select u.id, r.id, '00000000-0000-0000-0000-00000000c0c0'
from (values ('00000000-0000-0000-0000-000000000101'::uuid, 'HR Manager'), ('00000000-0000-0000-0000-000000000104', 'Test Staff'), ('00000000-0000-0000-0000-000000000103', 'Test Staff')) as u (id, role)
join public.roles r on r.name = u.role;

create function pg_temp.who(u text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', case u when 'hrm' then '00000000-0000-0000-0000-000000000101' when 'worker' then '00000000-0000-0000-0000-000000000104'
    when 'boss' then '00000000-0000-0000-0000-000000000103' else '' end, true);
  if u <> 'pg' then execute 'set local role authenticated'; end if;
end $$;

do $$
declare
  co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; b1 constant uuid := '00000000-0000-0000-0000-00000000b001';
  dc uuid; des uuid; e_hrm uuid; e_boss uuid; e_worker uuid; x uuid; sh uuid; lt uuid; ss uuid; prog uuid; cyc uuid; req uuid;
begin
  perform pg_temp.who('pg');
  select d.id into dc from public.departments d where d.company_id = co and d.code = 'C';
  insert into public.designations (company_id, name) values (co, 'Fitter') returning designations.id into des;
  insert into public.employees (company_id, code, first_name, user_id, joining_date) values (co, '', 'Hema', '00000000-0000-0000-0000-000000000101', current_date - 400) returning employees.id into e_hrm;
  insert into public.employees (company_id, code, first_name, user_id, joining_date) values (co, '', 'Bharat', '00000000-0000-0000-0000-000000000103', current_date - 300) returning employees.id into e_boss;
  insert into public.employees (company_id, code, first_name, user_id, joining_date) values (co, '', 'Wasim', '00000000-0000-0000-0000-000000000104', current_date - 200) returning employees.id into e_worker;
  insert into public.employee_assignments (company_id, employee_id, branch_id, department_id, designation_id, reporting_manager_id, effective_from) values
    (co, e_hrm, b1, dc, des, null, current_date - 400), (co, e_boss, b1, dc, des, null, current_date - 300), (co, e_worker, b1, dc, des, e_boss, current_date - 200);

  perform pg_temp.who('hrm');
  -- Exits (HR form)
  insert into public.p2_g_08_separations (company_id, employee_id, kind, notice_date, last_working_day, reason, exit_interview, settlement_note)
  values (co, e_worker, 'resignation', current_date, current_date + 30, 'Relocating', '', '') returning p2_g_08_separations.id into x;
  update public.p2_g_08_separations set kind = 'resignation', notice_date = current_date, last_working_day = current_date + 25, reason = 'Relocating', exit_interview = 'Positive', settlement_note = 'Leave encashment 3 days' where p2_g_08_separations.id = x;
  perform pg_temp.ok('exit form saves and edits', (select last_working_day = current_date + 25 from public.p2_g_08_separations where p2_g_08_separations.id = x));
  perform public.p2_g_separation_set(x, 'withdrawn', '');
  -- Onboarding checklist (start, add item, tick)
  perform public.p2_g_checklist_start(e_worker, 'onboarding', null);
  insert into public.p2_g_07_checklist_items (company_id, employee_id, kind, separation_id, seq, item, category, owner_dept, due_on) values (co, e_worker, 'onboarding', null, 999, 'Safety shoes', 'asset', 'H', null) returning p2_g_07_checklist_items.id into x;
  update public.p2_g_07_checklist_items set status = 'done' where p2_g_07_checklist_items.id = x;
  update public.p2_g_07_checklist_items set note = 'Size 9' where p2_g_07_checklist_items.id = x;
  perform pg_temp.ok('checklist item is ticked with who and when', (select status = 'done' and done_at is not null from public.p2_g_07_checklist_items where p2_g_07_checklist_items.id = x));

  -- Shifts (with weekly off from its own panel)
  insert into public.p2_g_09_shifts (company_id, code, name, start_time, end_time, break_minutes, grace_minutes, ot_eligible, is_default, active) values (co, 'B', 'Second shift', '14:00', '22:00', 30, 10, true, false, true) returning p2_g_09_shifts.id into sh;
  update public.p2_g_09_shifts set code = 'B', name = 'Second shift', start_time = '14:00', end_time = '22:30', break_minutes = 30, grace_minutes = 5, ot_eligible = true, is_default = false, active = true where p2_g_09_shifts.id = sh;
  update public.p2_g_09_shifts set weekly_off = '{0,6}' where p2_g_09_shifts.id = sh;
  -- Shift assignment (employee chosen, department empty)
  insert into public.p2_g_10_shift_assignments (company_id, shift_id, employee_id, department_id, effective_from, effective_to, reason) values (co, sh, e_worker, null, current_date - 20, null, '') returning p2_g_10_shift_assignments.id into x;
  update public.p2_g_10_shift_assignments set shift_id = sh, effective_from = current_date - 20, effective_to = null, reason = 'Night crew' where p2_g_10_shift_assignments.id = x;
  perform pg_temp.ok('HR shift assignment is approved at once', (select status = 'approved' from public.p2_g_10_shift_assignments where p2_g_10_shift_assignments.id = x));
  -- Daily register
  perform public.p2_g_attendance_save(co, current_date - 1, jsonb_build_array(jsonb_build_object('employee_id', e_worker, 'status', 'present', 'in_time', '14:20', 'out_time', '22:30', 'note', '')));
  perform pg_temp.ok('register works out late minutes from the shift', (select late_minutes = 20 and shift_id = sh from public.p2_g_11_attendance where employee_id = e_worker and work_date = current_date - 1));
  perform pg_temp.ok('monthly summary has the day', (select count(*) >= 1 from public.p2_g_attendance_month(co, current_date - 1)));

  -- Leave types, holidays, balances
  insert into public.p2_g_13_leave_types (company_id, code, name, annual_quota, max_carry, paid, carry_forward, allow_half_day, needs_document, active) values (co, 'ML', 'Marriage leave', 3, 0, true, false, false, false, true) returning p2_g_13_leave_types.id into lt;
  update public.p2_g_13_leave_types set code = 'ML', name = 'Marriage leave', annual_quota = 5, max_carry = 0, paid = true, carry_forward = false, allow_half_day = false, needs_document = true, active = true where p2_g_13_leave_types.id = lt;
  insert into public.p2_g_16_holidays (company_id, holiday_date, name, branch_id, optional) values (co, current_date + 40, 'Founders day', null, false) returning p2_g_16_holidays.id into x;
  update public.p2_g_16_holidays set holiday_date = current_date + 41, name = 'Founders day', branch_id = null, optional = true where p2_g_16_holidays.id = x;
  delete from public.p2_g_16_holidays where p2_g_16_holidays.id = x;
  insert into public.p2_g_14_leave_balances (company_id, employee_id, leave_type_id, year, opening, allotted, adjustment, note) values (co, e_worker, lt, extract(year from current_date)::int, 0, 5, 0, '') returning p2_g_14_leave_balances.id into x;
  update public.p2_g_14_leave_balances set opening = 1, allotted = 5, adjustment = -0.5, note = 'Correction' where p2_g_14_leave_balances.id = x;
  perform pg_temp.ok('balance cell edit saves', public.p2_g_leave_available(e_worker, lt, extract(year from current_date)::int) = 5.5);

  -- Salary structure with a component
  insert into public.p2_g_18_salary_structures (company_id, employee_id, effective_from, effective_to, basic, payment_mode, bank_name, bank_account, ifsc, pan, uan, esic_no, note)
  values (co, e_worker, date_trunc('month', current_date)::date, null, 20000, 'bank', 'SBI', '1234567890', 'SBIN0000001', 'ABCDE1234F', '', '', '') returning p2_g_18_salary_structures.id into ss;
  update public.p2_g_18_salary_structures set effective_to = null, basic = 21000, payment_mode = 'bank', bank_name = 'SBI', bank_account = '1234567890', ifsc = 'SBIN0000001', pan = 'ABCDE1234F', uan = '1001', esic_no = '', note = '' where p2_g_18_salary_structures.id = ss;
  insert into public.p2_g_19_salary_components (company_id, structure_id, name, kind, calc, value, seq) values (co, ss, 'HRA', 'earning', 'percent_of_basic', 40, 10) returning p2_g_19_salary_components.id into x;
  update public.p2_g_19_salary_components set name = 'HRA', kind = 'earning', calc = 'percent_of_basic', value = 50, seq = 10 where p2_g_19_salary_components.id = x;
  -- Payroll month: start, prepare, adjust a line
  insert into public.p2_g_20_payroll_runs (company_id, month) values (co, date_trunc('month', current_date)::date) returning p2_g_20_payroll_runs.id into x;
  perform public.p2_g_payroll_prepare(x);
  update public.p2_g_21_payroll_lines set other_additions = 100, other_deductions = 0, adjustment_note = 'Bonus' where run_id = x;
  perform pg_temp.ok('payroll line adjustment saves', (select other_additions = 100 from public.p2_g_21_payroll_lines where run_id = x));

  -- Training programme with a participant (child list edit leaves the employee out)
  insert into public.p2_g_22_training_programs (company_id, title, category, status, department_id, skill, mode, trainer, provider, venue, starts_on, ends_on, hours, need)
  values (co, 'Lathe basics', 'technical', 'planned', dc, 'Lathe', 'internal', 'Mr Joshi', '', 'Shop 2', current_date, current_date, 8, '') returning p2_g_22_training_programs.id into prog;
  update public.p2_g_22_training_programs set title = 'Lathe basics', category = 'technical', status = 'ongoing', department_id = dc, skill = 'Lathe', mode = 'internal', trainer = 'Mr Joshi', provider = '', venue = 'Shop 2', starts_on = current_date, ends_on = current_date, hours = 8, need = '' where p2_g_22_training_programs.id = prog;
  insert into public.p2_g_23_training_participants (company_id, program_id, employee_id, status, score, completed_on, feedback) values (co, prog, e_worker, 'assigned', null, null, '') returning p2_g_23_training_participants.id into x;
  update public.p2_g_23_training_participants set status = 'completed', score = 75, completed_on = current_date, feedback = 'Good' where p2_g_23_training_participants.id = x;
  -- Appraisal cycle
  insert into public.p2_g_25_appraisal_cycles (company_id, name, period_from, period_to, due_on, status) values (co, 'H1', current_date - 180, current_date, null, 'draft') returning p2_g_25_appraisal_cycles.id into cyc;
  update public.p2_g_25_appraisal_cycles set name = 'H1', period_from = current_date - 180, period_to = current_date, due_on = current_date + 14, status = 'draft' where p2_g_25_appraisal_cycles.id = cyc;
  perform public.p2_g_appraisal_start(cyc);
  update public.p2_g_26_appraisals set goals = 'Zero rework', reviewer_id = e_boss, hr_comment = '' where cycle_id = cyc and employee_id = e_worker;
  -- Helpdesk (HR form)
  insert into public.p2_g_27_hr_requests (company_id, employee_id, category, subject, priority, confidential, assigned_to, status, details, resolution)
  values (co, e_worker, 'documents_letters', 'Experience letter', 'normal', false, null, 'open', '', '') returning p2_g_27_hr_requests.id into req;
  update public.p2_g_27_hr_requests set category = 'documents_letters', subject = 'Experience letter', priority = 'normal', assigned_to = e_hrm, status = 'in_progress', details = '', resolution = '' where p2_g_27_hr_requests.id = req;
  insert into public.p2_g_28_hr_request_notes (company_id, request_id, note, internal) values (co, req, 'Checking dates', true);

  -- ---------------------------------------------------------------- employee self-service forms (employee left empty)
  perform pg_temp.who('worker');
  insert into public.p2_g_12_attendance_corrections (company_id, employee_id, work_date, requested_status, in_time, out_time, reason) values (co, null, current_date - 2, 'present', '14:00', '22:00', 'Forgot to punch') returning p2_g_12_attendance_corrections.id into x;
  update public.p2_g_12_attendance_corrections set requested_status = 'present', in_time = '14:05', out_time = '22:00', reason = 'Forgot to punch' where p2_g_12_attendance_corrections.id = x;
  perform pg_temp.ok('correction form fills the employee', (select employee_id = e_worker from public.p2_g_12_attendance_corrections where p2_g_12_attendance_corrections.id = x));
  insert into public.p2_g_17_overtime (company_id, employee_id, work_date, hours, rate, reason) values (co, null, current_date - 1, 1.5, '1.5', 'Urgent order') returning p2_g_17_overtime.id into x;
  update public.p2_g_17_overtime set work_date = current_date - 1, hours = 2, rate = '1.5', reason = 'Urgent order' where p2_g_17_overtime.id = x;
  insert into public.p2_g_15_leave_applications (company_id, employee_id, leave_type_id, from_date, to_date, half_day, reason) values (co, null, lt, current_date + 60, current_date + 61, false, 'Wedding') returning p2_g_15_leave_applications.id into x;
  update public.p2_g_15_leave_applications set leave_type_id = lt, from_date = current_date + 60, to_date = current_date + 62, half_day = false, reason = 'Wedding' where p2_g_15_leave_applications.id = x;
  perform pg_temp.ok('leave form fills the employee and counts days', (select employee_id = e_worker and days > 0 from public.p2_g_15_leave_applications where p2_g_15_leave_applications.id = x));
  insert into public.p2_g_10_shift_assignments (company_id, shift_id, employee_id, department_id, effective_from, effective_to, reason) values (co, sh, e_worker, null, current_date + 5, null, 'Prefer evening') returning p2_g_10_shift_assignments.id into x;
  perform pg_temp.ok('an employee''s shift change is a request', (select status = 'submitted' from public.p2_g_10_shift_assignments where p2_g_10_shift_assignments.id = x));
  insert into public.p2_g_24_employee_skills (company_id, employee_id, name, kind, level, institution, acquired_on, valid_until, verified, note) values (co, null, 'ITI Fitter', 'qualification', 'intermediate', 'ITI Pune', null, null, false, '') returning p2_g_24_employee_skills.id into x;
  update public.p2_g_24_employee_skills set name = 'ITI Fitter', kind = 'qualification', level = 'advanced', institution = 'ITI Pune', acquired_on = null, valid_until = null, verified = false, note = '' where p2_g_24_employee_skills.id = x;
  insert into public.p2_g_22_training_programs (company_id, title, category, status, department_id, skill, mode, trainer, provider, venue, starts_on, ends_on, hours, need)
  values (co, 'CNC programming', 'technical', 'planned', null, '', 'external', '', '', '', null, null, null, 'New machine arriving') returning p2_g_22_training_programs.id into x;
  perform pg_temp.ok('an employee''s programme is a proposal', (select status = 'proposed' from public.p2_g_22_training_programs where p2_g_22_training_programs.id = x));
  insert into public.p2_g_27_hr_requests (company_id, category, subject, priority, confidential, details) values (co, 'payroll', 'Wrong PF number', 'high', true, 'On my payslip') returning p2_g_27_hr_requests.id into x;
  update public.p2_g_27_hr_requests set subject = 'Wrong PF number', details = 'On my last payslip' where p2_g_27_hr_requests.id = x;
  insert into public.p2_g_28_hr_request_notes (company_id, request_id, note, internal) values (co, x, 'Attached a photo', false);
  perform pg_temp.ok('employee sees own request but not HR''s internal note on the other', pg_temp.n('select count(*) from public.p2_g_28_hr_request_notes where internal') = 0);
  insert into public.p2_g_02_employee_contacts (company_id, employee_id, name, relation, phone, alt_phone, address, is_primary) values (co, e_worker, 'Ayesha', 'Spouse', '99999 00000', '', '', true) returning p2_g_02_employee_contacts.id into x;
  update public.p2_g_02_employee_contacts set name = 'Ayesha Khan', relation = 'Spouse', phone = '99999 00000', alt_phone = '', address = '', is_primary = true where p2_g_02_employee_contacts.id = x;
  update public.p2_g_26_appraisals set achievements = 'No rework in March', self_rating = 4, self_comments = '' where cycle_id = cyc and employee_id = e_worker;
  perform public.p2_g_appraisal_step((select a.id from public.p2_g_26_appraisals a where a.cycle_id = cyc and a.employee_id = e_worker), 'self_submit', '');
  insert into public.p2_g_08_separations (company_id, kind, notice_date, last_working_day, reason) values (co, 'resignation', current_date, current_date + 30, 'Higher studies');
  perform pg_temp.ok('resignation from My HR is recorded for the employee', (select count(*) = 1 from public.p2_g_08_separations where status = 'submitted'));

  -- the reviewer's part of the appraisal
  perform pg_temp.who('boss');
  update public.p2_g_26_appraisals set manager_rating = 4, manager_feedback = 'Reliable', final_rating = 4 where cycle_id = cyc and employee_id = e_worker;
  perform public.p2_g_appraisal_step((select a.id from public.p2_g_26_appraisals a where a.cycle_id = cyc and a.employee_id = e_worker), 'manager_submit', '');
  perform pg_temp.ok('reviewer submits the review', (select status = 'submitted' from public.p2_g_26_appraisals where cycle_id = cyc and employee_id = e_worker));
  raise notice 'all Department G form checks passed';
end $$;
rollback;
