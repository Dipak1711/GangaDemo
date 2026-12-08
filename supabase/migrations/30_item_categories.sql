-- Table: item_categories (shared by all companies)

create table public.item_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  item_type text not null default 'product' check (item_type in ('product', 'raw_material', 'packing_material', 'consumable')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.item_categories (item_type, lower(name));

create trigger touch before insert or update on public.item_categories for each row execute function private.touch();

alter table public.item_categories enable row level security;
revoke all on public.item_categories from anon, authenticated;
grant select, insert, update on public.item_categories to authenticated;

create policy read on public.item_categories for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.item_categories for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.item_categories for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.item_categories for each row execute function private.audit();
