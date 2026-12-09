-- A4: targets of a goal. A target belongs to one goal and covers a period inside the goal's financial year.
create table public.mgmt_targets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  goal_id uuid not null,
  metric text not null check (btrim(metric) <> ''),
  unit text not null check (btrim(unit) <> ''),
  direction text not null default 'higher_is_better' check (direction in ('higher_is_better', 'lower_is_better')),
  baseline numeric,
  target_value numeric not null,
  period_type text not null default 'annual' check (period_type in ('annual', 'quarterly', 'monthly')),
  period_start date not null,
  period_end date not null,
  source_key text references public.mgmt_data_sources (key),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (period_end >= period_start),
  unique (id, company_id),
  foreign key (goal_id, company_id) references public.mgmt_goals (id, company_id)
);
create index on public.mgmt_targets (goal_id);

create function private.target_guard() returns trigger
language plpgsql set search_path = '' as $$
declare g record;
begin
  select * into g from public.mgmt_goals where id = (to_jsonb(case when tg_op = 'DELETE' then old else new end) ->> 'goal_id')::uuid;
  if current_user = 'authenticated' and g.status is distinct from 'draft' then
    raise exception 'Submitted or approved goals cannot be changed. Create a revision instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.period_start < make_date(g.financial_year, 4, 1) or new.period_end > make_date(g.financial_year + 1, 3, 31) then
    raise exception 'The period must be inside the financial year of the goal.';
  end if;
  return new;
end $$;
revoke execute on function private.target_guard() from public;
grant execute on function private.target_guard() to authenticated;

create trigger touch before insert or update on public.mgmt_targets for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_targets for each row execute function private.keep_fixed('company_id', 'goal_id');
create trigger zz_guard before insert or update or delete on public.mgmt_targets for each row execute function private.target_guard();

alter table public.mgmt_targets enable row level security;
revoke all on public.mgmt_targets from anon, authenticated;
grant select, insert, update, delete on public.mgmt_targets to authenticated;
create policy read on public.mgmt_targets for select to authenticated using (exists (select 1 from public.mgmt_goals g where g.id = goal_id));
create policy add on public.mgmt_targets for insert to authenticated
  with check (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)));
create policy change on public.mgmt_targets for update to authenticated
  using (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)))
  with check (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)));
create policy remove on public.mgmt_targets for delete to authenticated
  using (private.authorize('goals.manage', company_id, null, (select g.department_id from public.mgmt_goals g where g.id = goal_id)));

create trigger audit after insert or update or delete on public.mgmt_targets for each row execute function private.audit();
