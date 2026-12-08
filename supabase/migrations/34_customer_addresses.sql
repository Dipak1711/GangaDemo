-- Table: customer_addresses

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  label text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default '',
  country text not null default '',
  pin text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.customer_addresses (customer_id);

create trigger touch before insert or update on public.customer_addresses for each row execute function private.touch();

alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from anon, authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;

create policy read on public.customer_addresses for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customer_addresses for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customer_addresses for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.customer_addresses for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customer_addresses for each row execute function private.audit();
