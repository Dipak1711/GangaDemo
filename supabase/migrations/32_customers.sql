-- Table: customers (shared by all companies)

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  category text not null default '',
  gstin text not null default '',
  pan text not null default '',
  email text not null default '',
  phone text not null default '',
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  city text not null default '',
  address text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.customers (lower(name), lower(city));

create unique index on public.customers (upper(gstin)) where gstin <> '';

create trigger master_code before insert on public.customers for each row execute function private.master_code('CUS');

create trigger touch before insert or update on public.customers for each row execute function private.touch();

alter table public.customers enable row level security;
revoke all on public.customers from anon, authenticated;
grant select, insert, update on public.customers to authenticated;

create policy read on public.customers for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customers for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customers for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customers for each row execute function private.audit();
