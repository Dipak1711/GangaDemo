-- Table: storage_locations

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  warehouse_id uuid not null,
  code text not null,
  rack text not null default '',
  bin text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);

create unique index on public.storage_locations (warehouse_id, lower(code));

create trigger touch before insert or update on public.storage_locations for each row execute function private.touch();

alter table public.storage_locations enable row level security;
revoke all on public.storage_locations from anon, authenticated;
grant select, insert, update on public.storage_locations to authenticated;

create policy read on public.storage_locations for select to authenticated using (private.is_member(company_id));
create policy add on public.storage_locations for insert to authenticated with check (private.authorize('master.manage', company_id));
create policy change on public.storage_locations for update to authenticated using (private.authorize('master.manage', company_id)) with check (private.authorize('master.manage', company_id));

create trigger audit after insert or update or delete on public.storage_locations for each row execute function private.audit();
