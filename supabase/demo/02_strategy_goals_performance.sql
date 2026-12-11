-- Demo data, module 2: vision and mission, strategic plan, annual plan, objectives, initiatives, milestones,
-- goals and targets, performance indicators, readings and reviews. Tagged "[Demo]" (clear with demo/02_clear.sql).
do $d$
declare
  c uuid := (select id from public.companies order by created_at limit 1);
  u uuid[] := array(select distinct a.user_id from public.user_role_assignments a join public.user_profiles p on p.id = a.user_id where a.company_id = (select id from public.companies order by created_at limit 1) and a.revoked_at is null and p.status = 'active' limit 3);
  dep uuid[]; emp uuid[]; vv uuid; sp uuid; ap uuid; ob1 uuid; ob2 uuid; ob3 uuid; ini uuid; g uuid; t uuid; ind uuid; i int; m int;
  fy int := case when extract(month from current_date) >= 4 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end;
  ms date;
begin
  if c is null or cardinality(u) = 0 then raise exception 'There is no company or user yet.'; end if;
  if exists (select 1 from public.mgmt_vision_versions where vision like '%[Demo]%') then raise exception 'Demo data is already there. Run demo/02_clear.sql first.'; end if;
  dep := array(select id from public.departments where company_id = c and parent_id is null order by code limit 6);
  emp := array(select id from public.employees where company_id = c order by code limit 4);

  -- vision, mission and values (the live company has none)
  if not exists (select 1 from public.mgmt_vision_versions where company_id = c and status in ('draft', 'submitted', 'approved')) then
    insert into public.mgmt_vision_versions (company_id, version_no, vision, mission, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment)
    values (c, coalesce((select max(version_no) from public.mgmt_vision_versions where company_id = c), 0) + 1,
      'To be the most trusted name in farm machinery across India and export markets. [Demo]', 'Build durable, affordable machines and stand behind every one of them. [Demo]', 'approved', now() - interval '60 days', u[1], now() - interval '59 days', coalesce(u[2], u[1]), 'Approved by the board') returning id into vv;
    insert into public.mgmt_vision_values (company_id, version_id, sort_order, title, description) values
      (c, vv, 1, 'Integrity [Demo]', 'Honest dealings with farmers, dealers and suppliers'), (c, vv, 2, 'Quality [Demo]', 'Every machine tested before dispatch'), (c, vv, 3, 'Service [Demo]', 'Spare parts and help within 48 hours');
  end if;

  -- a separate strategic plan group, approved, with objectives, an annual plan, initiatives and milestones
  insert into public.mgmt_strategic_plans (company_id, plan_group_id, revision_no, code, title, summary, start_year, duration_years, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment)
  values (c, gen_random_uuid(), 1, 'DEMO-SP', 'Five-year growth plan [Demo]', 'Grow sales, widen the dealer network and enter three export markets.', fy, 5, 'approved', now() - interval '50 days', u[1], now() - interval '49 days', coalesce(u[2], u[1]), 'Approved') returning id into sp;
  insert into public.mgmt_plan_objectives (company_id, plan_id, sort_order, title, description, expected_outcome, department_id, responsible_employee_id, target_date, progress_status)
  values (c, sp, 1, 'Double domestic sales [Demo]', 'Through dealers and direct sales', 'Sales twice the current level', dep[2], emp[1], make_date(fy + 3, 3, 31), 'on_track') returning id into ob1;
  insert into public.mgmt_plan_objectives (company_id, plan_id, sort_order, title, description, expected_outcome, department_id, responsible_employee_id, target_date, progress_status)
  values (c, sp, 2, 'Enter three export markets [Demo]', 'Middle East and Africa first', 'Regular export orders', dep[2], emp[2], make_date(fy + 2, 3, 31), 'at_risk') returning id into ob2;
  insert into public.mgmt_plan_objectives (company_id, plan_id, sort_order, title, description, expected_outcome, department_id, responsible_employee_id, target_date, progress_status, parent_id)
  values (c, sp, 3, 'Appoint 20 new dealers [Demo]', 'Sub-objective of domestic growth', '20 active dealers', dep[2], emp[1], make_date(fy + 1, 3, 31), 'on_track', ob1) returning id into ob3;
  insert into public.mgmt_annual_plans (company_id, plan_id, financial_year, summary) values (c, sp, fy, 'First year: build the dealer network and prepare for exports. [Demo]') returning id into ap;
  insert into public.mgmt_initiatives (company_id, annual_plan_id, objective_id, title, description, department_id, owner_employee_id, start_date, end_date, progress_status)
  values (c, ap, ob3, 'Dealer onboarding drive [Demo]', 'Visit and sign dealers in Saurashtra and Western Maharashtra', dep[2], emp[1], make_date(fy, 4, 1), make_date(fy + 1, 1, 31), 'on_track') returning id into ini;
  insert into public.mgmt_milestones (company_id, initiative_id, title, due_date, progress_status, completed_on) values
    (c, ini, 'Dealer agreement format approved [Demo]', make_date(fy, 6, 30), 'completed', make_date(fy, 6, 20)),
    (c, ini, 'First 10 dealers signed [Demo]', make_date(fy, 12, 31), 'on_track', null),
    (c, ini, 'All 20 dealers trained [Demo]', make_date(fy + 1, 1, 31), 'not_started', null);
  insert into public.mgmt_initiatives (company_id, annual_plan_id, objective_id, title, description, department_id, owner_employee_id, start_date, end_date, progress_status)
  values (c, ap, ob2, 'Export readiness study [Demo]', 'Certification, pricing and logistics', dep[2], emp[2], make_date(fy, 7, 1), make_date(fy + 1, 2, 28), 'at_risk');
  insert into public.mgmt_progress_notes (company_id, entity_type, entity_id, status, note) values (c, 'objective', ob2, 'at_risk', 'Certification is taking longer than planned. [Demo]'), (c, 'initiative', ini, 'on_track', 'Seven dealers signed so far. [Demo]');

  -- goals and targets: approved (manual actuals), submitted for approval, and a draft
  insert into public.mgmt_goals (company_id, plan_group_id, revision_no, code, title, description, level, department_id, objective_id, owner_employee_id, financial_year, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment)
  values (c, gen_random_uuid(), 1, 'DEMO-G2', 'Cut rejection in production [Demo]', 'Reduce scrap and rework', 'department', dep[4], null, emp[3], fy, 'approved', now() - interval '40 days', u[1], now() - interval '39 days', coalesce(u[2], u[1]), 'Approved') returning id into g;
  insert into public.mgmt_targets (company_id, goal_id, metric, unit, direction, baseline, target_value, period_type, period_start, period_end)
  values (c, g, 'Rejection rate', '%', 'lower_is_better', 6, 3, 'annual', make_date(fy, 4, 1), make_date(fy + 1, 3, 31)) returning id into t;
  insert into public.mgmt_target_updates (company_id, target_id, as_of, actual, origin, note) values (c, t, make_date(fy, 6, 30), 5.2, 'manual', 'Q1 [Demo]'), (c, t, make_date(fy, 9, 30), 4.4, 'manual', 'Q2 [Demo]');
  insert into public.mgmt_goals (company_id, plan_group_id, revision_no, code, title, description, level, department_id, financial_year, status, submitted_at, submitted_by)
  values (c, gen_random_uuid(), 1, 'DEMO-G3', 'Raise company turnover [Demo]', 'Company-wide goal waiting for approval', 'company', null, fy, 'submitted', now() - interval '3 days', u[1]) returning id into g;
  insert into public.mgmt_targets (company_id, goal_id, metric, unit, direction, target_value, period_type, period_start, period_end) values (c, g, 'Turnover', 'INR', 'higher_is_better', 120000000, 'annual', make_date(fy, 4, 1), make_date(fy + 1, 3, 31));
  insert into public.mgmt_goals (company_id, plan_group_id, revision_no, code, title, level, department_id, financial_year, status)
  values (c, gen_random_uuid(), 1, 'DEMO-G4', 'Improve on-time delivery [Demo]', 'department', dep[3], fy, 'draft') returning id into g;
  insert into public.mgmt_targets (company_id, goal_id, metric, unit, direction, target_value, period_type, period_start, period_end) values (c, g, 'On-time deliveries', '%', 'higher_is_better', 95, 'quarterly', make_date(fy, 10, 1), make_date(fy, 12, 31));

  -- performance indicators with monthly readings, and reviews
  for i in 1..3 loop
    insert into public.mgmt_perf_indicators (company_id, code, department_id, name, unit, frequency, direction)
    values (c, 'DEMO-PI' || i, dep[1 + (i % 3)], (array['Orders dispatched on time [Demo]', 'Machine rejection rate [Demo]', 'Enquiry response time [Demo]'])[i], (array['%', '%', 'hours'])[i], 'monthly', case when i = 1 then 'higher_is_better' else 'lower_is_better' end) returning id into ind;
    for m in 1..6 loop
      ms := (date_trunc('month', current_date) - make_interval(months => 7 - m))::date;
      insert into public.mgmt_perf_readings (company_id, indicator_id, period_start, period_end, value, origin, note)
      values (c, ind, ms, (ms + interval '1 month - 1 day')::date, case i when 1 then 82 + m * 2 when 2 then 5.5 - m * 0.3 else 30 - m * 2 end, 'manual', 'Demo reading');
    end loop;
  end loop;
  insert into public.mgmt_perf_reviews (company_id, code, department_id, period_start, period_end, summary, issues, actions, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment) values
    (c, 'DEMO-PR1', dep[2], make_date(fy, 4, 1), make_date(fy, 6, 30), 'Sales ahead of the plan for the quarter. [Demo]', 'Two dealers paid late.', 'Follow up on dues.', 'acknowledged', now() - interval '70 days', u[1], now() - interval '68 days', coalesce(u[2], u[1]), 'Noted'),
    (c, 'DEMO-PR2', dep[4], make_date(fy, 7, 1), make_date(fy, 9, 30), 'Rejection came down but remains above target. [Demo]', 'Welding defects on thresher frames.', 'Retrain welders; add an inspection step.', 'submitted', now() - interval '5 days', u[1], null, null, null),
    (c, 'DEMO-PR3', dep[3], make_date(fy, 7, 1), make_date(fy, 9, 30), 'Draft review for dispatch performance. [Demo]', '', '', 'draft', null, null, null, null, null);
end
$d$;
