-- Table: warehouses (each belongs to a company)

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  branch_id uuid,
  code text not null,
  name text not null check (btrim(name) <> ''),
  address text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);

create unique index on public.warehouses (company_id, lower(code));

create trigger touch before insert or update on public.warehouses for each row execute function private.touch();

create trigger keep_fixed before update on public.warehouses for each row execute function private.keep_fixed('company_id');

alter table public.warehouses enable row level security;
revoke all on public.warehouses from anon, authenticated;
grant select, insert, update on public.warehouses to authenticated;

create policy read on public.warehouses for select to authenticated using (private.is_member(company_id));
create policy add on public.warehouses for insert to authenticated with check (private.authorize('master.manage', company_id));
create policy change on public.warehouses for update to authenticated using (private.authorize('master.manage', company_id)) with check (private.authorize('master.manage', company_id));

create trigger audit after insert or update or delete on public.warehouses for each row execute function private.audit();
