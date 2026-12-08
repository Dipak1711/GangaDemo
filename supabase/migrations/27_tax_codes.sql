-- Table: tax_codes (shared by all companies)

create table public.tax_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null check (btrim(name) <> ''),
  rate numeric(5, 2) not null default 0 check (rate between 0 and 100),
  effective_from date not null default current_date,
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.tax_codes (lower(code), effective_from);

create trigger touch before insert or update on public.tax_codes for each row execute function private.touch();

alter table public.tax_codes enable row level security;
revoke all on public.tax_codes from anon, authenticated;
grant select, insert, update on public.tax_codes to authenticated;

create policy read on public.tax_codes for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.tax_codes for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.tax_codes for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.tax_codes for each row execute function private.audit();
