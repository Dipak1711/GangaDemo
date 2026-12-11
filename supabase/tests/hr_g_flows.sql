-- Department G checks: the main HR workflows and who may see what. LOCAL scratch database only; never run on a live project.
-- Runs after the Department C fixture (company, branches, sales and production users). Everything is rolled back.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
-- Five more people: HR manager, HR executive, a production supervisor, a production worker, a director.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000101', 'hrm@test.local'), ('00000000-0000-0000-0000-000000000102', 'hre@test.local'),
  ('00000000-0000-0000-0000-000000000103', 'boss@test.local'), ('00000000-0000-0000-0000-000000000104', 'worker@test.local'),
  ('00000000-0000-0000-0000-000000000105', 'dir@test.local');
insert into public.roles (name) values ('Test Staff');
insert into public.user_role_assignments (user_id, role_id, company_id)
select u.id, r.id, '00000000-0000-0000-0000-00000000c0c0'
from (values ('00000000-0000-0000-0000-000000000101'::uuid, 'HR Manager'), ('00000000-0000-0000-0000-000000000102', 'HR Executive'),
             ('00000000-0000-0000-0000-000000000103', 'Test Staff'), ('00000000-0000-0000-0000-000000000104', 'Test Staff'),
             ('00000000-0000-0000-0000-000000000105', 'Director')) as u (id, role)
join public.roles r on r.name = u.role;

create function pg_temp.who(u text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', case u when 'hrm' then '00000000-0000-0000-0000-000000000101' when 'hre' then '00000000-0000-0000-0000-000000000102'
    when 'boss' then '00000000-0000-0000-0000-000000000103' when 'worker' then '00000000-0000-0000-0000-000000000104' when 'dir' then '00000000-0000-0000-0000-000000000105'
    when 'sales' then '00000000-0000-0000-0000-0000000000d1' when 'mgr' then '00000000-0000-0000-0000-0000000000b1' else '' end, true);
  if u <> 'pg' then execute 'set local role authenticated'; end if;
end $$;

do $$
declare
  co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; b1 constant uuid := '00000000-0000-0000-0000-00000000b001';
  dc uuid; dg uuid; db uuid; des uuid; e_hrm uuid; e_boss uuid; e_worker uuid; e_new uuid;
  mpr uuid; job uuid; cand uuid; cand2 uuid; iv uuid; corr uuid; lv uuid; lv2 uuid; ot uuid; st uuid; run uuid; prog uuid; part uuid; cyc uuid; apr uuid;
  req uuid; sep uuid; mon date := date_trunc('week', current_date + 7)::date; s jsonb; n bigint; msg text;
