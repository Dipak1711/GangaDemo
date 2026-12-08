-- Table: transporters (shared by all companies)

create table public.transporters (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  gstin text not null default '',
  contact_person text not null default '',
  phone text not null default '',
  email text not null default '',
  city text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.transporters (lower(name));

create trigger master_code before insert on public.transporters for each row execute function private.master_code('TRN');

create trigger touch before insert or update on public.transporters for each row execute function private.touch();

alter table public.transporters enable row level security;
revoke all on public.transporters from anon, authenticated;
grant select, insert, update on public.transporters to authenticated;

create policy read on public.transporters for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.transporters for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.transporters for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.transporters for each row execute function private.audit();
