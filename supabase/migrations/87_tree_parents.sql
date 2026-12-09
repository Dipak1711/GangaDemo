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
