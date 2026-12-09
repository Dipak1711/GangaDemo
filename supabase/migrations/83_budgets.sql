-- A6 Budget and Business Planning, part 1: permissions, categories, cycles, budgets and their lines.
-- Money is restricted (class S3): everything is scoped by company and department.
insert into public.permissions (key, description) values
  ('budget.read', 'View approved budgets of the departments in scope'),
  ('budget.manage', 'Draft budgets and manage budget cycles and categories'),
  ('budget.approve', 'Approve or reject budgets');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('budget.read'), ('budget.manage'), ('budget.approve')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

-- A company's own list of budget categories.
create table public.mgmt_budget_categories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.mgmt_budget_categories (company_id, lower(name));
create trigger touch before insert or update on public.mgmt_budget_categories for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_budget_categories for each row execute function private.keep_fixed('company_id');
alter table public.mgmt_budget_categories enable row level security;
revoke all on public.mgmt_budget_categories from anon, authenticated;
grant select on public.mgmt_budget_categories to authenticated;
grant insert (company_id, name) on public.mgmt_budget_categories to authenticated;
grant update (name, active) on public.mgmt_budget_categories to authenticated;
create policy read on public.mgmt_budget_categories for select to authenticated using (private.authorize('budget.read', company_id) or private.authorize('budget.manage', company_id));
create policy add on public.mgmt_budget_categories for insert to authenticated with check (private.authorize('budget.manage', company_id));
create policy change on public.mgmt_budget_categories for update to authenticated using (private.authorize('budget.manage', company_id)) with check (private.authorize('budget.manage', company_id));
create trigger audit after insert or update or delete on public.mgmt_budget_categories for each row execute function private.audit();

-- One cycle for each financial year (April to March).
create table public.mgmt_budget_cycles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  financial_year int not null check (financial_year between 2000 and 2100),
  status text not null default 'open' check (status in ('open', 'closed')),
  opens_on date,
  closes_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (closes_on is null or opens_on is null or closes_on >= opens_on),
  unique (company_id, financial_year),
  unique (id, company_id)
);
create trigger touch before insert or update on public.mgmt_budget_cycles for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_budget_cycles for each row execute function private.keep_fixed('company_id', 'financial_year');
alter table public.mgmt_budget_cycles enable row level security;
revoke all on public.mgmt_budget_cycles from anon, authenticated;
grant select on public.mgmt_budget_cycles to authenticated;
grant insert (company_id, financial_year, opens_on, closes_on) on public.mgmt_budget_cycles to authenticated;
grant update (status, opens_on, closes_on) on public.mgmt_budget_cycles to authenticated;
create policy read on public.mgmt_budget_cycles for select to authenticated using (private.authorize('budget.read', company_id) or private.authorize('budget.manage', company_id));
create policy add on public.mgmt_budget_cycles for insert to authenticated with check (private.authorize('budget.manage', company_id));
create policy change on public.mgmt_budget_cycles for update to authenticated using (private.authorize('budget.manage', company_id)) with check (private.authorize('budget.manage', company_id));
create trigger audit after insert or update or delete on public.mgmt_budget_cycles for each row execute function private.audit();

