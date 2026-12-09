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
