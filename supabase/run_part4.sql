-- Files 60 to 68 (A3 Strategic Planning), for a project that already has files 01 to 59. Run once.
begin;

-- ===== 60_strategy_vision.sql =====
-- A3 Strategic Planning: permissions, shared rules, and the vision and mission versions.
insert into public.permissions (key, description) values
  ('strategy.read', 'View approved strategic records'),
  ('strategy.manage', 'Draft, submit and revise strategic records'),
  ('strategy.approve', 'Approve or reject strategic records');

-- Whoever can manage can also approve, to begin with. This can be split later on the Access control page.
insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('strategy.read'), ('strategy.manage'), ('strategy.approve')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

-- People who can see work that is not yet approved.
create function private.strategy_staff(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('strategy.manage', p_company) or private.authorize('strategy.approve', p_company)
$$;
revoke execute on function private.strategy_staff(uuid) from public;
grant execute on function private.strategy_staff(uuid) to authenticated;

-- Versions and plans: once submitted, content and status are not changed by a signed-in user.
create function private.strategy_root_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if old.status <> 'draft' then
      raise exception 'Submitted or approved records cannot be changed. Create a revision instead.';
    end if;
    if new.status is distinct from old.status then raise exception 'That change of status is not allowed.'; end if;
  end if;
  if tg_table_name = 'mgmt_strategic_plans' then
    if (new.start_year, new.duration_years) is distinct from (old.start_year, old.duration_years)
       and exists (select 1 from public.mgmt_annual_plans a where a.plan_id = new.id
                   and (a.financial_year < new.start_year or a.financial_year > new.start_year + new.duration_years - 1)) then
      raise exception 'An annual plan lies outside the new period. Remove it first.';
    end if;
  end if;
  return new;
end $$;

-- Tables that may only be added to.
create function private.strategy_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'History cannot be changed.';
end $$;
revoke execute on function private.strategy_root_guard(), private.strategy_append_only() from public;
grant execute on function private.strategy_root_guard(), private.strategy_append_only() to authenticated;

create table public.mgmt_vision_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  version_no int not null,
  vision text not null default '',
  mission text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
  based_on_id uuid references public.mgmt_vision_versions (id),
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
  unique (company_id, version_no),
  unique (id, company_id)
);
create unique index one_approved_vision on public.mgmt_vision_versions (company_id) where status = 'approved';
create unique index one_open_vision on public.mgmt_vision_versions (company_id) where status in ('draft', 'submitted');

create function private.on_vision_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version_no := coalesce((select max(version_no) from public.mgmt_vision_versions where company_id = new.company_id), 0) + 1;
  return new;
end $$;
revoke execute on function private.on_vision_version() from public;
grant execute on function private.on_vision_version() to authenticated;

create trigger touch before insert or update on public.mgmt_vision_versions for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_vision_versions for each row execute function private.keep_fixed('company_id', 'version_no', 'based_on_id');
create trigger zz_new_version before insert on public.mgmt_vision_versions for each row execute function private.on_vision_version();
create trigger zz_guard before update on public.mgmt_vision_versions for each row execute function private.strategy_root_guard();

alter table public.mgmt_vision_versions enable row level security;
revoke all on public.mgmt_vision_versions from anon, authenticated;
grant select on public.mgmt_vision_versions to authenticated;
-- Content only; versions are created and moved on by functions.
grant update (vision, mission) on public.mgmt_vision_versions to authenticated;
create policy read on public.mgmt_vision_versions for select to authenticated
  using ((private.authorize('strategy.read', company_id) and status in ('approved', 'superseded')) or private.strategy_staff(company_id));
create policy change on public.mgmt_vision_versions for update to authenticated
  using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_vision_versions for each row execute function private.audit();

-- ===== 61_strategy_vision_values.sql =====
-- A3: core values, kept with each version of the vision.
create table public.mgmt_vision_values (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  version_id uuid not null,
  sort_order int not null default 0,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (version_id, company_id) references public.mgmt_vision_versions (id, company_id)
);
create index on public.mgmt_vision_values (version_id);

-- One guard for every child table: a signed-in user may change them only while the parent is a draft.
-- The dates are checked here too.
create function private.strategy_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  root text;
  pl record; ap record; ini record;
