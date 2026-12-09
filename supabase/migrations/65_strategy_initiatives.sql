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
