-- Files 69 to 71 (A4 Goals and Targets), for a project that already has files 01 to 68. Run once.
begin;

-- ===== 69_goals.sql =====
-- A4 Goals and Targets: permissions, the list of data sources, shared history rules, and goals.
insert into public.permissions (key, description) values
  ('goals.read', 'View approved goals and targets'),
  ('goals.manage', 'Draft, submit, revise and close goals and targets'),
  ('goals.update', 'Record actual values against targets'),
  ('goals.approve', 'Approve or reject goals');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('goals.read'), ('goals.manage'), ('goals.update'), ('goals.approve')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

-- Where a figure can come from. A source is "connected" only once its module exists and feeds it; none do yet.
create table public.mgmt_data_sources (
  key text primary key,
  module text not null,
  label text not null,
  unit text not null default '',
  connected boolean not null default false
);
alter table public.mgmt_data_sources enable row level security;
revoke all on public.mgmt_data_sources from anon, authenticated;
grant select on public.mgmt_data_sources to authenticated;
create policy read on public.mgmt_data_sources for select to authenticated using (private.is_active_user());
insert into public.mgmt_data_sources (key, module, label, unit) values
  ('sales.order_value', 'Sales and CRM', 'Sales order value', 'INR'),
  ('sales.enquiry_count', 'Sales and CRM', 'Number of enquiries', 'count'),
  ('accounts.collections', 'Accounts', 'Payments collected', 'INR'),
  ('stores.stock_value', 'Stores', 'Value of stock', 'INR');

-- The approval history now serves several kinds of record.
alter table public.mgmt_approval_events drop constraint mgmt_approval_events_entity_type_check;
alter table public.mgmt_approval_events add constraint mgmt_approval_events_entity_type_check
  check (entity_type in ('vision_version', 'strategic_plan', 'goal', 'perf_review', 'budget', 'policy_version', 'meeting_minutes'));
alter table public.mgmt_approval_events drop constraint mgmt_approval_events_action_check;
alter table public.mgmt_approval_events add constraint mgmt_approval_events_action_check
  check (action in ('created', 'submitted', 'approved', 'rejected', 'revised', 'archived', 'returned', 'acknowledged', 'closed'));

-- A history row can be read when the record it belongs to can be read.
create function private.mgmt_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'vision_version' then exists (select 1 from public.mgmt_vision_versions where id = p_id)
    when 'strategic_plan' then exists (select 1 from public.mgmt_strategic_plans where id = p_id)
    when 'goal' then exists (select 1 from public.mgmt_goals where id = p_id)
    else false end;
end $$;
revoke execute on function private.mgmt_event_visible(text, uuid) from public;
grant execute on function private.mgmt_event_visible(text, uuid) to authenticated;
drop policy read on public.mgmt_approval_events;
create policy read on public.mgmt_approval_events for select to authenticated using (private.mgmt_event_visible(entity_type, entity_id));

-- Everyone who can approve with a given permission in a company.
create function private.mgmt_approvers(p_company uuid, p_permission text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.user_profiles u
  where u.status = 'active' and (
    exists (select 1 from public.system_admins s where s.user_id = u.id)
    or exists (
      select 1 from public.user_role_assignments ura
      join public.role_permissions rp on rp.role_id = ura.role_id and rp.permission_key = p_permission
      where ura.user_id = u.id and ura.company_id = p_company and ura.revoked_at is null
        and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)))
$$;
revoke execute on function private.mgmt_approvers(uuid, text) from public;
grant execute on function private.mgmt_approvers(uuid, text) to authenticated;