begin
  perform pg_temp.who('pg');
  select id into dc from public.departments where company_id = co and code = 'C';
  select id into dg from public.departments where company_id = co and code = 'G';
  select id into db from public.departments where company_id = co and code = 'B';
  insert into public.designations (company_id, name) values (co, 'Operator') returning id into des;
  insert into public.employees (company_id, code, first_name, last_name, user_id, joining_date, work_email) values
    (co, '', 'Hema', 'Rao', '00000000-0000-0000-0000-000000000101', current_date - 400, 'hema@test.local') returning id into e_hrm;
  insert into public.employees (company_id, code, first_name, last_name, user_id, joining_date) values (co, '', 'Bharat', 'Shah', '00000000-0000-0000-0000-000000000103', current_date - 300) returning id into e_boss;
  insert into public.employees (company_id, code, first_name, last_name, user_id, joining_date, work_phone) values
    (co, '', 'Wasim', 'Khan', '00000000-0000-0000-0000-000000000104', current_date - 200, '98250 11111') returning id into e_worker;
  insert into public.employee_assignments (company_id, employee_id, branch_id, department_id, designation_id, reporting_manager_id, effective_from) values
    (co, e_hrm, b1, dg, des, null, current_date - 400), (co, e_boss, b1, dc, des, null, current_date - 300), (co, e_worker, b1, dc, des, e_boss, current_date - 200);

  -- ---------------------------------------------------------------- G1 profile
  perform pg_temp.who('hrm');
  insert into public.p2_g_01_employee_profiles (employee_id, company_id, employment_type) values (e_worker, co, 'permanent');
  perform pg_temp.refused('HR cannot mark someone resigned directly', pg_temp.fails(format('update public.p2_g_01_employee_profiles set hr_status = %L where employee_id = %L', 'resigned', e_worker)), 'completing the exit');
  perform pg_temp.who('worker');
  insert into public.p2_g_02_employee_contacts (company_id, employee_id, name, relation, phone) values (co, e_worker, 'Ayesha Khan', 'Spouse', '99999 00000');
  perform pg_temp.ok('employee adds and sees own emergency contact', pg_temp.n('select count(*) from public.p2_g_02_employee_contacts') = 1);
  perform pg_temp.who('boss');
  perform pg_temp.ok('manager does not see private emergency contacts', pg_temp.n('select count(*) from public.p2_g_02_employee_contacts') = 0);
  perform pg_temp.ok('manager sees report''s HR profile', pg_temp.n('select count(*) from public.p2_g_01_employee_profiles') = 1);

  -- ---------------------------------------------------------------- G2 recruitment
  perform pg_temp.who('hrm');
  insert into public.p2_g_03_manpower_requests (company_id, department_id, positions, reason) values (co, dc, 2, 'expansion') returning id into mpr;
  perform pg_temp.ok('request gets a number and waits', (select code like 'MPR-%' and status = 'submitted' from public.p2_g_03_manpower_requests where id = mpr));
  perform pg_temp.refused('nobody approves their own request', pg_temp.fails(format('select public.p2_g_decide(%L, %L, %L)', 'manpower', mpr, 'approved')), 'own');
  perform pg_temp.who('dir');
  perform public.p2_g_decide('manpower', mpr, 'approved');
  perform pg_temp.who('hrm');
  insert into public.p2_g_04_job_openings (company_id, request_id, title, department_id, designation_id, branch_id, vacancies) values (co, mpr, 'Welder', dc, des, b1, 1) returning id into job;
  insert into public.p2_g_05_candidates (company_id, opening_id, first_name, last_name, email, phone) values (co, job, 'Ravi', 'Patel', 'ravi@test.local', '90000 22222') returning id into cand;
  perform pg_temp.refused('the same email is not entered twice', pg_temp.fails(format('insert into public.p2_g_05_candidates (company_id, first_name, email) values (%L, %L, %L)', co, 'Ravi again', 'RAVI@test.local')), null);
  insert into public.p2_g_06_interviews (company_id, candidate_id, scheduled_at, interviewer_id) values (co, cand, now() + interval '1 day', e_boss) returning id into iv;
  perform pg_temp.ok('scheduling moves the candidate to interview', (select stage = 'interview' from public.p2_g_05_candidates where id = cand));
  perform pg_temp.who('boss');
  perform pg_temp.ok('interviewer sees the candidate', pg_temp.n('select count(*) from public.p2_g_05_candidates') = 1);
  update public.p2_g_06_interviews set status = 'completed', rating = 4, recommendation = 'proceed', feedback = 'Good welder' where id = iv;
  perform pg_temp.who('worker');
  perform pg_temp.ok('others do not see candidates', pg_temp.n('select count(*) from public.p2_g_05_candidates') = 0);
  perform pg_temp.who('hrm');
  perform pg_temp.refused('a candidate cannot be marked joined by hand', pg_temp.fails(format('update public.p2_g_05_candidates set stage = %L where id = %L', 'joined', cand)), 'Hire');
  update public.p2_g_05_candidates set stage = 'offer_accepted', offer_ctc = 300000 where id = cand;
  e_new := public.p2_g_hire(cand, b1, dc, des, e_boss, current_date, 'probation');
  perform pg_temp.ok('hiring creates the employee, post and profile', (select count(*) = 1 from public.employees e join public.employee_assignments a on a.employee_id = e.id
     join public.p2_g_01_employee_profiles p on p.employee_id = e.id where e.id = e_new and e.first_name = 'Ravi' and p.employment_type = 'probation'));
  perform pg_temp.ok('hiring starts the onboarding checklist', pg_temp.n(format('select count(*) from public.p2_g_07_checklist_items where employee_id = %L and kind = %L', e_new, 'onboarding')) = 12);
  perform pg_temp.ok('the opening is filled', (select status = 'filled' and filled = 1 from public.p2_g_04_job_openings where id = job));
  perform pg_temp.refused('a candidate is hired only once', pg_temp.fails(format('select public.p2_g_hire(%L, %L, %L, %L, null, current_date)', cand, b1, dc, des)), 'already');
  insert into public.p2_g_05_candidates (company_id, first_name, phone, stage) values (co, 'Wasim', '9825011111', 'selected') returning id into cand2;
  perform pg_temp.refused('no second employee for an existing phone number', pg_temp.fails(format('select public.p2_g_hire(%L, %L, %L, %L, null, current_date)', cand2, b1, dc, des)), 'already exists');
  perform pg_temp.ok('checklist items name the coordinating department', pg_temp.n(format('select count(*) from public.p2_g_07_checklist_items where employee_id = %L and owner_dept in (%L, %L)', e_new, 'H', 'I')) = 2);

  -- ---------------------------------------------------------------- G4/G5 attendance and shifts
  perform pg_temp.who('hre');
  perform public.p2_g_attendance_save(co, current_date, jsonb_build_array(jsonb_build_object('employee_id', e_worker, 'status', 'present', 'in_time', '09:55', 'out_time', '19:00')));
  perform pg_temp.ok('late and extra minutes come from the General shift', (select late_minutes = 25 and extra_minutes = 60 and source = 'manual' from public.p2_g_11_attendance where employee_id = e_worker and work_date = current_date));
  perform pg_temp.refused('no attendance for a future day', pg_temp.fails(format('select public.p2_g_attendance_save(%L, current_date + 1, %L)', co, jsonb_build_array(jsonb_build_object('employee_id', e_worker, 'status', 'present')))), 'future');
  perform pg_temp.who('worker');
  perform pg_temp.refused('employees cannot mark attendance', pg_temp.fails(format('select public.p2_g_attendance_save(%L, current_date, %L)', co, jsonb_build_array(jsonb_build_object('employee_id', e_worker, 'status', 'absent')))), 'not allowed');
  perform pg_temp.ok('employee sees own attendance', pg_temp.n('select count(*) from public.p2_g_11_attendance') = 1);
  insert into public.p2_g_12_attendance_corrections (company_id, work_date, requested_status, in_time, out_time, reason) values (co, current_date - 1, 'present', '09:30', '18:00', 'Forgot to punch') returning id into corr;
  perform pg_temp.refused('nobody approves their own correction', pg_temp.fails(format('select public.p2_g_decide(%L, %L, %L)', 'correction', corr, 'approved')), null);
  perform pg_temp.who('sales');
  perform pg_temp.ok('a sales manager does not see attendance', pg_temp.n('select count(*) from public.p2_g_11_attendance') = 0);
  perform pg_temp.who('boss');
  perform pg_temp.ok('the manager sees the report''s attendance', pg_temp.n('select count(*) from public.p2_g_11_attendance') = 1);
  perform public.p2_g_decide('correction', corr, 'approved');
  perform pg_temp.ok('an approved correction writes the day', (select status = 'present' and source = 'correction' from public.p2_g_11_attendance where employee_id = e_worker and work_date = current_date - 1));
  perform pg_temp.who('worker');
  insert into public.p2_g_10_shift_assignments (company_id, shift_id, employee_id, effective_from, reason)
  select co, id, e_worker, current_date + 30, 'Night study' from public.p2_g_09_shifts where company_id = co returning id into st;
  perform pg_temp.ok('an employee''s shift entry is a change request', (select status = 'submitted' from public.p2_g_10_shift_assignments where id = st));
  perform pg_temp.who('hrm');
  perform public.p2_g_decide('shift', st, 'rejected', 'No night shift open');

  -- ---------------------------------------------------------------- G6 leave
  perform pg_temp.who('hrm');
  perform pg_temp.ok('yearly allotment', public.p2_g_leave_allot(co, extract(year from mon)::int) > 0);
  perform pg_temp.who('worker');
  insert into public.p2_g_15_leave_applications (company_id, leave_type_id, from_date, to_date, reason)
  select co, id, mon - 1, mon + 1, 'Family function' from public.p2_g_13_leave_types where company_id = co and code = 'CL' returning id into lv;
  perform pg_temp.ok('leave days skip the Sunday weekly off', (select days = 2 from public.p2_g_15_leave_applications where id = lv));
  perform pg_temp.refused('overlapping leave is refused', pg_temp.fails(format('insert into public.p2_g_15_leave_applications (company_id, leave_type_id, from_date, to_date, reason) select %L, id, %L, %L, %L from public.p2_g_13_leave_types where company_id = %L and code = %L',
    co, mon, mon, 'x', co, 'SL')), 'already');
  perform pg_temp.who('boss');
  perform public.p2_g_decide('leave', lv, 'approved');
  perform pg_temp.ok('approved leave marks attendance', pg_temp.n(format('select count(*) from public.p2_g_11_attendance where employee_id = %L and source = %L', e_worker, 'leave')) = 2);
  perform pg_temp.who('worker');
  perform pg_temp.ok('balance drops by the approved days', public.p2_g_leave_available(e_worker, (select id from public.p2_g_13_leave_types where company_id = co and code = 'CL'), extract(year from mon)::int) = 10);
  insert into public.p2_g_15_leave_applications (company_id, leave_type_id, from_date, to_date, reason)
  select co, id, mon + 7, mon + 7 + 13, 'Long trip' from public.p2_g_13_leave_types where company_id = co and code = 'CL' returning id into lv2;
  perform pg_temp.who('boss');
  perform pg_temp.refused('approval stops at the balance', pg_temp.fails(format('select public.p2_g_decide(%L, %L, %L)', 'leave', lv2, 'approved')), 'left');
  perform pg_temp.who('worker');
  perform public.p2_g_decide('leave', lv2, 'cancelled');

  -- ---------------------------------------------------------------- G7 overtime
  insert into public.p2_g_17_overtime (company_id, work_date, hours, reason) values (co, current_date, 2, 'Urgent order') returning id into ot;
  perform pg_temp.who('boss');
  perform public.p2_g_decide('overtime', ot, 'approved');

  -- ---------------------------------------------------------------- G8 payroll inputs
  perform pg_temp.who('hrm');
  insert into public.p2_g_18_salary_structures (company_id, employee_id, effective_from, basic, bank_account) values (co, e_worker, current_date - 200, 20000, '123456') returning id into st;
  insert into public.p2_g_19_salary_components (company_id, structure_id, name, kind, calc, value) values
    (co, st, 'HRA', 'earning', 'percent_of_basic', 40), (co, st, 'Provident fund', 'deduction', 'fixed', 1800);
  perform pg_temp.who('sales');
  perform pg_temp.ok('salary is hidden from others', pg_temp.n('select count(*) from public.p2_g_18_salary_structures') = 0);
  perform pg_temp.who('boss');
  perform pg_temp.ok('salary is hidden from the manager', pg_temp.n('select count(*) from public.p2_g_18_salary_structures') = 0);
  perform pg_temp.who('worker');
  perform pg_temp.ok('the employee sees their own salary', pg_temp.n('select count(*) from public.p2_g_18_salary_structures') = 1);
  perform pg_temp.who('hrm');
  insert into public.p2_g_20_payroll_runs (company_id, month) values (co, date_trunc('month', current_date)::date) returning id into run;
  perform pg_temp.ok('prepare builds a line', public.p2_g_payroll_prepare(run) = 1);
  perform pg_temp.ok('gross, overtime and deductions', (select fixed_gross = 28000 and deductions = 1800 and ot_hours = 2 and paid_leave_days = 2 and net_pay > 0 from public.p2_g_21_payroll_lines where run_id = run));
  update public.p2_g_21_payroll_lines set other_additions = 500, adjustment_note = 'Attendance bonus' where run_id = run;
  perform pg_temp.ok('adjustments change the net', (select net_pay = round(earned_gross + ot_amount + 500 - 1800, 2) from public.p2_g_21_payroll_lines where run_id = run));
  perform public.p2_g_payroll_set(run, 'submitted');
  perform pg_temp.refused('the preparer cannot approve', pg_temp.fails(format('select public.p2_g_payroll_set(%L, %L)', run, 'approved')), 'other than');
  perform pg_temp.who('worker');
  perform pg_temp.ok('the employee does not see a run before approval', pg_temp.n('select count(*) from public.p2_g_21_payroll_lines') = 0);
  perform pg_temp.ok('nor the payroll month before approval', pg_temp.n('select count(*) from public.p2_g_20_payroll_runs') = 0);
  perform pg_temp.who('dir');
  perform public.p2_g_payroll_set(run, 'approved');
  perform pg_temp.who('worker');
  perform pg_temp.ok('the employee sees their approved payroll line', pg_temp.n('select count(*) from public.p2_g_21_payroll_lines') = 1);
  perform pg_temp.ok('and the month of that line, for the payslip', pg_temp.n('select count(*) from public.p2_g_20_payroll_runs') = 1);
  perform pg_temp.who('boss');
  perform pg_temp.ok('the manager sees neither the line nor the run', pg_temp.n('select count(*) from public.p2_g_21_payroll_lines') + pg_temp.n('select count(*) from public.p2_g_20_payroll_runs') = 0);
  perform pg_temp.who('hrm');
  perform public.p2_g_payroll_set(run, 'sent_to_finance');

  -- ---------------------------------------------------------------- G11 document expiry reminders
  perform pg_temp.who('pg');
  insert into public.documents (company_id, title, category, entity_type, entity_id, expiry_date) values (co, 'Forklift licence', 'Licence', 'employee', e_worker, current_date + 10);
  perform pg_temp.who('worker');
  perform pg_temp.refused('an employee cannot send reminders', pg_temp.fails(format('select public.p2_g_document_reminders(%L, 30)', co)), 'not allowed');
  perform pg_temp.who('hre');
  perform pg_temp.ok('reminders count the expiring document', public.p2_g_document_reminders(co, 30) >= 1);
  perform pg_temp.who('pg');
  perform pg_temp.ok('the employee is told to renew it', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-000000000104' and link = '/hr/my/profile' and title like '%expire%'));

  -- ---------------------------------------------------------------- G9 training
  perform pg_temp.who('hre');
  insert into public.p2_g_22_training_programs (company_id, title, category, department_id, skill, hours) values (co, 'MIG welding', 'production', dc, 'MIG welding', 16) returning id into prog;
  insert into public.p2_g_23_training_participants (company_id, program_id, employee_id) values (co, prog, e_worker) returning id into part;
  update public.p2_g_23_training_participants set status = 'completed', score = 82 where id = part;
  perform pg_temp.ok('completed training adds a verified skill', (select verified and program_id = prog from public.p2_g_24_employee_skills where employee_id = e_worker and name = 'MIG welding'));
  perform pg_temp.who('worker');
  insert into public.p2_g_22_training_programs (company_id, title, need) values (co, 'Forklift licence', 'Needed to move sheets');
  perform pg_temp.ok('an employee''s training entry is a proposal', (select status = 'proposed' from public.p2_g_22_training_programs where title = 'Forklift licence'));
  insert into public.p2_g_24_employee_skills (company_id, name, kind, verified) values (co, 'Diploma Mechanical', 'qualification', true);
  perform pg_temp.ok('a self-added qualification waits for verification', (select not verified from public.p2_g_24_employee_skills where name = 'Diploma Mechanical'));

  -- ---------------------------------------------------------------- G10 appraisal
  perform pg_temp.who('hrm');
  insert into public.p2_g_25_appraisal_cycles (company_id, name, period_from, period_to) values (co, 'FY test', current_date - 365, current_date) returning id into cyc;
  perform pg_temp.ok('starting the cycle creates appraisals', public.p2_g_appraisal_start(cyc) >= 3);
  select id into apr from public.p2_g_26_appraisals where cycle_id = cyc and employee_id = e_worker;
  perform pg_temp.ok('the reviewer is the reporting manager', (select reviewer_id = e_boss from public.p2_g_26_appraisals where id = apr));
  perform pg_temp.who('worker');
  update public.p2_g_26_appraisals set achievements = 'Zero rework', self_rating = 4 where id = apr;
  perform pg_temp.refused('the employee cannot rate themself as manager', pg_temp.fails(format('update public.p2_g_26_appraisals set manager_rating = 5 where id = %L', apr)), 'reviewer');
  perform public.p2_g_appraisal_step(apr, 'self_submit');
  perform pg_temp.who('sales');
  perform pg_temp.ok('appraisals are confidential', pg_temp.n('select count(*) from public.p2_g_26_appraisals') = 0);
  perform pg_temp.who('boss');
  update public.p2_g_26_appraisals set manager_rating = 4, final_rating = 4, manager_feedback = 'Reliable' where id = apr;
  perform public.p2_g_appraisal_step(apr, 'manager_submit');
  perform pg_temp.who('dir');
  perform public.p2_g_appraisal_step(apr, 'approve');
  perform pg_temp.ok('appraisal approved', (select status = 'approved' from public.p2_g_26_appraisals where id = apr));

  -- ---------------------------------------------------------------- G13 helpdesk
  perform pg_temp.who('worker');
  insert into public.p2_g_27_hr_requests (company_id, category, subject, details, confidential) values (co, 'grievance', 'Shift supervisor issue', 'Details', true) returning id into req;
  perform pg_temp.who('boss');
  perform pg_temp.ok('a confidential grievance is hidden from the manager', pg_temp.n('select count(*) from public.p2_g_27_hr_requests') = 0);
  perform pg_temp.who('hre');
  update public.p2_g_27_hr_requests set assigned_to = e_hrm, status = 'in_progress' where id = req;
  insert into public.p2_g_28_hr_request_notes (company_id, request_id, note, internal) values (co, req, 'Spoke to supervisor', true);
  update public.p2_g_27_hr_requests set status = 'resolved', resolution = 'Counselled supervisor' where id = req;
  perform pg_temp.who('worker');
  perform pg_temp.ok('the requester sees the history but not internal notes', pg_temp.n('select count(*) from public.p2_g_28_hr_request_notes') = 3);
  update public.p2_g_27_hr_requests set status = 'closed' where id = req;
  perform pg_temp.refused('the requester cannot assign', pg_temp.fails(format('update public.p2_g_27_hr_requests set assigned_to = %L where id = %L', e_boss, req)), null);

  -- ---------------------------------------------------------------- integrations
  perform pg_temp.who('dir');
  s := public.p2_g_hr_summary(co);
  raise notice 'summary %', s;
  perform pg_temp.ok('A: management sees HR figures', (s ->> 'headcount')::int = 5 and (s -> 'by_department') @> '[{"code": "C", "count": 4}]' and (s ->> 'leave_pending')::int = 0 and (s -> 'payroll' ->> 'status') = 'sent_to_finance');
  perform pg_temp.who('worker');
  perform pg_temp.refused('HR figures need a permission', pg_temp.fails(format('select public.p2_g_hr_summary(%L)', co)), 'not allowed');
  perform pg_temp.who('mgr');
  perform pg_temp.ok('C: production sees its workforce with shift and skills', pg_temp.n(format('select count(*) from public.p2_g_production_workforce(%L) where shift_code = %L and skills like %L', co, 'GEN', '%MIG%')) = 1);
  perform pg_temp.who('pg');
  update public.employee_assignments set department_id = (select id from public.departments where company_id = co and code = 'B2') where employee_id = e_new;
  perform pg_temp.who('sales');
  perform pg_temp.ok('B: sales sees its team by vertical', pg_temp.n(format('select count(*) from public.p2_g_sales_team(%L) where department_code = %L and manager_name = %L', co, 'B2', 'Bharat Shah')) = 1);

  -- ---------------------------------------------------------------- G3 exit
  perform pg_temp.who('worker');
  insert into public.p2_g_08_separations (company_id, reason, last_working_day) values (co, 'Moving city', current_date) returning id into sep;
  perform pg_temp.refused('an employee cannot record a termination', pg_temp.fails(format('insert into public.p2_g_08_separations (company_id, kind) values (%L, %L)', co, 'termination')), 'Only HR');
  perform pg_temp.who('hre');
  perform public.p2_g_separation_set(sep, 'accepted');
  perform pg_temp.refused('exit waits for the checklist', pg_temp.fails(format('select public.p2_g_separation_set(%L, %L)', sep, 'completed')), 'pending');
  update public.p2_g_07_checklist_items set status = 'done' where separation_id = sep;
  perform public.p2_g_separation_set(sep, 'completed');
  perform pg_temp.who('pg');
  perform pg_temp.ok('completing the exit updates employee, profile and post', (select e.status = 'exited' and e.exit_date = current_date and p.hr_status = 'resigned'
     and not exists (select 1 from public.employee_assignments a where a.employee_id = e.id and a.effective_to is null)
     from public.employees e join public.p2_g_01_employee_profiles p on p.employee_id = e.id where e.id = e_worker));
  perform pg_temp.ok('the leaver''s login is switched off', (select status = 'disabled' from public.user_profiles where id = '00000000-0000-0000-0000-000000000104'));
  raise notice 'all Department G checks passed';
end $$;
rollback;
