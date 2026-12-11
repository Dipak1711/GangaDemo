-- Demo data, module 3: department profiles and responsibilities, meetings with decisions, policies and SOPs, risks, issues, budgets.
-- Tagged "[Demo]" (clear with demo/03_clear.sql). Run after demo/01 (it uses the demo employees and tasks).
do $d$
declare
  c uuid := (select id from public.companies order by created_at limit 1);
  dep uuid[]; emp uuid[]; tk uuid[]; m1 uuid; m2 uuid; m3 uuid; ag uuid; dc uuid; pol uuid; pv uuid; rk uuid; cy uuid; bg uuid; cat uuid[] := '{}'; x uuid; i int; mo int;
  fy int := case when extract(month from current_date) >= 4 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end;
  names text[];
begin
  if c is null then raise exception 'There is no company yet.'; end if;
  if exists (select 1 from public.mgmt_meetings where title like '%[Demo]') then raise exception 'Demo data is already there. Run demo/03_clear.sql first.'; end if;
  dep := array(select id from public.departments where company_id = c and parent_id is null order by code limit 6);
  emp := array(select id from public.employees where company_id = c and last_name like '%[Demo]' order by code limit 6);
  tk := array(select id from public.tasks where company_id = c and title like '%[Demo]' order by created_at);
  if cardinality(emp) < 4 then raise exception 'Run demo/01_organisation_master.sql first.'; end if;

  -- department profiles and responsibilities
  insert into public.mgmt_department_profiles (company_id, department_id, head_employee_id, purpose)
  select c, dep[k], emp[k], (array['Direction and governance [Demo]', 'Sales, marketing and customer service [Demo]', 'Stores, purchase and logistics [Demo]', 'Production and engineering [Demo]'])[k]
  from generate_series(1, 4) k on conflict do nothing;
  insert into public.mgmt_responsibilities (company_id, department_id, employee_id, title, details, effective_from) values
    (c, dep[2], emp[1], 'Dealer network growth [Demo]', 'Appoint and review dealers', current_date - 200), (c, dep[2], emp[2], 'Export enquiries [Demo]', 'Handle all export leads', current_date - 120),
    (c, dep[4], emp[3], 'Quality sign-off [Demo]', 'Approve every machine before dispatch', current_date - 300);

  -- meetings, agenda, attendees, decisions
  insert into public.mgmt_meetings (company_id, code, title, kind, starts_at, ends_at, location, department_id, status, minutes, minutes_status, submitted_at, submitted_by, decided_at, decided_by, decision_comment)
  values (c, 'DEMO-M1', 'Monthly management review [Demo]', 'management', now() - interval '20 days', now() - interval '20 days' + interval '2 hours', 'Boardroom, Rajkot', dep[1], 'held',
    'Reviewed sales, production and collections. Agreed to speed up dealer onboarding.', 'approved', now() - interval '18 days', null, now() - interval '17 days', null, 'Approved') returning id into m1;
  insert into public.mgmt_meetings (company_id, code, title, kind, starts_at, ends_at, location, department_id, status, minutes, minutes_status)
  values (c, 'DEMO-M2', 'Production quality review [Demo]', 'review', now() - interval '5 days', now() - interval '5 days' + interval '90 minutes', 'Works office', dep[4], 'held', 'Welding defects discussed. Draft minutes pending.', 'draft') returning id into m2;
  insert into public.mgmt_meetings (company_id, code, title, kind, starts_at, ends_at, location, department_id, status, minutes_status)
  values (c, 'DEMO-M3', 'Board meeting [Demo]', 'board', now() + interval '6 days', now() + interval '6 days' + interval '3 hours', 'Head office', dep[1], 'scheduled', 'none') returning id into m3;
  insert into public.mgmt_agenda_items (company_id, meeting_id, sort_order, title, owner_employee_id, notes) values (c, m1, 1, 'Sales against plan [Demo]', emp[2], 'Domestic ahead, exports slow') returning id into ag;
  insert into public.mgmt_agenda_items (company_id, meeting_id, sort_order, title, owner_employee_id, notes) values (c, m1, 2, 'Production rejection [Demo]', emp[3], '');
  insert into public.mgmt_agenda_items (company_id, meeting_id, sort_order, title, owner_employee_id, notes) values (c, m3, 1, 'Approve the annual budget [Demo]', emp[1], '');
  insert into public.mgmt_meeting_attendees (company_id, meeting_id, employee_id, role, attended)
  select c, m1, emp[k], (array['chair', 'secretary', 'required', 'required'])[k], true from generate_series(1, 4) k;
  insert into public.mgmt_meeting_attendees (company_id, meeting_id, employee_id, role, attended) select c, m3, emp[k], 'required', false from generate_series(1, 3) k;
  insert into public.mgmt_decisions (company_id, code, meeting_id, agenda_item_id, text, owner_employee_id, due_date, status) values
    (c, 'DEMO-D1', m1, ag, 'Appoint ten new dealers before March [Demo]', emp[2], current_date + 60, 'open') returning id into dc;
  if cardinality(tk) > 0 then insert into public.mgmt_decision_actions (company_id, decision_id, task_id) values (c, dc, tk[1]); end if;
  insert into public.mgmt_decisions (company_id, code, meeting_id, text, owner_employee_id, due_date, status, closed_on, closing_note)
  values (c, 'DEMO-D2', m1, 'Hold a welding refresher for all welders [Demo]', emp[3], current_date - 5, 'done', current_date - 6, 'Training completed');

  -- policies and SOPs
  insert into public.mgmt_policies (company_id, code, kind, title, category, owner_department_id, audience_department_id, review_every_months) values
    (c, 'DEMO-P1', 'policy', 'Dealer discount policy [Demo]', 'Sales', dep[2], null, 12) returning id into pol;
  insert into public.mgmt_policy_versions (company_id, policy_id, version_no, summary, body, effective_from, review_due, change_note, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment)
  values (c, pol, 1, 'Maximum discounts by dealer category', 'Authorised dealers up to 8%, distributors up to 12%. Anything above needs the Sales Head.', current_date - 90, current_date + 275, 'First issue', 'approved', now() - interval '95 days', null, now() - interval '92 days', null, 'Approved') returning id into pv;
  insert into public.mgmt_policy_acknowledgements (company_id, version_id, employee_id, acknowledged_at) select c, pv, emp[k], now() - interval '80 days' from generate_series(1, 3) k;
  insert into public.mgmt_policy_versions (company_id, policy_id, version_no, summary, body, change_note, status) values (c, pol, 2, 'Add export pricing rules', 'Draft revision adding export price bands.', 'Add export section', 'draft');
  insert into public.mgmt_policies (company_id, code, kind, title, category, owner_department_id, review_every_months) values (c, 'DEMO-P2', 'sop', 'Pre-dispatch inspection [Demo]', 'Quality', dep[4], 6) returning id into pol;
  insert into public.mgmt_policy_versions (company_id, policy_id, version_no, summary, body, effective_from, review_due, status, submitted_at, submitted_by)
  values (c, pol, 1, 'Checklist before a machine leaves the works', '1. Visual check. 2. Run test. 3. Torque check. 4. Sign the dispatch tag.', current_date, current_date + 180, 'submitted', now() - interval '2 days', null);

  -- risks, updates, mitigations, issues
  insert into public.mgmt_risks (company_id, code, title, description, category, department_id, owner_employee_id, likelihood, impact, status, next_review)
  values (c, 'DEMO-R1', 'Steel price rise hurts margins [Demo]', 'Raw material is 55% of cost', 'Financial', dep[3], emp[3], 4, 4, 'mitigating', current_date + 30) returning id into rk;
  insert into public.mgmt_risk_updates (company_id, risk_id, likelihood, impact, status, note) values (c, rk, 3, 4, 'assessed', 'First assessment [Demo]'), (c, rk, 4, 4, 'mitigating', 'Prices moved up again [Demo]');
  insert into public.mgmt_risk_mitigations (company_id, risk_id, action, owner_employee_id, due_date, status) values
    (c, rk, 'Sign a six-month steel contract [Demo]', emp[3], current_date + 20, 'in_progress'), (c, rk, 'Qualify a second steel vendor [Demo]', emp[3], current_date + 45, 'planned');
  insert into public.mgmt_risks (company_id, code, title, description, category, department_id, owner_employee_id, likelihood, impact, status, next_review)
  values (c, 'DEMO-R2', 'Dependence on two large dealers [Demo]', 'Forty percent of sales from two dealers', 'Commercial', dep[2], emp[2], 3, 4, 'assessed', current_date + 60);
  insert into public.mgmt_risks (company_id, code, title, description, category, department_id, owner_employee_id, likelihood, impact, status, confidential, closing_note)
  values (c, 'DEMO-R3', 'Confidential legal exposure [Demo]', 'Visible only to those with the right', 'Legal', dep[1], emp[1], 2, 5, 'identified', true, '');
  insert into public.mgmt_issues (company_id, code, title, description, severity, department_id, owner_employee_id, risk_id, status, due_date)
  values (c, 'DEMO-I1', 'Late steel delivery stops the thresher line [Demo]', 'Supplier missed the date by a week', 'high', dep[4], emp[3], rk, 'in_progress', current_date + 3) returning id into x;
  insert into public.mgmt_issue_updates (company_id, issue_id, status, note) values (c, x, 'open', 'Raised by the stores team [Demo]'), (c, x, 'in_progress', 'Alternative stock arranged from the local market [Demo]');
  insert into public.mgmt_issues (company_id, code, title, description, severity, department_id, owner_employee_id, status, due_date, resolution, resolved_on)
  values (c, 'DEMO-I2', 'Dealer portal login problems [Demo]', '', 'low', dep[2], emp[2], 'resolved', current_date - 8, 'Password reset done', current_date - 9);

  -- budgets
  insert into public.mgmt_budget_cycles (company_id, financial_year, status, opens_on, closes_on)
  select c, fy, 'open', make_date(fy, 2, 1), make_date(fy, 3, 31) where not exists (select 1 from public.mgmt_budget_cycles where company_id = c and financial_year = fy);
  select id into cy from public.mgmt_budget_cycles where company_id = c and financial_year = fy;
  names := array['Salaries', 'Marketing', 'Raw material', 'Travel'];
  for i in 1..4 loop
    insert into public.mgmt_budget_categories (company_id, name) values (c, names[i] || ' [Demo]') returning id into x; cat := cat || x;
  end loop;
  insert into public.mgmt_budget_categories (company_id, name, parent_id) values (c, 'Exhibitions [Demo]', cat[2]) returning id into x; cat := cat || x;
  insert into public.mgmt_budgets (company_id, plan_group_id, revision_no, code, cycle_id, department_id, notes, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment)
  values (c, gen_random_uuid(), 1, 'DEMO-B1', cy, dep[2], 'Sales and marketing budget [Demo]', 'approved', now() - interval '30 days', null, now() - interval '28 days', null, 'Approved') returning id into bg;
  for mo in 1..12 loop
    insert into public.mgmt_budget_lines (company_id, budget_id, category_id, period_month, amount, note) values
      (c, bg, cat[1], mo, 180000, ''), (c, bg, cat[5], mo, case when mo in (5, 11) then 160000 else 40000 + (mo % 3) * 10000 end, '');
  end loop;
  insert into public.mgmt_budgets (company_id, plan_group_id, revision_no, code, cycle_id, department_id, notes, status, submitted_at, submitted_by)
  values (c, gen_random_uuid(), 1, 'DEMO-B2', cy, dep[4], 'Production budget [Demo]', 'submitted', now() - interval '2 days', null) returning id into bg;
  for mo in 1..12 loop
    insert into public.mgmt_budget_lines (company_id, budget_id, category_id, period_month, amount) values (c, bg, cat[3], mo, 900000 + mo * 20000), (c, bg, cat[1], mo, 320000), (c, bg, cat[4], mo, 15000);
  end loop;
  insert into public.mgmt_budgets (company_id, plan_group_id, revision_no, code, cycle_id, department_id, notes, status)
  values (c, gen_random_uuid(), 1, 'DEMO-B3', cy, dep[3], 'Stores budget [Demo]', 'draft') returning id into bg;
  insert into public.mgmt_budget_lines (company_id, budget_id, category_id, period_month, amount) select c, bg, cat[1], k, 90000 from generate_series(1, 12) k;
end
$d$;