begin
  if tg_table_name = 'mgmt_vision_values' then
    select status into root from public.mgmt_vision_versions where id = (r ->> 'version_id')::uuid;
  elsif tg_table_name in ('mgmt_plan_objectives', 'mgmt_annual_plans') then
    select * into pl from public.mgmt_strategic_plans where id = (r ->> 'plan_id')::uuid;
    root := pl.status;
  elsif tg_table_name = 'mgmt_initiatives' then
    select * into ap from public.mgmt_annual_plans where id = (r ->> 'annual_plan_id')::uuid;
    select * into pl from public.mgmt_strategic_plans where id = ap.plan_id;
    root := pl.status;
  elsif tg_table_name = 'mgmt_milestones' then
    select * into ini from public.mgmt_initiatives where id = (r ->> 'initiative_id')::uuid;
    select * into ap from public.mgmt_annual_plans where id = ini.annual_plan_id;
    select * into pl from public.mgmt_strategic_plans where id = ap.plan_id;
    root := pl.status;
  end if;

  if current_user = 'authenticated' and root is distinct from 'draft' then
    raise exception 'Submitted or approved records cannot be changed. Create a revision instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if tg_table_name = 'mgmt_plan_objectives' then
    if new.target_date is not null and (new.target_date < make_date(pl.start_year, 4, 1) or new.target_date > make_date(pl.start_year + pl.duration_years, 3, 31)) then
      raise exception 'The target date must be inside the plan period.';
    end if;
  elsif tg_table_name = 'mgmt_annual_plans' then
    if new.financial_year < pl.start_year or new.financial_year > pl.start_year + pl.duration_years - 1 then
      raise exception 'The financial year must be inside the plan period.';
    end if;
  elsif tg_table_name = 'mgmt_initiatives' then
    if new.start_date < make_date(ap.financial_year, 4, 1) or new.end_date > make_date(ap.financial_year + 1, 3, 31) then
      raise exception 'The dates must be inside the financial year of the annual plan.';
    end if;
    if new.objective_id is not null and not exists (select 1 from public.mgmt_plan_objectives o where o.id = new.objective_id and o.plan_id = pl.id) then
      raise exception 'The objective belongs to another plan.';
    end if;
  elsif tg_table_name = 'mgmt_milestones' then
    if new.due_date < ini.start_date or new.due_date > ini.end_date then
      raise exception 'The due date must be inside the dates of the initiative.';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.strategy_guard() from public;
grant execute on function private.strategy_guard() to authenticated;

create trigger touch before insert or update on public.mgmt_vision_values for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_vision_values for each row execute function private.keep_fixed('company_id', 'version_id');
create trigger zz_guard before insert or update or delete on public.mgmt_vision_values for each row execute function private.strategy_guard();

alter table public.mgmt_vision_values enable row level security;
revoke all on public.mgmt_vision_values from anon, authenticated;
grant select, insert, update, delete on public.mgmt_vision_values to authenticated;
create policy read on public.mgmt_vision_values for select to authenticated using (exists (select 1 from public.mgmt_vision_versions v where v.id = version_id));
create policy add on public.mgmt_vision_values for insert to authenticated with check (private.authorize('strategy.manage', company_id));
create policy change on public.mgmt_vision_values for update to authenticated using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));
create policy remove on public.mgmt_vision_values for delete to authenticated using (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_vision_values for each row execute function private.audit();

-- ===== 62_strategy_plans.sql =====
-- A3: strategic plans (1 to 5 years). Each revision is a row; revisions of one plan share plan_group_id and code.
create table public.mgmt_strategic_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  plan_group_id uuid not null default gen_random_uuid(),
  revision_no int not null default 1,
  code text not null,
  title text not null check (btrim(title) <> ''),
  summary text not null default '',
  start_year int not null check (start_year between 2000 and 2100),
  duration_years int not null check (duration_years between 1 and 5),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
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
  unique (plan_group_id, revision_no),
  unique (id, company_id)
);
create index on public.mgmt_strategic_plans (company_id, status);
create unique index one_approved_plan on public.mgmt_strategic_plans (plan_group_id) where status = 'approved';
create unique index one_open_plan on public.mgmt_strategic_plans (plan_group_id) where status in ('draft', 'submitted');

-- A new plan gets its number here; a revision brings its own.
create function private.on_plan() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.revision_no = 1 and not exists (select 1 from public.mgmt_strategic_plans where plan_group_id = new.plan_group_id) then
    new.code := private.next_code('plan:' || new.company_id, 'SP-', 4);
  end if;
  return new;