-- Goals. Revisions of one goal share plan_group_id and code.
create table public.mgmt_goals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  plan_group_id uuid not null default gen_random_uuid(),
  revision_no int not null default 1,
  code text not null,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  level text not null check (level in ('company', 'department')),
  department_id uuid,
  objective_id uuid,
  owner_employee_id uuid,
  financial_year int not null check (financial_year between 2000 and 2100),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'closed', 'archived')),
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check ((level = 'department') = (department_id is not null)),
  unique (plan_group_id, revision_no),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (objective_id, company_id) references public.mgmt_plan_objectives (id, company_id),
  foreign key (owner_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_goals (company_id, status);
create unique index one_approved_goal on public.mgmt_goals (plan_group_id) where status = 'approved';
create unique index one_open_goal on public.mgmt_goals (plan_group_id) where status in ('draft', 'submitted');

create function private.on_goal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.revision_no = 1 and not exists (select 1 from public.mgmt_goals where plan_group_id = new.plan_group_id) then
      new.code := private.next_code('goal:' || new.company_id, 'GL-', 4);
    end if;
    return new;
  end if;
  return new;
end $$;
create function private.on_goal_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_no = 1 then perform private.strategy_event(new.company_id, 'goal', new.id, 'created', ''); end if;
  return new;
end $$;
revoke execute on function private.on_goal(), private.on_goal_created() from public;
grant execute on function private.on_goal(), private.on_goal_created() to authenticated;

create trigger touch before insert or update on public.mgmt_goals for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_goals for each row execute function private.keep_fixed('company_id', 'plan_group_id', 'revision_no', 'code');
create trigger zz_new_goal before insert on public.mgmt_goals for each row execute function private.on_goal();
create trigger zz_guard before update on public.mgmt_goals for each row execute function private.strategy_root_guard();
create trigger zz_created after insert on public.mgmt_goals for each row execute function private.on_goal_created();

-- People who can see goals that are not yet approved.
create function private.goals_staff(p_company uuid, p_department uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('goals.manage', p_company, null, p_department) or private.authorize('goals.approve', p_company, null, p_department)
$$;
revoke execute on function private.goals_staff(uuid, uuid) from public;
grant execute on function private.goals_staff(uuid, uuid) to authenticated;

alter table public.mgmt_goals enable row level security;
revoke all on public.mgmt_goals from anon, authenticated;
grant select on public.mgmt_goals to authenticated;
grant insert (company_id, title, description, level, department_id, objective_id, owner_employee_id, financial_year) on public.mgmt_goals to authenticated;
grant update (title, description, department_id, objective_id, owner_employee_id, financial_year) on public.mgmt_goals to authenticated;
create policy read on public.mgmt_goals for select to authenticated
  using ((private.authorize('goals.read', company_id, null, department_id) and status in ('approved', 'superseded', 'closed')) or private.goals_staff(company_id, department_id));
create policy add on public.mgmt_goals for insert to authenticated with check (private.authorize('goals.manage', company_id, null, department_id));
create policy change on public.mgmt_goals for update to authenticated
  using (private.authorize('goals.manage', company_id, null, department_id)) with check (private.authorize('goals.manage', company_id, null, department_id));

create trigger audit after insert or update or delete on public.mgmt_goals for each row execute function private.audit();

-- ===== 70_goal_targets.sql =====
-- A4: targets of a goal. A target belongs to one goal and covers a period inside the goal's financial year.
create table public.mgmt_targets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  goal_id uuid not null,
  metric text not null check (btrim(metric) <> ''),
  unit text not null check (btrim(unit) <> ''),
  direction text not null default 'higher_is_better' check (direction in ('higher_is_better', 'lower_is_better')),
  baseline numeric,
  target_value numeric not null,
  period_type text not null default 'annual' check (period_type in ('annual', 'quarterly', 'monthly')),
  period_start date not null,
  period_end date not null,
  source_key text references public.mgmt_data_sources (key),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (period_end >= period_start),
  unique (id, company_id),
  foreign key (goal_id, company_id) references public.mgmt_goals (id, company_id)
);
create index on public.mgmt_targets (goal_id);

create function private.target_guard() returns trigger
language plpgsql set search_path = '' as $$
declare g record;
begin
  select * into g from public.mgmt_goals where id = (to_jsonb(case when tg_op = 'DELETE' then old else new end) ->> 'goal_id')::uuid;
  if current_user = 'authenticated' and g.status is distinct from 'draft' then
    raise exception 'Submitted or approved goals cannot be changed. Create a revision instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.period_start < make_date(g.financial_year, 4, 1) or new.period_end > make_date(g.financial_year + 1, 3, 31) then
    raise exception 'The period must be inside the financial year of the goal.';
  end if;
  return new;
end $$;
revoke execute on function private.target_guard() from public;
grant execute on function private.target_guard() to authenticated;

create trigger touch before insert or update on public.mgmt_targets for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_targets for each row execute function private.keep_fixed('company_id', 'goal_id');
create trigger zz_guard before insert or update or delete on public.mgmt_targets for each row execute function private.target_guard();

alter table public.mgmt_targets enable row level security;
revoke all on public.mgmt_targets from anon, authenticated;
grant select, insert, update, delete on public.mgmt_targets to authenticated;
create policy read on public.mgmt_targets for select to authenticated using (exists (select 1 from public.mgmt_goals g where g.id = goal_id));
create policy add on public.mgmt_targets for insert to authenticated
  with check (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)));
