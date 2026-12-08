-- Table: currencies (shared by all companies)

create table public.currencies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  symbol text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.currencies for each row execute function private.touch();

alter table public.currencies enable row level security;
revoke all on public.currencies from anon, authenticated;
grant select, insert, update on public.currencies to authenticated;

create policy read on public.currencies for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.currencies for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.currencies for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.currencies (code, name, symbol) values ('INR', 'Indian Rupee', '₹'), ('USD', 'US Dollar', '$'), ('EUR', 'Euro', '€'), ('AED', 'UAE Dirham', 'AED');

create trigger audit after insert or update or delete on public.currencies for each row execute function private.audit();
