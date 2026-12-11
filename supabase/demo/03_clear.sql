-- Removes demo/03_meetings_policies_risks_budgets.sql data. Append-only history guards are lifted for this transaction only.
do $c$
declare r record; ids uuid[];
begin
  for r in select tgrelid::regclass::text t from pg_trigger where tgname = 'zz_append_only' and tgrelid::regclass::text like '%mgmt_%' loop execute format('alter table %s disable trigger zz_append_only', r.t); end loop;
  ids := array(select id from public.mgmt_meetings where title like '%[Demo]') || array(select id from public.mgmt_policies where title like '%[Demo]') || array(select id from public.mgmt_policy_versions where policy_id in (select id from public.mgmt_policies where title like '%[Demo]'))
    || array(select id from public.mgmt_risks where title like '%[Demo]') || array(select id from public.mgmt_budgets where notes like '%[Demo]') || array(select id from public.mgmt_issues where title like '%[Demo]') || array(select id from public.mgmt_decisions where text like '%[Demo]');
  delete from public.mgmt_approval_events where entity_id = any (ids);
  delete from public.mgmt_budget_lines where budget_id in (select id from public.mgmt_budgets where notes like '%[Demo]');
  delete from public.mgmt_budgets where notes like '%[Demo]';
  delete from public.mgmt_budget_categories where name like '%[Demo]' and parent_id is not null;
  delete from public.mgmt_budget_categories where name like '%[Demo]';
  delete from public.mgmt_budget_cycles cy where not exists (select 1 from public.mgmt_budgets b where b.cycle_id = cy.id) and cy.opens_on = make_date(cy.financial_year, 2, 1) and not exists (select 1 from public.mgmt_budget_lines);
  delete from public.mgmt_issue_updates where issue_id in (select id from public.mgmt_issues where title like '%[Demo]');
  delete from public.mgmt_issues where title like '%[Demo]';
  delete from public.mgmt_risk_mitigations where risk_id in (select id from public.mgmt_risks where title like '%[Demo]');
  delete from public.mgmt_risk_updates where risk_id in (select id from public.mgmt_risks where title like '%[Demo]');
  delete from public.mgmt_risks where title like '%[Demo]';
  delete from public.mgmt_policy_acknowledgements where version_id in (select id from public.mgmt_policy_versions where policy_id in (select id from public.mgmt_policies where title like '%[Demo]'));
  delete from public.mgmt_policy_versions where policy_id in (select id from public.mgmt_policies where title like '%[Demo]');
  delete from public.mgmt_policies where title like '%[Demo]';
  delete from public.mgmt_decision_actions where decision_id in (select id from public.mgmt_decisions where text like '%[Demo]');
  delete from public.mgmt_decisions where text like '%[Demo]';
  delete from public.mgmt_meeting_attendees where meeting_id in (select id from public.mgmt_meetings where title like '%[Demo]');
  delete from public.mgmt_agenda_items where title like '%[Demo]' and parent_id is not null;
  delete from public.mgmt_agenda_items where meeting_id in (select id from public.mgmt_meetings where title like '%[Demo]');
  delete from public.mgmt_meetings where title like '%[Demo]';
  delete from public.mgmt_responsibilities where title like '%[Demo]';
  delete from public.mgmt_department_profiles where purpose like '%[Demo]';
  for r in select tgrelid::regclass::text t from pg_trigger where tgname = 'zz_append_only' and tgrelid::regclass::text like '%mgmt_%' loop execute format('alter table %s enable trigger zz_append_only', r.t); end loop;
end
$c$;
