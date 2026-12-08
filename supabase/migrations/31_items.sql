-- Table: items (shared by all companies)

create table public.items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  item_type text not null default 'product' check (item_type in ('product', 'raw_material', 'packing_material', 'consumable')),
  category_id uuid references public.item_categories (id),
  unit_id uuid references public.units (id),
  tax_code_id uuid references public.tax_codes (id),
  description text not null default '',
  tracking text not null default 'none' check (tracking in ('none', 'batch', 'serial')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.items (lower(name));

create trigger master_code before insert on public.items for each row execute function private.master_code('ITM');

create trigger touch before insert or update on public.items for each row execute function private.touch();

alter table public.items enable row level security;
revoke all on public.items from anon, authenticated;
grant select, insert, update on public.items to authenticated;

create policy read on public.items for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.items for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.items for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.items for each row execute function private.audit();