create policy change on public.mgmt_targets for update to authenticated
  using (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)))
  with check (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)));
create policy remove on public.mgmt_targets for delete to authenticated
  using (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)));

create trigger audit after insert or update or delete on public.mgmt_targets for each row execute function private.audit();

-- ===== 71_goal_workflow.sql =====
-- A4: actual values (append-only), the functions that move goals between statuses, and the Access control pages.
create table public.mgmt_target_updates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  target_id uuid not null,
  as_of date not null,
  actual numeric not null,
  origin text not null default 'manual' check (origin in ('manual', 'connected')),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (target_id, company_id) references public.mgmt_targets (id, company_id)
);
create index on public.mgmt_target_updates (target_id, as_of);
create trigger zz_append_only before update or delete on public.mgmt_target_updates for each row execute function private.strategy_append_only();

alter table public.mgmt_target_updates enable row level security;
revoke all on public.mgmt_target_updates from anon, authenticated;
grant select on public.mgmt_target_updates to authenticated;
create policy read on public.mgmt_target_updates for select to authenticated using (exists (select 1 from public.mgmt_targets t where t.id = target_id));
create trigger audit after insert on public.mgmt_target_updates for each row execute function private.audit();

-- history of goals is readable with the goal (already covered by mgmt_event_visible)