-- A department's budget for a cycle. Revisions of one budget share plan_group_id and code.
create table public.mgmt_budgets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  plan_group_id uuid not null default gen_random_uuid(),
  revision_no int not null default 1,
  code text not null,
  cycle_id uuid not null,
  department_id uuid not null,
  notes text not null default '',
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
  unique (id, company_id),
  foreign key (cycle_id, company_id) references public.mgmt_budget_cycles (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.mgmt_budgets (company_id, cycle_id);
create unique index one_approved_budget on public.mgmt_budgets (plan_group_id) where status = 'approved';
create unique index one_open_budget on public.mgmt_budgets (plan_group_id) where status in ('draft', 'submitted');

create function private.on_budget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_no = 1 and not exists (select 1 from public.mgmt_budgets where plan_group_id = new.plan_group_id) then
    if exists (select 1 from public.mgmt_budgets b where b.cycle_id = new.cycle_id and b.department_id = new.department_id and b.status <> 'archived') then
      raise exception 'This department already has a budget for the cycle.';
    end if;
    new.code := private.next_code('budget:' || new.company_id, 'BG-', 4);
  end if;
  return new;
end $$;
create function private.on_budget_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_no = 1 then perform private.strategy_event(new.company_id, 'budget', new.id, 'created', ''); end if;
  return new;
end $$;
revoke execute on function private.on_budget(), private.on_budget_created() from public;
grant execute on function private.on_budget(), private.on_budget_created() to authenticated;

create trigger touch before insert or update on public.mgmt_budgets for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_budgets for each row execute function private.keep_fixed('company_id', 'plan_group_id', 'revision_no', 'code', 'cycle_id', 'department_id');
create trigger zz_new_budget before insert on public.mgmt_budgets for each row execute function private.on_budget();
create trigger zz_guard before update on public.mgmt_budgets for each row execute function private.strategy_root_guard();
create trigger zz_created after insert on public.mgmt_budgets for each row execute function private.on_budget_created();

create function private.budget_staff(p_company uuid, p_department uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('budget.manage', p_company, null, p_department) or private.authorize('budget.approve', p_company, null, p_department)
$$;
revoke execute on function private.budget_staff(uuid, uuid) from public;
grant execute on function private.budget_staff(uuid, uuid) to authenticated;

alter table public.mgmt_budgets enable row level security;
revoke all on public.mgmt_budgets from anon, authenticated;
grant select on public.mgmt_budgets to authenticated;
-- A new budget is started by mgmt_budget_draft; only the notes are written directly.
grant update (notes) on public.mgmt_budgets to authenticated;
create policy read on public.mgmt_budgets for select to authenticated
  using ((private.authorize('budget.read', company_id, null, department_id) and status in ('approved', 'superseded')) or private.budget_staff(company_id, department_id));
create policy change on public.mgmt_budgets for update to authenticated
  using (private.authorize('budget.manage', company_id, null, department_id)) with check (private.authorize('budget.manage', company_id, null, department_id));
create trigger audit after insert or update or delete on public.mgmt_budgets for each row execute function private.audit();

-- Is this initiative part of an approved plan of the company?
create function private.initiative_approved(p_company uuid, p_initiative uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mgmt_initiatives i
    join public.mgmt_annual_plans a on a.id = i.annual_plan_id
    join public.mgmt_strategic_plans p on p.id = a.plan_id
    where i.id = p_initiative and i.company_id = p_company and p.status = 'approved')
$$;
revoke execute on function private.initiative_approved(uuid, uuid) from public;
grant execute on function private.initiative_approved(uuid, uuid) to authenticated;

-- Lines: an amount for a category in a month of the financial year (April is month 1).
create table public.mgmt_budget_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  budget_id uuid not null,
  category_id uuid not null,
  initiative_id uuid,
  period_month int not null check (period_month between 1 and 12),
  amount numeric(18, 2) not null check (amount >= 0),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (budget_id, company_id) references public.mgmt_budgets (id, company_id),
  foreign key (category_id, company_id) references public.mgmt_budget_categories (id, company_id),
  foreign key (initiative_id, company_id) references public.mgmt_initiatives (id, company_id)
);
create index on public.mgmt_budget_lines (budget_id);

create function private.budget_line_guard() returns trigger
language plpgsql set search_path = '' as $$
declare b record; c record; bid uuid;
begin
  if tg_op = 'DELETE' then bid := old.budget_id; else bid := new.budget_id; end if;
  select * into b from public.mgmt_budgets where id = bid;
  if current_user = 'authenticated' then
    if b.status is distinct from 'draft' then
      raise exception 'Submitted or approved budgets cannot be changed. Create a revision instead.';
    end if;
    select * into c from public.mgmt_budget_cycles where id = b.cycle_id;
    if c.status is distinct from 'open' then raise exception 'The budget cycle is closed.'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.initiative_id is not null then
    if not private.initiative_approved(new.company_id, new.initiative_id) then
      raise exception 'The initiative must belong to an approved strategic plan.';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.budget_line_guard() from public;
grant execute on function private.budget_line_guard() to authenticated;

create trigger touch before insert or update on public.mgmt_budget_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_budget_lines for each row execute function private.keep_fixed('company_id', 'budget_id');
create trigger zz_guard before insert or update or delete on public.mgmt_budget_lines for each row execute function private.budget_line_guard();

alter table public.mgmt_budget_lines enable row level security;
revoke all on public.mgmt_budget_lines from anon, authenticated;
grant select, delete on public.mgmt_budget_lines to authenticated;
grant insert (company_id, budget_id, category_id, initiative_id, period_month, amount, note) on public.mgmt_budget_lines to authenticated;
grant update (category_id, initiative_id, period_month, amount, note) on public.mgmt_budget_lines to authenticated;
create policy read on public.mgmt_budget_lines for select to authenticated using (exists (select 1 from public.mgmt_budgets b where b.id = budget_id));
create policy add on public.mgmt_budget_lines for insert to authenticated
  with check (private.authorize('budget.manage', company_id, null, (select b.department_id from public.mgmt_budgets b where b.id = budget_id)));
create policy change on public.mgmt_budget_lines for update to authenticated
  using (private.authorize('budget.manage', company_id, null, (select b.department_id from public.mgmt_budgets b where b.id = budget_id)))
  with check (private.authorize('budget.manage', company_id, null, (select b.department_id from public.mgmt_budgets b where b.id = budget_id)));
create policy remove on public.mgmt_budget_lines for delete to authenticated
  using (private.authorize('budget.manage', company_id, null, (select b.department_id from public.mgmt_budgets b where b.id = budget_id)));
create trigger audit after insert or update or delete on public.mgmt_budget_lines for each row execute function private.audit();

-- Totals are always calculated from the lines, never kept as a second copy. They follow the caller's access.
create function public.mgmt_budget_totals(p_company uuid) returns table (budget_id uuid, total numeric, line_count bigint)
language sql stable set search_path = '' as $$
  select l.budget_id, sum(l.amount), count(*) from public.mgmt_budget_lines l where l.company_id = p_company group by l.budget_id
$$;
revoke execute on function public.mgmt_budget_totals(uuid) from public, anon;
grant execute on function public.mgmt_budget_totals(uuid) to authenticated;
