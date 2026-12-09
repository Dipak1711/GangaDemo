-- Files 85 to 86 (A1 Management Dashboard, A10 Management Reports), for a project that already has files 01 to 84. Run once.
begin;

-- ===== 85_mgmt_dashboard.sql =====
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

-- ===== 86_mgmt_reports.sql =====
-- A10 Management Reports: eight reports as one read function, and frozen snapshots for board packs.
-- A report runs with the caller's own access, so it never shows what the person could not already open.
insert into public.permissions (key, description) values
  ('report.read', 'Run management reports'),
  ('report.snapshot', 'Freeze a management report as a snapshot');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('report.read'), ('report.snapshot')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

create function public.mgmt_report(p_key text, p_company uuid, p_year int default null, p_department uuid default null) returns jsonb
language plpgsql stable set search_path = '' as $$
declare need text; cols jsonb; rws jsonb;
begin
  if not private.authorize('report.read', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  need := case p_key
    when 'strategy_progress' then 'strategy.read' when 'goal_attainment' then 'goals.read' when 'department_performance' then 'perf.read'
    when 'budget_summary' then 'budget.read' when 'decisions' then 'meeting.read' when 'policy_acknowledgement' then 'policy.manage'
    when 'risk_summary' then 'risk.read' when 'issue_ageing' then 'issue.read' else null end;
  if need is null then raise exception 'Unknown report.'; end if;
  if not private.authorize(need, p_company) then raise exception 'You are not allowed to see this report.' using errcode = '42501'; end if;

  if p_key = 'strategy_progress' then
    cols := '["Initiative","Department","Owner","Starts","Ends","Progress"]';
    select coalesce(jsonb_agg(jsonb_build_array(i.title, coalesce(d.name, 'Company-wide'), coalesce(e.first_name || ' ' || coalesce(e.last_name, ''), '—'), i.start_date, i.end_date, i.progress_status) order by i.start_date), '[]') into rws
    from public.mgmt_initiatives i join public.mgmt_annual_plans a on a.id = i.annual_plan_id
    left join public.departments d on d.id = i.department_id left join public.employees e on e.id = i.owner_employee_id
    where i.company_id = p_company and (p_year is null or a.financial_year = p_year) and (p_department is null or i.department_id = p_department);

  elsif p_key = 'goal_attainment' then
    cols := '["Goal","Department","Measure","Unit","Target","Latest actual","Attainment %","Source"]';
    select coalesce(jsonb_agg(jsonb_build_array(g.code || ' ' || g.title, coalesce(d.name, 'Company-wide'), t.metric, t.unit, t.target_value, l.actual,
        case when l.actual is null then null when t.direction = 'higher_is_better' then case when t.target_value = 0 then null else round(l.actual / t.target_value * 100, 1) end
             else case when l.actual = 0 then 100 else round(t.target_value / l.actual * 100, 1) end end,
        coalesce(t.source_key, 'Entered manually')) order by g.code), '[]') into rws
    from public.mgmt_targets t join public.mgmt_goals g on g.id = t.goal_id left join public.departments d on d.id = g.department_id
    left join lateral (select u.actual from public.mgmt_target_updates u where u.target_id = t.id order by u.as_of desc, u.created_at desc limit 1) l on true
    where t.company_id = p_company and g.status = 'approved' and (p_year is null or g.financial_year = p_year) and (p_department is null or g.department_id = p_department);

  elsif p_key = 'department_performance' then
    cols := '["Department","Indicator","Unit","Frequency","Latest period","Latest value","Source"]';
    select coalesce(jsonb_agg(jsonb_build_array(d.name, i.name, i.unit, i.frequency, l.period_start, l.value, coalesce(i.source_key, 'Entered manually')) order by d.name, i.name), '[]') into rws
    from public.mgmt_perf_indicators i join public.departments d on d.id = i.department_id
    left join lateral (select x.period_start, x.value from public.mgmt_perf_readings x where x.indicator_id = i.id order by x.period_start desc, x.created_at desc limit 1) l on true
    where i.company_id = p_company and i.archived_at is null and (p_department is null or i.department_id = p_department)
      and (p_year is null or l.period_start is null or l.period_start between make_date(p_year, 4, 1) and make_date(p_year + 1, 3, 31));

  elsif p_key = 'budget_summary' then
    cols := '["Budget","Department","Cycle","Revision","Total approved","Actual spending","Variance"]';
    select coalesce(jsonb_agg(jsonb_build_array(b.code, d.name, 'FY ' || c.financial_year || '-' || lpad(((c.financial_year + 1) % 100)::text, 2, '0'), b.revision_no,
        (select coalesce(sum(l.amount), 0) from public.mgmt_budget_lines l where l.budget_id = b.id), 'Not connected', 'Not connected') order by c.financial_year, d.name), '[]') into rws
    from public.mgmt_budgets b join public.departments d on d.id = b.department_id join public.mgmt_budget_cycles c on c.id = b.cycle_id
    where b.company_id = p_company and b.status = 'approved' and (p_year is null or c.financial_year = p_year) and (p_department is null or b.department_id = p_department);

  elsif p_key = 'decisions' then
    cols := '["Decision","Text","Meeting","Owner","Due","Status"]';
    select coalesce(jsonb_agg(jsonb_build_array(x.code, x.text, m.code, coalesce(e.first_name || ' ' || coalesce(e.last_name, ''), '—'), x.due_date,
        case when x.status = 'open' and x.due_date < current_date then 'overdue' else x.status end) order by x.code), '[]') into rws
    from public.mgmt_decisions x join public.mgmt_meetings m on m.id = x.meeting_id left join public.employees e on e.id = x.owner_employee_id
    where x.company_id = p_company and (p_department is null or m.department_id = p_department)
      and (p_year is null or m.starts_at >= make_date(p_year, 4, 1) and m.starts_at < make_date(p_year + 1, 4, 1));

  elsif p_key = 'policy_acknowledgement' then
    cols := '["Policy","Title","Version","People addressed","Acknowledged","Review due"]';
    select coalesce(jsonb_agg(jsonb_build_array(p.code, p.title, v.version_no,
        (select count(*) from public.employees e where e.company_id = p_company and e.status <> 'exited' and private.in_policy_audience(p.id, e.id)),
        (select count(*) from public.mgmt_policy_acknowledgements a where a.version_id = v.id), v.review_due) order by p.code), '[]') into rws
    from public.mgmt_policies p join public.mgmt_policy_versions v on v.policy_id = p.id and v.status = 'approved'
    where p.company_id = p_company and p.archived_at is null and (p_department is null or p.owner_department_id = p_department);

  elsif p_key = 'risk_summary' then
    cols := '["Risk","Title","Department","Owner","Likelihood","Impact","Score","Status","Next review"]';
    select coalesce(jsonb_agg(jsonb_build_array(r.code, r.title, coalesce(d.name, 'Company-wide'), coalesce(e.first_name || ' ' || coalesce(e.last_name, ''), '—'), r.likelihood, r.impact, r.score, r.status, r.next_review) order by r.score desc, r.code), '[]') into rws
    from public.mgmt_risks r left join public.departments d on d.id = r.department_id left join public.employees e on e.id = r.owner_employee_id
    where r.company_id = p_company and r.archived_at is null and r.status <> 'closed' and (p_department is null or r.department_id = p_department);

  else
    cols := '["Issue","Title","Severity","Owner","Opened","Age (days)","Due","Status"]';
    select coalesce(jsonb_agg(jsonb_build_array(i.code, i.title, i.severity, coalesce(e.first_name || ' ' || coalesce(e.last_name, ''), '—'), i.created_at::date, current_date - i.created_at::date, i.due_date, i.status) order by i.created_at), '[]') into rws
    from public.mgmt_issues i left join public.employees e on e.id = i.owner_employee_id
    where i.company_id = p_company and i.archived_at is null and i.status in ('open', 'in_progress') and (p_department is null or i.department_id = p_department);
  end if;
  return jsonb_build_object('key', p_key, 'columns', cols, 'rows', rws, 'generated_at', now());
end $$;
revoke execute on function public.mgmt_report(text, uuid, int, uuid) from public, anon;
grant execute on function public.mgmt_report(text, uuid, int, uuid) to authenticated;

-- Frozen copies of a report. Never changed or deleted.
create table public.mgmt_report_snapshots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  report_key text not null,
  title text not null check (btrim(title) <> ''),
  params jsonb not null default '{}',
  data jsonb not null,
  generated_by uuid default auth.uid(),
  generated_at timestamptz not null default now()
);
create index on public.mgmt_report_snapshots (company_id, generated_at);
create trigger zz_append_only before update or delete on public.mgmt_report_snapshots for each row execute function private.strategy_append_only();
alter table public.mgmt_report_snapshots enable row level security;
revoke all on public.mgmt_report_snapshots from anon, authenticated;
grant select on public.mgmt_report_snapshots to authenticated;
create policy read on public.mgmt_report_snapshots for select to authenticated using (private.authorize('report.read', company_id));
create trigger audit after insert on public.mgmt_report_snapshots for each row execute function private.audit();

-- A snapshot covers the whole company, so it needs company-wide access to the report and to its source.
create function public.mgmt_report_snapshot(p_key text, p_company uuid, p_title text, p_year int default null, p_department uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d jsonb; nid uuid;
begin
  if btrim(coalesce(p_title, '')) = '' then raise exception 'Give the snapshot a title.'; end if;
  if not private.authorize('report.snapshot', p_company, null, null) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  d := public.mgmt_report(p_key, p_company, p_year, p_department);
  insert into public.mgmt_report_snapshots (company_id, report_key, title, params, data, generated_by)
  values (p_company, p_key, btrim(p_title), jsonb_build_object('year', p_year, 'department_id', p_department), d, auth.uid()) returning id into nid;
  return nid;
end $$;
revoke execute on function public.mgmt_report_snapshot(text, uuid, text, int, uuid) from public, anon;
grant execute on function public.mgmt_report_snapshot(text, uuid, text, int, uuid) to authenticated;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('mgmt-reports', 'Management', 'Management reports', 35, 'report.read');
insert into public.page_permissions (page_key, permission_key) values
  ('mgmt-reports', 'report.read'), ('mgmt-reports', 'report.snapshot');

commit;
