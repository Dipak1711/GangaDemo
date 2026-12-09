-- Files 87 to 88 (records inside records: parent links for objectives, initiatives, budget categories, agenda items and goals), for a project that already has files 01 to 86. Run once.
begin;

-- ===== 87_tree_parents.sql =====
-- Management records inside records: one optional parent per record (departments already have one).
-- Objectives, initiatives, budget categories and agenda items point at a parent of the same table.
-- Goals point at the parent goal's plan_group_id, because a goal is revised as its own group.
-- Rules in the database: same company and scope, no loop, at most 4 levels, a parent is not archived while it has active children.

alter table public.mgmt_plan_objectives add column parent_id uuid;
alter table public.mgmt_plan_objectives add foreign key (parent_id, company_id) references public.mgmt_plan_objectives (id, company_id);
create index on public.mgmt_plan_objectives (parent_id);

alter table public.mgmt_initiatives add column parent_id uuid;
alter table public.mgmt_initiatives add foreign key (parent_id, company_id) references public.mgmt_initiatives (id, company_id);
create index on public.mgmt_initiatives (parent_id);

alter table public.mgmt_budget_categories add column parent_id uuid;
alter table public.mgmt_budget_categories add foreign key (parent_id, company_id) references public.mgmt_budget_categories (id, company_id);
create index on public.mgmt_budget_categories (parent_id);

alter table public.mgmt_agenda_items add column parent_id uuid;
alter table public.mgmt_agenda_items add foreign key (parent_id, company_id) references public.mgmt_agenda_items (id, company_id);
create index on public.mgmt_agenda_items (parent_id);

alter table public.mgmt_goals add column parent_group_id uuid;
create index on public.mgmt_goals (parent_group_id);

-- One checker for the four same-table trees. Arguments: the scope column the parent must share (objectives: plan_id).
create function private.tree_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  scope text := nullif(tg_argv[0], '');
  n jsonb := to_jsonb(new);
  cur uuid := new.parent_id;
  par jsonb; seen uuid[] := array[new.id]; above int := 0; below int;
begin
  if cur is null then return new; end if;
  if tg_op = 'UPDATE' and old.parent_id is not distinct from new.parent_id then return new; end if;
  loop
    if cur = any(seen) then raise exception 'An item cannot sit under itself or under one of its own sub-items.'; end if;
    seen := seen || cur;
    execute format('select to_jsonb(t) from %I.%I t where t.id = $1', tg_table_schema, tg_table_name) into par using cur;
    if par is null then raise exception 'The parent item was not found.'; end if;
    if above = 0 and scope is not null and (par ->> scope) is distinct from (n ->> scope) then
      raise exception 'The parent must belong to the same % as the item.', replace(replace(scope, '_id', ''), '_', ' ');
    end if;
    above := above + 1;
    cur := nullif(par ->> 'parent_id', '')::uuid;
    exit when cur is null;
  end loop;
  -- height of the branch under this item, so moving a branch cannot push it past 4 levels
  execute format('with recursive d as (select id, 1 as lvl from %1$I.%2$I where parent_id = $1 union all select c.id, d.lvl + 1 from %1$I.%2$I c join d on c.parent_id = d.id where d.lvl < 10) select coalesce(max(lvl), 0) from d', tg_table_schema, tg_table_name)
    into below using new.id;
  if above + 1 + below > 4 then raise exception 'Items can be nested at most 4 levels deep.'; end if;
  return new;
end $$;
revoke execute on function private.tree_guard() from public;
grant execute on function private.tree_guard() to authenticated;

create trigger zz_tree before insert or update of parent_id on public.mgmt_plan_objectives for each row execute function private.tree_guard('plan_id');
create trigger zz_tree before insert or update of parent_id on public.mgmt_initiatives for each row execute function private.tree_guard('annual_plan_id');
create trigger zz_tree before insert or update of parent_id on public.mgmt_budget_categories for each row execute function private.tree_guard();
create trigger zz_tree before insert or update of parent_id on public.mgmt_agenda_items for each row execute function private.tree_guard('meeting_id');

-- Budget categories: a parent is not switched off while a sub-category is still on, and money goes only on the lowest level.
create function private.category_tree_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.active and not new.active
     and exists (select 1 from public.mgmt_budget_categories c where c.parent_id = new.id and c.active) then
    raise exception 'Switch off the sub-categories first.';
  end if;
  return new;
end $$;
revoke execute on function private.category_tree_guard() from public;
grant execute on function private.category_tree_guard() to authenticated;
create trigger zz_active before update of active on public.mgmt_budget_categories for each row execute function private.category_tree_guard();

create function private.budget_line_leaf() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.mgmt_budget_categories c where c.parent_id = new.category_id) then
    raise exception 'Choose a sub-category: amounts are entered on the lowest level only.';
  end if;
  return new;
end $$;
revoke execute on function private.budget_line_leaf() from public;
grant execute on function private.budget_line_leaf() to authenticated;
create trigger zz_leaf before insert or update of category_id on public.mgmt_budget_lines for each row execute function private.budget_line_leaf();

