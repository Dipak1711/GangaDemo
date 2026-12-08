-- Table: branches

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  telephone text not null default '',
  fax text not null default '',
  address1 text not null default '',
  address2 text not null default '',
  city text not null default '',
  taluka text not null default '',
  district text not null default '',
  state text not null default '',
  country text not null default 'India',
  pin text not null default '',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id)
);

create index on public.branches (company_id);

create trigger touch before insert or update on public.branches for each row execute function private.touch();

create trigger assign_code before insert on public.branches for each row execute function private.assign_code();

alter table public.branches enable row level security;
revoke all on public.branches from anon, authenticated;

grant select, insert, update on public.branches to authenticated;

create policy read on public.branches for select to authenticated using (private.authorize('branch.read', company_id, id));

create policy add on public.branches for insert to authenticated with check (private.authorize('branch.create', company_id));

create policy change on public.branches for update to authenticated
  using (private.authorize('branch.update', company_id, id)) with check (private.authorize('branch.update', company_id, id));

create trigger audit after insert or update or delete on public.branches for each row execute function private.audit();
