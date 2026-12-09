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
