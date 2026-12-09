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