-- A category that already has lines cannot be given children (its amounts would sit above its own branch).
create function private.category_parent_free() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_id is not null and exists (select 1 from public.mgmt_budget_lines l where l.category_id = new.parent_id) then
    raise exception 'That category already has budget lines. Use a different parent.';
  end if;
  return new;
end $$;
revoke execute on function private.category_parent_free() from public;
grant execute on function private.category_parent_free() to authenticated;
create trigger zz_parent_free before insert or update of parent_id on public.mgmt_budget_categories for each row execute function private.category_parent_free();

-- Goals: the parent goal is named by its group. Same company and year, no loop, 4 levels, and a company goal is not placed under a department goal.
create function private.goal_tree_guard() returns trigger
language plpgsql set search_path = '' as $$
declare cur uuid := new.parent_group_id; g public.mgmt_goals; seen uuid[] := array[new.plan_group_id]; above int := 0; below int;
begin
  if cur is null then return new; end if;
  if tg_op = 'UPDATE' and old.parent_group_id is not distinct from new.parent_group_id then return new; end if;
  loop
    if cur = any(seen) then raise exception 'A goal cannot sit under itself or under one of its own sub-goals.'; end if;
    seen := seen || cur;
    select * into g from public.mgmt_goals where plan_group_id = cur order by revision_no desc limit 1;
    if g.id is null then raise exception 'The parent goal was not found.'; end if;
    if above = 0 then
      if g.company_id <> new.company_id then raise exception 'The parent goal belongs to another company.'; end if;
      if g.financial_year <> new.financial_year then raise exception 'The parent goal is for a different financial year.'; end if;
      if g.level = 'department' and new.level = 'company' then raise exception 'A company goal cannot sit under a department goal.'; end if;
    end if;
    above := above + 1;
    cur := g.parent_group_id;
    exit when cur is null;
  end loop;
  with recursive d as (
    select plan_group_id, 1 as lvl from (select distinct plan_group_id from public.mgmt_goals where parent_group_id = new.plan_group_id) x
    union all
    select c.plan_group_id, d.lvl + 1 from (select distinct plan_group_id, parent_group_id from public.mgmt_goals) c join d on c.parent_group_id = d.plan_group_id where d.lvl < 10
  ) select coalesce(max(lvl), 0) into below from d;
  if above + 1 + below > 4 then raise exception 'Goals can be nested at most 4 levels deep.'; end if;
  return new;
end $$;
revoke execute on function private.goal_tree_guard() from public;
grant execute on function private.goal_tree_guard() to authenticated;
create trigger zz_tree before insert or update of parent_group_id on public.mgmt_goals for each row execute function private.goal_tree_guard();

-- Who may write the new columns: the same people who write the other content columns of each table.
grant insert (parent_id) on public.mgmt_plan_objectives to authenticated;
grant update (parent_id) on public.mgmt_plan_objectives to authenticated;
grant insert (parent_id) on public.mgmt_initiatives to authenticated;
grant update (parent_id) on public.mgmt_initiatives to authenticated;
grant insert (parent_id) on public.mgmt_budget_categories to authenticated;
grant update (parent_id) on public.mgmt_budget_categories to authenticated;
grant insert (parent_group_id) on public.mgmt_goals to authenticated;
grant update (parent_group_id) on public.mgmt_goals to authenticated;
-- mgmt_agenda_items already has table-level grants.

-- ===== 88_tree_revisions.sql =====
-- A revision keeps the tree: sub-objectives and sub-initiatives are copied with their parent links remapped to the copies,
-- and a revised goal keeps its parent goal. Same functions as before, with the parent copy added.