end $$;
revoke execute on function private.on_plan() from public;
grant execute on function private.on_plan() to authenticated;

create trigger touch before insert or update on public.mgmt_strategic_plans for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_strategic_plans for each row execute function private.keep_fixed('company_id', 'plan_group_id', 'revision_no', 'code');
create trigger zz_new_plan before insert on public.mgmt_strategic_plans for each row execute function private.on_plan();
create trigger zz_guard before update on public.mgmt_strategic_plans for each row execute function private.strategy_root_guard();

alter table public.mgmt_strategic_plans enable row level security;
revoke all on public.mgmt_strategic_plans from anon, authenticated;
grant select on public.mgmt_strategic_plans to authenticated;
grant update (title, summary, start_year, duration_years) on public.mgmt_strategic_plans to authenticated;
create policy read on public.mgmt_strategic_plans for select to authenticated
  using ((private.authorize('strategy.read', company_id) and status in ('approved', 'superseded')) or private.strategy_staff(company_id));
create policy change on public.mgmt_strategic_plans for update to authenticated
  using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_strategic_plans for each row execute function private.audit();

-- ===== 63_strategy_objectives.sql =====
-- A3: objectives of a strategic plan.
create table public.mgmt_plan_objectives (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  plan_id uuid not null,
  sort_order int not null default 0,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  expected_outcome text not null default '',
  department_id uuid,
  responsible_employee_id uuid,
  target_date date,
  progress_status text not null default 'not_started' check (progress_status in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (plan_id, company_id) references public.mgmt_strategic_plans (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (responsible_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_plan_objectives (plan_id);

create trigger touch before insert or update on public.mgmt_plan_objectives for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_plan_objectives for each row execute function private.keep_fixed('company_id', 'plan_id');
create trigger zz_guard before insert or update or delete on public.mgmt_plan_objectives for each row execute function private.strategy_guard();

alter table public.mgmt_plan_objectives enable row level security;
revoke all on public.mgmt_plan_objectives from anon, authenticated;
grant select, delete on public.mgmt_plan_objectives to authenticated;
-- The progress status is not in these lists: it only moves through mgmt_add_progress.
grant insert (company_id, plan_id, sort_order, title, description, expected_outcome, department_id, responsible_employee_id, target_date) on public.mgmt_plan_objectives to authenticated;
grant update (sort_order, title, description, expected_outcome, department_id, responsible_employee_id, target_date) on public.mgmt_plan_objectives to authenticated;
create policy read on public.mgmt_plan_objectives for select to authenticated using (exists (select 1 from public.mgmt_strategic_plans p where p.id = plan_id));
create policy add on public.mgmt_plan_objectives for insert to authenticated with check (private.authorize('strategy.manage', company_id));
create policy change on public.mgmt_plan_objectives for update to authenticated using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));
create policy remove on public.mgmt_plan_objectives for delete to authenticated using (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_plan_objectives for each row execute function private.audit();

-- ===== 64_strategy_annual_plans.sql =====
-- A3: one annual plan for each year of a strategic plan. A financial year runs from 1 April; the year given is the one it starts in.
create table public.mgmt_annual_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  plan_id uuid not null,
  financial_year int not null check (financial_year between 2000 and 2100),
  summary text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (plan_id, financial_year),
  unique (id, company_id),
  foreign key (plan_id, company_id) references public.mgmt_strategic_plans (id, company_id)
);

create trigger touch before insert or update on public.mgmt_annual_plans for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_annual_plans for each row execute function private.keep_fixed('company_id', 'plan_id');
create trigger zz_guard before insert or update or delete on public.mgmt_annual_plans for each row execute function private.strategy_guard();

alter table public.mgmt_annual_plans enable row level security;
revoke all on public.mgmt_annual_plans from anon, authenticated;
grant select, insert, update, delete on public.mgmt_annual_plans to authenticated;
create policy read on public.mgmt_annual_plans for select to authenticated using (exists (select 1 from public.mgmt_strategic_plans p where p.id = plan_id));
create policy add on public.mgmt_annual_plans for insert to authenticated with check (private.authorize('strategy.manage', company_id));
create policy change on public.mgmt_annual_plans for update to authenticated using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));
create policy remove on public.mgmt_annual_plans for delete to authenticated using (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_annual_plans for each row execute function private.audit();

-- ===== 65_strategy_initiatives.sql =====
-- A3: initiatives of an annual plan.
create table public.mgmt_initiatives (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  annual_plan_id uuid not null,
  objective_id uuid,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  department_id uuid,
  owner_employee_id uuid,
  start_date date not null,
  end_date date not null,
  progress_status text not null default 'not_started' check (progress_status in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (end_date >= start_date),
  unique (id, company_id),
  foreign key (annual_plan_id, company_id) references public.mgmt_annual_plans (id, company_id),
  foreign key (objective_id, company_id) references public.mgmt_plan_objectives (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (owner_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_initiatives (annual_plan_id);

create trigger touch before insert or update on public.mgmt_initiatives for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_initiatives for each row execute function private.keep_fixed('company_id', 'annual_plan_id');
create trigger zz_guard before insert or update or delete on public.mgmt_initiatives for each row execute function private.strategy_guard();

alter table public.mgmt_initiatives enable row level security;
revoke all on public.mgmt_initiatives from anon, authenticated;
grant select, delete on public.mgmt_initiatives to authenticated;
grant insert (company_id, annual_plan_id, objective_id, title, description, department_id, owner_employee_id, start_date, end_date) on public.mgmt_initiatives to authenticated;
grant update (objective_id, title, description, department_id, owner_employee_id, start_date, end_date) on public.mgmt_initiatives to authenticated;
create policy read on public.mgmt_initiatives for select to authenticated using (exists (select 1 from public.mgmt_annual_plans a where a.id = annual_plan_id));
create policy add on public.mgmt_initiatives for insert to authenticated with check (private.authorize('strategy.manage', company_id));
create policy change on public.mgmt_initiatives for update to authenticated using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));
create policy remove on public.mgmt_initiatives for delete to authenticated using (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_initiatives for each row execute function private.audit();

-- ===== 66_strategy_milestones.sql =====
-- A3: milestones of an initiative.
create table public.mgmt_milestones (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  initiative_id uuid not null,
  title text not null check (btrim(title) <> ''),
  due_date date not null,
  progress_status text not null default 'not_started' check (progress_status in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled')),
  completed_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (initiative_id, company_id) references public.mgmt_initiatives (id, company_id)
);
create index on public.mgmt_milestones (initiative_id);

create trigger touch before insert or update on public.mgmt_milestones for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_milestones for each row execute function private.keep_fixed('company_id', 'initiative_id');
create trigger zz_guard before insert or update or delete on public.mgmt_milestones for each row execute function private.strategy_guard();

alter table public.mgmt_milestones enable row level security;
revoke all on public.mgmt_milestones from anon, authenticated;
grant select, delete on public.mgmt_milestones to authenticated;
grant insert (company_id, initiative_id, title, due_date) on public.mgmt_milestones to authenticated;
grant update (title, due_date) on public.mgmt_milestones to authenticated;
create policy read on public.mgmt_milestones for select to authenticated using (exists (select 1 from public.mgmt_initiatives i where i.id = initiative_id));
create policy add on public.mgmt_milestones for insert to authenticated with check (private.authorize('strategy.manage', company_id));
create policy change on public.mgmt_milestones for update to authenticated using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));
create policy remove on public.mgmt_milestones for delete to authenticated using (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_milestones for each row execute function private.audit();

-- ===== 67_strategy_progress_notes.sql =====
-- A3: progress notes on objectives, initiatives and milestones. Added by mgmt_add_progress only, never changed.
create table public.mgmt_progress_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  entity_type text not null check (entity_type in ('objective', 'initiative', 'milestone')),
  entity_id uuid not null,
  status text not null check (status in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled')),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index on public.mgmt_progress_notes (entity_type, entity_id);
create trigger zz_append_only before update or delete on public.mgmt_progress_notes for each row execute function private.strategy_append_only();

alter table public.mgmt_progress_notes enable row level security;
revoke all on public.mgmt_progress_notes from anon, authenticated;
grant select on public.mgmt_progress_notes to authenticated;
-- A note is visible with the thing it is about.
create policy read on public.mgmt_progress_notes for select to authenticated using (
  private.authorize('strategy.read', company_id) and (
    (entity_type = 'objective' and exists (select 1 from public.mgmt_plan_objectives x where x.id = entity_id))
    or (entity_type = 'initiative' and exists (select 1 from public.mgmt_initiatives x where x.id = entity_id))
    or (entity_type = 'milestone' and exists (select 1 from public.mgmt_milestones x where x.id = entity_id)))
);

create trigger audit after insert on public.mgmt_progress_notes for each row execute function private.audit();

-- ===== 68_strategy_workflow.sql =====
-- A3: approval history, the functions that move records between statuses, and the two Access control pages.
create table public.mgmt_approval_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  entity_type text not null check (entity_type in ('vision_version', 'strategic_plan')),
  entity_id uuid not null,
  action text not null check (action in ('created', 'submitted', 'approved', 'rejected', 'revised', 'archived')),
  actor_id uuid default auth.uid(),
  comment text not null default '',
  created_at timestamptz not null default now()
);
create index on public.mgmt_approval_events (entity_type, entity_id);
create trigger zz_append_only before update or delete on public.mgmt_approval_events for each row execute function private.strategy_append_only();

alter table public.mgmt_approval_events enable row level security;
revoke all on public.mgmt_approval_events from anon, authenticated;
grant select on public.mgmt_approval_events to authenticated;
create policy read on public.mgmt_approval_events for select to authenticated using (
  private.authorize('strategy.read', company_id) and (
    (entity_type = 'vision_version' and exists (select 1 from public.mgmt_vision_versions x where x.id = entity_id))
    or (entity_type = 'strategic_plan' and exists (select 1 from public.mgmt_strategic_plans x where x.id = entity_id)))
);
create trigger audit after insert on public.mgmt_approval_events for each row execute function private.audit();

-- ---------------------------------------------------------------- helpers
-- Everyone who can approve in a company.
create function private.strategy_approvers(p_company uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.user_profiles u
  where u.status = 'active' and (
    exists (select 1 from public.system_admins s where s.user_id = u.id)
    or exists (
      select 1 from public.user_role_assignments ura
      join public.role_permissions rp on rp.role_id = ura.role_id and rp.permission_key = 'strategy.approve'
      where ura.user_id = u.id and ura.company_id = p_company and ura.revoked_at is null
        and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)))
$$;

create function private.strategy_event(p_company uuid, p_type text, p_id uuid, p_action text, p_comment text) returns void
language sql security definer set search_path = '' as $$
  insert into public.mgmt_approval_events (company_id, entity_type, entity_id, action, comment) values (p_company, p_type, p_id, p_action, coalesce(p_comment, ''))
$$;
revoke execute on function private.strategy_approvers(uuid), private.strategy_event(uuid, text, uuid, text, text) from public;
grant execute on function private.strategy_approvers(uuid), private.strategy_event(uuid, text, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- new vision draft, new plan
create function public.mgmt_vision_draft(p_company uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare src public.mgmt_vision_versions; nid uuid;
begin
  if not private.authorize('strategy.manage', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if exists (select 1 from public.mgmt_vision_versions where company_id = p_company and status in ('draft', 'submitted')) then
    raise exception 'A draft or a version waiting for approval already exists.';
  end if;
  select * into src from public.mgmt_vision_versions where company_id = p_company and status = 'approved';
  insert into public.mgmt_vision_versions (company_id, vision, mission, based_on_id)
  values (p_company, coalesce(src.vision, ''), coalesce(src.mission, ''), src.id) returning id into nid;
  if src.id is not null then
    insert into public.mgmt_vision_values (company_id, version_id, sort_order, title, description)
    select company_id, nid, sort_order, title, description from public.mgmt_vision_values where version_id = src.id;
  end if;
  perform private.strategy_event(p_company, 'vision_version', nid, 'created', '');
  return nid;
end $$;

create function public.mgmt_plan_draft(p_company uuid, p_title text, p_start_year int, p_duration int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare nid uuid;
begin
  if not private.authorize('strategy.manage', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  insert into public.mgmt_strategic_plans (company_id, title, start_year, duration_years, code)
  values (p_company, coalesce(p_title, ''), p_start_year, p_duration, '') returning id into nid;
  perform private.strategy_event(p_company, 'strategic_plan', nid, 'created', '');
  return nid;
end $$;

-- ---------------------------------------------------------------- revise: copy an approved record into a new draft
create function public.mgmt_revise(p_type text, p_id uuid) returns uuid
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
    for a in select * from public.mgmt_annual_plans where plan_id = p.id loop
      insert into public.mgmt_annual_plans (company_id, plan_id, financial_year, summary) values (a.company_id, nid, a.financial_year, a.summary) returning id into x;
      am := am || jsonb_build_object(a.id::text, x);
    end loop;
    for i in select ini.* from public.mgmt_initiatives ini join public.mgmt_annual_plans ap on ap.id = ini.annual_plan_id where ap.plan_id = p.id loop
      insert into public.mgmt_initiatives (company_id, annual_plan_id, objective_id, title, description, department_id, owner_employee_id, start_date, end_date, progress_status)
      values (i.company_id, (am ->> i.annual_plan_id::text)::uuid, (om ->> i.objective_id::text)::uuid, i.title, i.description, i.department_id, i.owner_employee_id, i.start_date, i.end_date, i.progress_status) returning id into x;
      im := im || jsonb_build_object(i.id::text, x);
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

-- ---------------------------------------------------------------- submit
create function public.mgmt_submit(p_type text, p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_vision_versions; p public.mgmt_strategic_plans; c uuid; u uuid; title text; link text;
begin
  if p_type = 'vision_version' then
    select * into v from public.mgmt_vision_versions where id = p_id for update;
    if v.id is null or not private.authorize('strategy.manage', v.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if v.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
    if btrim(v.vision) = '' then raise exception 'Write the vision first.'; end if;
    if btrim(v.mission) = '' then raise exception 'Write the mission first.'; end if;
    if not exists (select 1 from public.mgmt_vision_values where version_id = v.id) then raise exception 'Add at least one core value.'; end if;
    update public.mgmt_vision_versions set status = 'submitted', submitted_at = now(), submitted_by = auth.uid() where id = v.id;
    c := v.company_id; title := 'Vision and mission, version ' || v.version_no; link := '/management/vision';
  elsif p_type = 'strategic_plan' then
    select * into p from public.mgmt_strategic_plans where id = p_id for update;
    if p.id is null or not private.authorize('strategy.manage', p.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if p.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
    if not exists (select 1 from public.mgmt_plan_objectives where plan_id = p.id) then raise exception 'Add at least one objective.'; end if;
    if not exists (select 1 from public.mgmt_annual_plans where plan_id = p.id) then raise exception 'Add at least one annual plan.'; end if;
    update public.mgmt_strategic_plans set status = 'submitted', submitted_at = now(), submitted_by = auth.uid() where id = p.id;
    c := p.company_id; title := p.code || ' ' || p.title; link := '/management/plans?id=' || p.id;
  else
    raise exception 'Unknown record type.';
  end if;
  perform private.strategy_event(c, p_type, p_id, 'submitted', p_comment);
  for u in select private.strategy_approvers(c) loop
    perform private.notify(u, c, 'For approval: ' || title, link);
  end loop;
end $$;

-- ---------------------------------------------------------------- approve or reject (the only place that does)
create function public.mgmt_decide(p_type text, p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_vision_versions; p public.mgmt_strategic_plans; c uuid; submitter uuid; title text; link text;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  if p_type = 'vision_version' then
    select * into v from public.mgmt_vision_versions where id = p_id for update;
    c := v.company_id; submitter := v.submitted_by; title := 'Vision and mission, version ' || v.version_no; link := '/management/vision';
  elsif p_type = 'strategic_plan' then
    select * into p from public.mgmt_strategic_plans where id = p_id for update;
    c := p.company_id; submitter := p.submitted_by; title := p.code || ' ' || p.title; link := '/management/plans?id=' || p.id;
  else
    raise exception 'Unknown record type.';
  end if;
  if c is null or not private.authorize('strategy.approve', c) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if coalesce(v.status, p.status) <> 'submitted' then raise exception 'Only a submitted record can be decided.'; end if;
  -- The person who submitted cannot decide, unless nobody else can approve.
  if submitter = auth.uid() and exists (select 1 from private.strategy_approvers(c) a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;

  if p_type = 'vision_version' then
    if p_decision = 'approved' then
      update public.mgmt_vision_versions set status = 'superseded' where company_id = c and status = 'approved';
    end if;
    update public.mgmt_vision_versions set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = p_id;
  else
    if p_decision = 'approved' then
      update public.mgmt_strategic_plans set status = 'superseded' where plan_group_id = p.plan_group_id and status = 'approved';
    end if;
    update public.mgmt_strategic_plans set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = p_id;
  end if;
  perform private.strategy_event(c, p_type, p_id, p_decision, p_comment);
  perform private.notify(submitter, c, initcap(p_decision) || ': ' || title, link);
end $$;

-- ---------------------------------------------------------------- archive
create function public.mgmt_archive(p_type text, p_id uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_vision_versions; p public.mgmt_strategic_plans; c uuid; s text;
begin
  if btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for archiving.'; end if;
  if p_type = 'vision_version' then
    select * into v from public.mgmt_vision_versions where id = p_id for update; c := v.company_id; s := v.status;
  elsif p_type = 'strategic_plan' then
    select * into p from public.mgmt_strategic_plans where id = p_id for update; c := p.company_id; s := p.status;
  else
    raise exception 'Unknown record type.';
  end if;
  if c is null or not private.authorize('strategy.manage', c) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if s = 'archived' then raise exception 'It is already archived.'; end if;
  if s = 'submitted' then raise exception 'Approve or reject it first.'; end if;
  if p_type = 'vision_version' then update public.mgmt_vision_versions set status = 'archived' where id = p_id;
  else update public.mgmt_strategic_plans set status = 'archived' where id = p_id; end if;
  perform private.strategy_event(c, p_type, p_id, 'archived', p_comment);
end $$;

-- ---------------------------------------------------------------- progress on approved plans
create function public.mgmt_add_progress(p_type text, p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid; plan_status text;
begin
  if p_status not in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled') then raise exception 'Unknown progress status.'; end if;
  if p_type = 'objective' then
    select o.company_id, p.status into c, plan_status from public.mgmt_plan_objectives o join public.mgmt_strategic_plans p on p.id = o.plan_id where o.id = p_id;
  elsif p_type = 'initiative' then
    select i.company_id, p.status into c, plan_status from public.mgmt_initiatives i join public.mgmt_annual_plans a on a.id = i.annual_plan_id join public.mgmt_strategic_plans p on p.id = a.plan_id where i.id = p_id;
  elsif p_type = 'milestone' then
    select m.company_id, p.status into c, plan_status from public.mgmt_milestones m join public.mgmt_initiatives i on i.id = m.initiative_id join public.mgmt_annual_plans a on a.id = i.annual_plan_id join public.mgmt_strategic_plans p on p.id = a.plan_id where m.id = p_id;
  else
    raise exception 'Unknown record type.';
  end if;
  if c is null or not private.authorize('strategy.manage', c) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if plan_status <> 'approved' then raise exception 'Progress is recorded only on an approved plan.'; end if;
  if p_status in ('at_risk', 'delayed', 'cancelled') and btrim(coalesce(p_note, '')) = '' then raise exception 'Add a note explaining the status.'; end if;
  if p_type = 'objective' then update public.mgmt_plan_objectives set progress_status = p_status where id = p_id;
  elsif p_type = 'initiative' then update public.mgmt_initiatives set progress_status = p_status where id = p_id;
  else update public.mgmt_milestones set progress_status = p_status, completed_on = case when p_status = 'completed' then current_date end where id = p_id; end if;
  insert into public.mgmt_progress_notes (company_id, entity_type, entity_id, status, note) values (c, p_type, p_id, p_status, coalesce(p_note, ''));
end $$;

revoke execute on function public.mgmt_vision_draft(uuid), public.mgmt_plan_draft(uuid, text, int, int), public.mgmt_revise(text, uuid),
  public.mgmt_submit(text, uuid, text), public.mgmt_decide(text, uuid, text, text), public.mgmt_archive(text, uuid, text),
  public.mgmt_add_progress(text, uuid, text, text) from public, anon;
grant execute on function public.mgmt_vision_draft(uuid), public.mgmt_plan_draft(uuid, text, int, int), public.mgmt_revise(text, uuid),
  public.mgmt_submit(text, uuid, text), public.mgmt_decide(text, uuid, text, text), public.mgmt_archive(text, uuid, text),
  public.mgmt_add_progress(text, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- Access control pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('strategy', 'Management', 'Strategic planning', 21, 'strategy.read'),
  ('strategy-approval', 'Management', 'Strategic plan approval', 22, null);
insert into public.page_permissions (page_key, permission_key) values
  ('strategy', 'strategy.read'),
  ('strategy', 'strategy.manage'),
  ('strategy-approval', 'strategy.approve');

commit;
