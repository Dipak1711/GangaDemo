-- Removes demo/02_strategy_goals_performance.sql data.
do $c$
declare sp uuid[] := array(select id from public.mgmt_strategic_plans where title like '%[Demo]'); rv uuid[] := array(select id from public.mgmt_perf_reviews where summary like '%[Demo]%'); vv uuid[] := array(select id from public.mgmt_vision_versions where vision like '%[Demo]%'); g uuid[] := array(select id from public.mgmt_goals where title like '%[Demo]' and title not like 'Grow domestic%');
begin
  delete from public.mgmt_perf_reviews where summary like '%[Demo]%';
  alter table public.mgmt_perf_readings disable trigger zz_append_only;
  delete from public.mgmt_perf_readings where indicator_id in (select id from public.mgmt_perf_indicators where name like '%[Demo]');
  alter table public.mgmt_perf_readings enable trigger zz_append_only;
  delete from public.mgmt_perf_indicators where name like '%[Demo]';
  alter table public.mgmt_target_updates disable trigger zz_append_only;
  delete from public.mgmt_target_updates where target_id in (select id from public.mgmt_targets where goal_id = any (g));
  alter table public.mgmt_target_updates enable trigger zz_append_only;
  delete from public.mgmt_targets where goal_id = any (g);
  alter table public.mgmt_approval_events disable trigger zz_append_only;
  delete from public.mgmt_approval_events where entity_id = any (g) or entity_id = any (sp) or entity_id = any (vv) or entity_id = any (rv);
  alter table public.mgmt_approval_events enable trigger zz_append_only;
  delete from public.mgmt_goals where id = any (g);
  alter table public.mgmt_progress_notes disable trigger zz_append_only;
  delete from public.mgmt_progress_notes where note like '%[Demo]';
  alter table public.mgmt_progress_notes enable trigger zz_append_only;
  delete from public.mgmt_milestones where title like '%[Demo]';
  delete from public.mgmt_initiatives where title like '%[Demo]';
  delete from public.mgmt_annual_plans where plan_id = any (sp);
  delete from public.mgmt_plan_objectives where title like '%[Demo]' and parent_id is not null;
  delete from public.mgmt_plan_objectives where title like '%[Demo]';
  delete from public.mgmt_strategic_plans where id = any (sp);
  delete from public.mgmt_vision_values where title like '%[Demo]';
  delete from public.mgmt_vision_versions where vision like '%[Demo]%';
end
$c$;