create or replace function public.mgmt_revise(p_type text, p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v public.mgmt_vision_versions; p public.mgmt_strategic_plans; nid uuid; x uuid;
  o record; a record; i record; m record;
  om jsonb := '{}'; am jsonb := '{}'; im jsonb := '{}';
begin
  if p_type = 'vision_version' then
    select * into v from public.mgmt_vision_versions where id = p_id for update;
    if v.id is null or not private.authorize('strategy.manage', v.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if v.status <> 'approved' then raise exception 'Only an approved version can be revised.'; end if;
    if exists (select 1 from public.mgmt_vision_versions where company_id = v.company_id and status in ('draft', 'submitted')) then
      raise exception 'A draft or a version waiting for approval already exists.';
    end if;
    insert into public.mgmt_vision_versions (company_id, vision, mission, based_on_id) values (v.company_id, v.vision, v.mission, v.id) returning id into nid;
    insert into public.mgmt_vision_values (company_id, version_id, sort_order, title, description)
    select company_id, nid, sort_order, title, description from public.mgmt_vision_values where version_id = v.id;
    perform private.strategy_event(v.company_id, 'vision_version', nid, 'revised', 'Revised from version ' || v.version_no);
    return nid;
  elsif p_type = 'strategic_plan' then
    select * into p from public.mgmt_strategic_plans where id = p_id for update;
    if p.id is null or not private.authorize('strategy.manage', p.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if p.status <> 'approved' then raise exception 'Only an approved plan can be revised.'; end if;
    if exists (select 1 from public.mgmt_strategic_plans where plan_group_id = p.plan_group_id and status in ('draft', 'submitted')) then
      raise exception 'A draft or a revision waiting for approval already exists.';
    end if;
    insert into public.mgmt_strategic_plans (company_id, plan_group_id, revision_no, code, title, summary, start_year, duration_years)
    values (p.company_id, p.plan_group_id, (select max(revision_no) + 1 from public.mgmt_strategic_plans where plan_group_id = p.plan_group_id), p.code, p.title, p.summary, p.start_year, p.duration_years)
    returning id into nid;
    for o in select * from public.mgmt_plan_objectives where plan_id = p.id loop
      insert into public.mgmt_plan_objectives (company_id, plan_id, sort_order, title, description, expected_outcome, department_id, responsible_employee_id, target_date, progress_status)
      values (o.company_id, nid, o.sort_order, o.title, o.description, o.expected_outcome, o.department_id, o.responsible_employee_id, o.target_date, o.progress_status) returning id into x;
      om := om || jsonb_build_object(o.id::text, x);
    end loop;
    for o in select * from public.mgmt_plan_objectives where plan_id = p.id and parent_id is not null loop
      update public.mgmt_plan_objectives set parent_id = (om ->> o.parent_id::text)::uuid where id = (om ->> o.id::text)::uuid;
    end loop;
    for a in select * from public.mgmt_annual_plans where plan_id = p.id loop
      insert into public.mgmt_annual_plans (company_id, plan_id, financial_year, summary) values (a.company_id, nid, a.financial_year, a.summary) returning id into x;
      am := am || jsonb_build_object(a.id::text, x);
    end loop;
    for i in select ini.* from public.mgmt_initiatives ini join public.mgmt_annual_plans ap on ap.id = ini.annual_plan_id where ap.plan_id = p.id loop
      insert into public.mgmt_initiatives (company_id, annual_plan_id, objective_id, title, description, department_id, owner_employee_id, start_date, end_date, progress_status)
      values (i.company_id, (am ->> i.annual_plan_id::text)::uuid, (om ->> i.objective_id::text)::uuid, i.title, i.description, i.department_id, i.owner_employee_id, i.start_date, i.end_date, i.progress_status) returning id into x;
      im := im || jsonb_build_object(i.id::text, x);
    end loop;
    for i in select ini.* from public.mgmt_initiatives ini join public.mgmt_annual_plans ap on ap.id = ini.annual_plan_id where ap.plan_id = p.id and ini.parent_id is not null loop
      update public.mgmt_initiatives set parent_id = (im ->> i.parent_id::text)::uuid where id = (im ->> i.id::text)::uuid;
    end loop;
    for m in select ms.* from public.mgmt_milestones ms join public.mgmt_initiatives ini on ini.id = ms.initiative_id join public.mgmt_annual_plans ap on ap.id = ini.annual_plan_id where ap.plan_id = p.id loop
      insert into public.mgmt_milestones (company_id, initiative_id, title, due_date, progress_status, completed_on)
      values (m.company_id, (im ->> m.initiative_id::text)::uuid, m.title, m.due_date, m.progress_status, m.completed_on);
    end loop;
    perform private.strategy_event(p.company_id, 'strategic_plan', nid, 'revised', 'Revised from revision ' || p.revision_no);
    return nid;
  end if;
  raise exception 'Unknown record type.';
end $$;

create or replace function public.mgmt_goal_revise(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.mgmt_goals; nid uuid;
begin
  select * into g from public.mgmt_goals where id = p_id for update;
  if g.id is null or not private.authorize('goals.manage', g.company_id, null, g.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'approved' then raise exception 'Only an approved goal can be revised.'; end if;
  if exists (select 1 from public.mgmt_goals where plan_group_id = g.plan_group_id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a revision waiting for approval already exists.';
  end if;
  insert into public.mgmt_goals (company_id, plan_group_id, revision_no, code, title, description, level, department_id, objective_id, owner_employee_id, financial_year, parent_group_id)
  values (g.company_id, g.plan_group_id, (select max(revision_no) + 1 from public.mgmt_goals where plan_group_id = g.plan_group_id), g.code, g.title, g.description, g.level, g.department_id, g.objective_id, g.owner_employee_id, g.financial_year, g.parent_group_id)
  returning id into nid;
  insert into public.mgmt_targets (company_id, goal_id, metric, unit, direction, baseline, target_value, period_type, period_start, period_end, source_key)
  select company_id, nid, metric, unit, direction, baseline, target_value, period_type, period_start, period_end, source_key from public.mgmt_targets where goal_id = g.id;
  perform private.strategy_event(g.company_id, 'goal', nid, 'revised', 'Revised from revision ' || g.revision_no);
  return nid;
end $$;

commit;
