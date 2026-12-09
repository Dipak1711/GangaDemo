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
