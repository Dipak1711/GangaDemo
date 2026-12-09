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
