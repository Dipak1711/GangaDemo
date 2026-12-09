-- A9 Risk and Issue Management, part 1: risks, their score history and their mitigations.
insert into public.permissions (key, description) values
  ('risk.read', 'View the risk register'),
  ('risk.manage', 'Log, assess and manage risks and mitigations');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('risk.read'), ('risk.manage')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

create table public.mgmt_risks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  category text not null default '',
  department_id uuid,
  owner_employee_id uuid,
  likelihood int not null check (likelihood between 1 and 5),
  impact int not null check (impact between 1 and 5),
  score int generated always as (likelihood * impact) stored,
  status text not null default 'identified' check (status in ('identified', 'assessed', 'mitigating', 'accepted', 'closed')),
  next_review date,
  confidential boolean not null default false,
  closing_note text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (owner_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_risks (company_id, status);

-- The score and status history: one row for every assessment, never changed.
create table public.mgmt_risk_updates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  risk_id uuid not null,
  likelihood int not null,
  impact int not null,
  status text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (risk_id, company_id) references public.mgmt_risks (id, company_id)
);
create index on public.mgmt_risk_updates (risk_id, created_at);
create trigger zz_append_only before update or delete on public.mgmt_risk_updates for each row execute function private.strategy_append_only();

create function private.risk_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('risk:' || new.company_id, 'RSK-', 4);
  return new;
end $$;
create function private.risk_logged() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.mgmt_risk_updates (company_id, risk_id, likelihood, impact, status, note, created_by) values (new.company_id, new.id, new.likelihood, new.impact, new.status, 'Logged', auth.uid());
  return new;
end $$;
revoke execute on function private.risk_code(), private.risk_logged() from public;
grant execute on function private.risk_code(), private.risk_logged() to authenticated;

create trigger touch before insert or update on public.mgmt_risks for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_risks for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.mgmt_risks for each row execute function private.risk_code();
create trigger zz_logged after insert on public.mgmt_risks for each row execute function private.risk_logged();

alter table public.mgmt_risks enable row level security;
alter table public.mgmt_risk_updates enable row level security;
revoke all on public.mgmt_risks, public.mgmt_risk_updates from anon, authenticated;
grant select on public.mgmt_risks, public.mgmt_risk_updates to authenticated;
-- Likelihood, impact and status change only through mgmt_risk_assess, so every change leaves a history row.
grant insert (company_id, title, description, category, department_id, owner_employee_id, likelihood, impact, next_review, confidential) on public.mgmt_risks to authenticated;
grant update (title, description, category, department_id, owner_employee_id, next_review, confidential, archived_at) on public.mgmt_risks to authenticated;
create policy read on public.mgmt_risks for select to authenticated using (
  private.authorize('risk.manage', company_id, null, department_id)
  or (private.authorize('risk.read', company_id, null, department_id) and (not confidential or private.owns(owner_employee_id))));
create policy add on public.mgmt_risks for insert to authenticated with check (private.authorize('risk.manage', company_id, null, department_id));
create policy change on public.mgmt_risks for update to authenticated
  using (private.authorize('risk.manage', company_id, null, department_id)) with check (private.authorize('risk.manage', company_id, null, department_id));
create policy read on public.mgmt_risk_updates for select to authenticated using (exists (select 1 from public.mgmt_risks r where r.id = risk_id));
create trigger audit after insert or update or delete on public.mgmt_risks for each row execute function private.audit();
create trigger audit after insert on public.mgmt_risk_updates for each row execute function private.audit();

create table public.mgmt_risk_mitigations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  risk_id uuid not null,
  action text not null check (btrim(action) <> ''),
  owner_employee_id uuid,
  due_date date,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'done', 'dropped')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (risk_id, company_id) references public.mgmt_risks (id, company_id),
  foreign key (owner_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_risk_mitigations (risk_id);
create trigger touch before insert or update on public.mgmt_risk_mitigations for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_risk_mitigations for each row execute function private.keep_fixed('company_id', 'risk_id');
alter table public.mgmt_risk_mitigations enable row level security;
revoke all on public.mgmt_risk_mitigations from anon, authenticated;
grant select, insert, update on public.mgmt_risk_mitigations to authenticated;
create policy read on public.mgmt_risk_mitigations for select to authenticated using (exists (select 1 from public.mgmt_risks r where r.id = risk_id));
create policy add on public.mgmt_risk_mitigations for insert to authenticated
  with check (private.authorize('risk.manage', company_id, null, (select r.department_id from public.mgmt_risks r where r.id = risk_id)));
create policy change on public.mgmt_risk_mitigations for update to authenticated
  using (private.authorize('risk.manage', company_id, null, (select r.department_id from public.mgmt_risks r where r.id = risk_id)))
  with check (private.authorize('risk.manage', company_id, null, (select r.department_id from public.mgmt_risks r where r.id = risk_id)));
create trigger audit after insert or update or delete on public.mgmt_risk_mitigations for each row execute function private.audit();

-- Scoring a risk or changing its status. Managers and the owner of the risk may do it.
create function public.mgmt_risk_assess(p_risk uuid, p_likelihood int, p_impact int, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.mgmt_risks;
begin
  select * into r from public.mgmt_risks where id = p_risk for update;
  if r.id is null or not (private.authorize('risk.manage', r.company_id, null, r.department_id) or (private.owns(r.owner_employee_id) and private.authorize('risk.read', r.company_id))) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  if p_likelihood not between 1 and 5 or p_impact not between 1 and 5 then raise exception 'Likelihood and impact are between 1 and 5.'; end if;
  if p_status not in ('identified', 'assessed', 'mitigating', 'accepted', 'closed') then raise exception 'Unknown status.'; end if;
  if p_status = 'closed' and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why the risk is closed.'; end if;
  update public.mgmt_risks set likelihood = p_likelihood, impact = p_impact, status = p_status,
    closing_note = case when p_status = 'closed' then p_note else null end where id = r.id;
  insert into public.mgmt_risk_updates (company_id, risk_id, likelihood, impact, status, note) values (r.company_id, r.id, p_likelihood, p_impact, p_status, coalesce(p_note, ''));
end $$;
revoke execute on function public.mgmt_risk_assess(uuid, int, int, text, text) from public, anon;
grant execute on function public.mgmt_risk_assess(uuid, int, int, text, text) to authenticated;
