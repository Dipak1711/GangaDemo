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