create function public.mgmt_goal_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare g public.mgmt_goals; u uuid;
begin
  select * into g from public.mgmt_goals where id = p_id for update;
  if g.id is null or not private.authorize('goals.manage', g.company_id, null, g.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  if g.owner_employee_id is null then raise exception 'Choose the owner of the goal.'; end if;
  if not exists (select 1 from public.mgmt_targets where goal_id = g.id) then raise exception 'Add at least one target.'; end if;
  update public.mgmt_goals set status = 'submitted', submitted_at = now(), submitted_by = auth.uid() where id = g.id;
  perform private.strategy_event(g.company_id, 'goal', g.id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(g.company_id, 'goals.approve') loop
    perform private.notify(u, g.company_id, 'Goal for approval: ' || g.code || ' ' || g.title, '/management/goals?id=' || g.id);
  end loop;
end $$;

create function public.mgmt_goal_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare g public.mgmt_goals;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into g from public.mgmt_goals where id = p_id for update;
  if g.id is null or not private.authorize('goals.approve', g.company_id, null, g.department_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if g.status <> 'submitted' then raise exception 'Only a submitted goal can be decided.'; end if;
  if g.submitted_by = auth.uid() and exists (select 1 from private.mgmt_approvers(g.company_id, 'goals.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  if p_decision = 'approved' then
    update public.mgmt_goals set status = 'superseded' where plan_group_id = g.plan_group_id and status in ('approved');
  end if;
  update public.mgmt_goals set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = g.id;
  perform private.strategy_event(g.company_id, 'goal', g.id, p_decision, p_comment);
  perform private.notify(g.submitted_by, g.company_id, initcap(p_decision) || ': ' || g.code || ' ' || g.title, '/management/goals?id=' || g.id);
end $$;

create function public.mgmt_goal_revise(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.mgmt_goals; nid uuid;
begin
  select * into g from public.mgmt_goals where id = p_id for update;
  if g.id is null or not private.authorize('goals.manage', g.company_id, null, g.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'approved' then raise exception 'Only an approved goal can be revised.'; end if;
  if exists (select 1 from public.mgmt_goals where plan_group_id = g.plan_group_id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a revision waiting for approval already exists.';
  end if;
  insert into public.mgmt_goals (company_id, plan_group_id, revision_no, code, title, description, level, department_id, objective_id, owner_employee_id, financial_year)
  values (g.company_id, g.plan_group_id, (select max(revision_no) + 1 from public.mgmt_goals where plan_group_id = g.plan_group_id), g.code, g.title, g.description, g.level, g.department_id, g.objective_id, g.owner_employee_id, g.financial_year)
  returning id into nid;
  insert into public.mgmt_targets (company_id, goal_id, metric, unit, direction, baseline, target_value, period_type, period_start, period_end, source_key)
  select company_id, nid, metric, unit, direction, baseline, target_value, period_type, period_start, period_end, source_key from public.mgmt_targets where goal_id = g.id;
  perform private.strategy_event(g.company_id, 'goal', nid, 'revised', 'Revised from revision ' || g.revision_no);
  return nid;
end $$;

create function public.mgmt_goal_close(p_id uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.mgmt_goals;
begin
  if btrim(coalesce(p_comment, '')) = '' then raise exception 'Say how the goal ended.'; end if;
  select * into g from public.mgmt_goals where id = p_id for update;
  if g.id is null or not private.authorize('goals.manage', g.company_id, null, g.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'approved' then raise exception 'Only an approved goal can be closed.'; end if;
  update public.mgmt_goals set status = 'closed' where id = g.id;
  perform private.strategy_event(g.company_id, 'goal', g.id, 'closed', p_comment);
end $$;

create function public.mgmt_goal_archive(p_id uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.mgmt_goals;
begin
  if btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for archiving.'; end if;
  select * into g from public.mgmt_goals where id = p_id for update;
  if g.id is null or not private.authorize('goals.manage', g.company_id, null, g.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status = 'archived' then raise exception 'It is already archived.'; end if;
  if g.status = 'submitted' then raise exception 'Approve or reject it first.'; end if;
  update public.mgmt_goals set status = 'archived' where id = g.id;
  perform private.strategy_event(g.company_id, 'goal', g.id, 'archived', p_comment);
end $$;

-- An actual value, entered by a person. Targets fed by another module take no manual value.
create function public.mgmt_add_target_update(p_target uuid, p_as_of date, p_actual numeric, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare t public.mgmt_targets; g public.mgmt_goals;
begin
  select * into t from public.mgmt_targets where id = p_target;
  select * into g from public.mgmt_goals where id = t.goal_id;
  if t.id is null or not private.authorize('goals.update', g.company_id, null, g.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'approved' then raise exception 'Actual values are recorded only against an approved goal.'; end if;
  if t.source_key is not null then raise exception 'This target is fed by another module, so a value cannot be entered by hand.'; end if;
  if p_actual is null then raise exception 'Enter the actual value.'; end if;
  if p_as_of is null or p_as_of < t.period_start or p_as_of > t.period_end then raise exception 'The date must be inside the period of the target.'; end if;
  if p_as_of > current_date then raise exception 'The date cannot be in the future.'; end if;
  insert into public.mgmt_target_updates (company_id, target_id, as_of, actual, origin, note) values (t.company_id, t.id, p_as_of, p_actual, 'manual', coalesce(p_note, ''));
end $$;

revoke execute on function public.mgmt_goal_submit(uuid, text), public.mgmt_goal_decide(uuid, text, text), public.mgmt_goal_revise(uuid),
  public.mgmt_goal_close(uuid, text), public.mgmt_goal_archive(uuid, text), public.mgmt_add_target_update(uuid, date, numeric, text) from public, anon;
grant execute on function public.mgmt_goal_submit(uuid, text), public.mgmt_goal_decide(uuid, text, text), public.mgmt_goal_revise(uuid),
  public.mgmt_goal_close(uuid, text), public.mgmt_goal_archive(uuid, text), public.mgmt_add_target_update(uuid, date, numeric, text) to authenticated;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('goals', 'Management', 'Goals and targets', 23, 'goals.read'),
  ('goal-approval', 'Management', 'Goal approval', 24, null);
insert into public.page_permissions (page_key, permission_key) values
  ('goals', 'goals.read'), ('goals', 'goals.manage'), ('goals', 'goals.update'),
  ('goal-approval', 'goals.approve');

commit;
