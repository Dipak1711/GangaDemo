-- Table: vendors (shared by all companies)

create table public.vendors (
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
  payment_terms text not null default '',
  qualification text not null default 'pending' check (qualification in ('pending', 'approved', 'rejected')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.vendors (lower(name), lower(city));

create unique index on public.vendors (upper(gstin)) where gstin <> '';

create trigger master_code before insert on public.vendors for each row execute function private.master_code('VEN');

create trigger touch before insert or update on public.vendors for each row execute function private.touch();

alter table public.vendors enable row level security;
revoke all on public.vendors from anon, authenticated;
grant select, insert, update on public.vendors to authenticated;

create policy read on public.vendors for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendors for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendors for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendors for each row execute function private.audit();
