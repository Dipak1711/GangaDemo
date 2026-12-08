-- Table: companies

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  brand text not null default '',
  sector text not null default '',
  company_type text not null default '',
  taglines text[] not null default '{}',
  website text not null default '',
  currency text not null default 'INR',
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
  row_version int not null default 1
);

create trigger touch before insert or update on public.companies for each row execute function private.touch();

create trigger assign_code before insert on public.companies for each row execute function private.assign_code();

alter table public.companies enable row level security;
revoke all on public.companies from anon, authenticated;

grant select, insert, update on public.companies to authenticated;

create policy read on public.companies for select to authenticated using (private.is_member(id));

create policy add on public.companies for insert to authenticated with check (private.is_system_admin());

create policy change on public.companies for update to authenticated
  using (private.authorize('company.update', id)) with check (private.authorize('company.update', id));

create trigger audit after insert or update or delete on public.companies for each row execute function private.audit();
