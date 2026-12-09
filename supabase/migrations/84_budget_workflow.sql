-- A6: the functions that start, submit, decide, revise and archive budgets, history visibility, and the Access control pages.
create function public.mgmt_budget_draft(p_cycle uuid, p_department uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.mgmt_budget_cycles; nid uuid;
begin
  select * into c from public.mgmt_budget_cycles where id = p_cycle;
  if c.id is null or not private.authorize('budget.manage', c.company_id, null, p_department) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if c.status <> 'open' then raise exception 'The budget cycle is closed.'; end if;
  insert into public.mgmt_budgets (company_id, cycle_id, department_id) values (c.company_id, c.id, p_department) returning id into nid;
  return nid;
end $$;

create function public.mgmt_budget_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare b public.mgmt_budgets; c public.mgmt_budget_cycles; u uuid;
begin
  select * into b from public.mgmt_budgets where id = p_id for update;
  if b.id is null or not private.authorize('budget.manage', b.company_id, null, b.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if b.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  select * into c from public.mgmt_budget_cycles where id = b.cycle_id;
  if c.status <> 'open' then raise exception 'The budget cycle is closed.'; end if;
  if not exists (select 1 from public.mgmt_budget_lines where budget_id = b.id) then raise exception 'Add at least one budget line.'; end if;
  update public.mgmt_budgets set status = 'submitted', submitted_at = now(), submitted_by = auth.uid() where id = b.id;
  perform private.strategy_event(b.company_id, 'budget', b.id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(b.company_id, 'budget.approve') loop
    perform private.notify(u, b.company_id, 'Budget for approval: ' || b.code, '/management/budgets?id=' || b.id);
  end loop;
end $$;

create function public.mgmt_budget_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare b public.mgmt_budgets;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into b from public.mgmt_budgets where id = p_id for update;
  if b.id is null or not private.authorize('budget.approve', b.company_id, null, b.department_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if b.status <> 'submitted' then raise exception 'Only a submitted budget can be decided.'; end if;
  if b.submitted_by = auth.uid() and exists (select 1 from private.mgmt_approvers(b.company_id, 'budget.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  if p_decision = 'approved' then
    update public.mgmt_budgets set status = 'superseded' where plan_group_id = b.plan_group_id and status = 'approved';
  end if;
  update public.mgmt_budgets set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = b.id;
  perform private.strategy_event(b.company_id, 'budget', b.id, p_decision, p_comment);
  perform private.notify(b.submitted_by, b.company_id, initcap(p_decision) || ': budget ' || b.code, '/management/budgets?id=' || b.id);
end $$;

create function public.mgmt_budget_revise(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b public.mgmt_budgets; c public.mgmt_budget_cycles; nid uuid;
begin
  select * into b from public.mgmt_budgets where id = p_id for update;
  if b.id is null or not private.authorize('budget.manage', b.company_id, null, b.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if b.status <> 'approved' then raise exception 'Only an approved budget can be revised.'; end if;
  select * into c from public.mgmt_budget_cycles where id = b.cycle_id;
  if c.status <> 'open' then raise exception 'The budget cycle is closed.'; end if;
  if exists (select 1 from public.mgmt_budgets where plan_group_id = b.plan_group_id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a revision waiting for approval already exists.';
  end if;
  insert into public.mgmt_budgets (company_id, plan_group_id, revision_no, code, cycle_id, department_id, notes)
  values (b.company_id, b.plan_group_id, (select max(revision_no) + 1 from public.mgmt_budgets where plan_group_id = b.plan_group_id), b.code, b.cycle_id, b.department_id, b.notes)
  returning id into nid;
  insert into public.mgmt_budget_lines (company_id, budget_id, category_id, initiative_id, period_month, amount, note)
  select company_id, nid, category_id, initiative_id, period_month, amount, note from public.mgmt_budget_lines where budget_id = b.id;
  perform private.strategy_event(b.company_id, 'budget', nid, 'revised', 'Revised from revision ' || b.revision_no);
  return nid;
end $$;

create function public.mgmt_budget_archive(p_id uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.mgmt_budgets;
begin
  if btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for archiving.'; end if;
  select * into b from public.mgmt_budgets where id = p_id for update;
  if b.id is null or not private.authorize('budget.manage', b.company_id, null, b.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if b.status = 'archived' then raise exception 'It is already archived.'; end if;
  if b.status = 'submitted' then raise exception 'Approve or reject it first.'; end if;
  update public.mgmt_budgets set status = 'archived' where id = b.id;
  perform private.strategy_event(b.company_id, 'budget', b.id, 'archived', p_comment);
end $$;

revoke execute on function public.mgmt_budget_draft(uuid, uuid), public.mgmt_budget_submit(uuid, text), public.mgmt_budget_decide(uuid, text, text),
  public.mgmt_budget_revise(uuid), public.mgmt_budget_archive(uuid, text) from public, anon;
grant execute on function public.mgmt_budget_draft(uuid, uuid), public.mgmt_budget_submit(uuid, text), public.mgmt_budget_decide(uuid, text, text),
  public.mgmt_budget_revise(uuid), public.mgmt_budget_archive(uuid, text) to authenticated;

create or replace function private.mgmt_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'vision_version' then exists (select 1 from public.mgmt_vision_versions where id = p_id)
    when 'strategic_plan' then exists (select 1 from public.mgmt_strategic_plans where id = p_id)
    when 'goal' then exists (select 1 from public.mgmt_goals where id = p_id)
    when 'perf_review' then exists (select 1 from public.mgmt_perf_reviews where id = p_id)
    when 'meeting_minutes' then exists (select 1 from public.mgmt_meetings where id = p_id)
    when 'policy_version' then exists (select 1 from public.mgmt_policy_versions where id = p_id)
    when 'budget' then exists (select 1 from public.mgmt_budgets where id = p_id)
    else false end;
end $$;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('budgets', 'Management', 'Budgets', 33, 'budget.read'),
  ('budget-approval', 'Management', 'Budget approval', 34, null);
insert into public.page_permissions (page_key, permission_key) values
  ('budgets', 'budget.read'), ('budgets', 'budget.manage'),
  ('budget-approval', 'budget.approve');
