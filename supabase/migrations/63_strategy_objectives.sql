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
