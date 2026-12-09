-- A1 Management Dashboard: one read function. It keeps no data of its own and runs with the caller's access,
-- so a section appears only for people who may read its source. A section with nothing recorded says so; it is never shown as a zero that means "unknown".
insert into public.permissions (key, description) values
  ('dashboard.read', 'View the management dashboard');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, 'dashboard.read', rp.scope
from public.role_permissions rp
where rp.permission_key = 'management.manage'
on conflict do nothing;

create function public.mgmt_dashboard(p_company uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  out jsonb := '{}'::jsonb;
  emp uuid;
  r jsonb;
begin
  if not private.authorize('dashboard.read', p_company) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  select id into emp from public.employees where user_id = auth.uid() and company_id = p_company and status <> 'exited' limit 1;

  if private.authorize('strategy.read', p_company) then
    select jsonb_build_object(
      'vision', (select jsonb_build_object('version_no', version_no, 'decided_at', decided_at) from public.mgmt_vision_versions where company_id = p_company and status = 'approved' limit 1),
      'plans_approved', (select count(*) from public.mgmt_strategic_plans where company_id = p_company and status = 'approved'),
      'plans_waiting', (select count(*) from public.mgmt_strategic_plans where company_id = p_company and status = 'submitted'),
      'initiatives', (select coalesce(jsonb_object_agg(progress_status, n), '{}'::jsonb) from (select progress_status, count(*) n from public.mgmt_initiatives where company_id = p_company group by 1) s)
    ) into r;
    out := out || jsonb_build_object('strategy', r);
  end if;

  if private.authorize('goals.read', p_company) then
    select jsonb_build_object(
      'goals_approved', (select count(*) from public.mgmt_goals where company_id = p_company and status = 'approved'),
      'targets', (select count(*) from public.mgmt_targets t join public.mgmt_goals g on g.id = t.goal_id where t.company_id = p_company and g.status = 'approved'),
      'targets_with_actuals', (select count(distinct t.id) from public.mgmt_targets t join public.mgmt_goals g on g.id = t.goal_id join public.mgmt_target_updates u on u.target_id = t.id where t.company_id = p_company and g.status = 'approved'),
      'attainment', (select round(avg(a), 1) from (
         select case when t.direction = 'higher_is_better' then case when t.target_value = 0 then null else l.actual / t.target_value * 100 end
                     else case when l.actual = 0 then 100 else t.target_value / l.actual * 100 end end a
         from public.mgmt_targets t join public.mgmt_goals g on g.id = t.goal_id
         join lateral (select u.actual from public.mgmt_target_updates u where u.target_id = t.id order by u.as_of desc, u.created_at desc limit 1) l on true
         where t.company_id = p_company and g.status = 'approved') x)
    ) into r;
    out := out || jsonb_build_object('goals', r);
  end if;

  if private.authorize('perf.read', p_company) then
    select jsonb_build_object(
      'indicators', (select count(*) from public.mgmt_perf_indicators where company_id = p_company and archived_at is null),
      'departments', (select count(distinct department_id) from public.mgmt_perf_indicators where company_id = p_company and archived_at is null),
      'with_readings', (select count(distinct i.id) from public.mgmt_perf_indicators i join public.mgmt_perf_readings x on x.indicator_id = i.id where i.company_id = p_company and i.archived_at is null),
      'not_connected', (select count(*) from public.mgmt_perf_indicators i join public.mgmt_data_sources s on s.key = i.source_key where i.company_id = p_company and i.archived_at is null and not s.connected)
    ) into r;
    out := out || jsonb_build_object('performance', r);
  end if;

  if private.authorize('budget.read', p_company) then
    select jsonb_build_object(
      'approved', (select count(*) from public.mgmt_budgets where company_id = p_company and status = 'approved'),
      'waiting', (select count(*) from public.mgmt_budgets where company_id = p_company and status = 'submitted'),
      'approved_total', (select sum(l.amount) from public.mgmt_budget_lines l join public.mgmt_budgets b on b.id = l.budget_id where l.company_id = p_company and b.status = 'approved')
    ) into r;
    out := out || jsonb_build_object('budget', r);
  end if;

  if private.authorize('meeting.read', p_company) then
    select jsonb_build_object(
      'upcoming', (select count(*) from public.mgmt_meetings where company_id = p_company and status = 'scheduled' and ends_at >= now()),
      'next', (select jsonb_build_object('id', id, 'code', code, 'title', title, 'starts_at', starts_at) from public.mgmt_meetings where company_id = p_company and status = 'scheduled' and ends_at >= now() order by starts_at limit 1),
      'decisions_open', (select count(*) from public.mgmt_decisions where company_id = p_company and status = 'open'),
      'decisions_overdue', (select count(*) from public.mgmt_decisions where company_id = p_company and status = 'open' and due_date < current_date),
      'minutes_waiting', (select count(*) from public.mgmt_meetings where company_id = p_company and minutes_status = 'submitted')
    ) into r;
    out := out || jsonb_build_object('meetings', r);
  end if;

  if private.authorize('policy.read', p_company) then
    select jsonb_build_object(
      'approved', (select count(*) from public.mgmt_policy_versions where company_id = p_company and status = 'approved'),
      'review_overdue', (select count(*) from public.mgmt_policy_versions where company_id = p_company and status = 'approved' and review_due < current_date),
      'to_acknowledge', case when emp is null then null else (
        select count(*) from public.mgmt_policy_versions v
        where v.company_id = p_company and v.status = 'approved' and private.in_policy_audience(v.policy_id, emp)
          and not exists (select 1 from public.mgmt_policy_acknowledgements a where a.version_id = v.id and a.employee_id = emp)) end
    ) into r;
    out := out || jsonb_build_object('policies', r);
  end if;

  if private.authorize('risk.read', p_company) then
    select jsonb_build_object(
      'open', (select count(*) from public.mgmt_risks where company_id = p_company and archived_at is null and status <> 'closed'),
      'high', (select count(*) from public.mgmt_risks where company_id = p_company and archived_at is null and status <> 'closed' and score >= 15),
      'medium', (select count(*) from public.mgmt_risks where company_id = p_company and archived_at is null and status <> 'closed' and score between 8 and 14),
      'low', (select count(*) from public.mgmt_risks where company_id = p_company and archived_at is null and status <> 'closed' and score < 8)
    ) into r;
    out := out || jsonb_build_object('risks', r);
  end if;

  if private.authorize('issue.read', p_company) then
    select jsonb_build_object(
      'open', (select count(*) from public.mgmt_issues where company_id = p_company and archived_at is null and status in ('open', 'in_progress')),
      'critical_high', (select count(*) from public.mgmt_issues where company_id = p_company and archived_at is null and status in ('open', 'in_progress') and severity in ('critical', 'high')),
      'overdue', (select count(*) from public.mgmt_issues where company_id = p_company and archived_at is null and status in ('open', 'in_progress') and due_date < current_date)
    ) into r;
    out := out || jsonb_build_object('issues', r);
  end if;

  if private.authorize('management.read', p_company) then
    select jsonb_build_object(
      'current', (select count(*) from public.mgmt_announcements where company_id = p_company and status = 'published' and (expires_on is null or expires_on >= current_date))
    ) into r;
    out := out || jsonb_build_object('announcements', r);
  end if;
  return out;
end $$;
revoke execute on function public.mgmt_dashboard(uuid) from public, anon;
grant execute on function public.mgmt_dashboard(uuid) to authenticated;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('mgmt-dashboard', 'Management', 'Management dashboard', 1, 'dashboard.read');
insert into public.page_permissions (page_key, permission_key) values
  ('mgmt-dashboard', 'dashboard.read');
