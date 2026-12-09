-- A5 Department Performance: permissions and indicators. A department's indicators are measured regularly against an optional A4 target.
insert into public.permissions (key, description) values
  ('perf.read', 'View department performance'),
  ('perf.manage', 'Define performance indicators'),
  ('perf.enter', 'Enter readings and write performance reviews'),
  ('perf.acknowledge', 'Acknowledge or return performance reviews');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('perf.read'), ('perf.manage'), ('perf.enter'), ('perf.acknowledge')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

create table public.mgmt_perf_indicators (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  department_id uuid not null,
  name text not null check (btrim(name) <> ''),
  unit text not null check (btrim(unit) <> ''),
  frequency text not null check (frequency in ('monthly', 'quarterly')),
  direction text not null default 'higher_is_better' check (direction in ('higher_is_better', 'lower_is_better')),
  target_id uuid,
  source_key text references public.mgmt_data_sources (key),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (target_id, company_id) references public.mgmt_targets (id, company_id)
);
create index on public.mgmt_perf_indicators (company_id, department_id);

create function private.on_indicator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('indicator:' || new.company_id, 'IND-', 4);
  return new;
end $$;
revoke execute on function private.on_indicator() from public;
grant execute on function private.on_indicator() to authenticated;

create trigger touch before insert or update on public.mgmt_perf_indicators for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_perf_indicators for each row execute function private.keep_fixed('company_id', 'code', 'department_id', 'frequency');
create trigger zz_new_indicator before insert on public.mgmt_perf_indicators for each row execute function private.on_indicator();

alter table public.mgmt_perf_indicators enable row level security;
revoke all on public.mgmt_perf_indicators from anon, authenticated;
grant select on public.mgmt_perf_indicators to authenticated;
grant insert (company_id, department_id, name, unit, frequency, direction, target_id, source_key) on public.mgmt_perf_indicators to authenticated;
grant update (name, unit, direction, target_id, source_key, archived_at) on public.mgmt_perf_indicators to authenticated;
create policy read on public.mgmt_perf_indicators for select to authenticated using (private.authorize('perf.read', company_id, null, department_id));
create policy add on public.mgmt_perf_indicators for insert to authenticated with check (private.authorize('perf.manage', company_id, null, department_id));
create policy change on public.mgmt_perf_indicators for update to authenticated
  using (private.authorize('perf.manage', company_id, null, department_id)) with check (private.authorize('perf.manage', company_id, null, department_id));

create trigger audit after insert or update or delete on public.mgmt_perf_indicators for each row execute function private.audit();
