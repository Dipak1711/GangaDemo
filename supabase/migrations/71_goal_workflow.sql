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
