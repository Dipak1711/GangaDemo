-- Table: countries (shared by all companies)

create table public.countries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  iso_code text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.countries (lower(name));

create trigger touch before insert or update on public.countries for each row execute function private.touch();

alter table public.countries enable row level security;
revoke all on public.countries from anon, authenticated;
grant select, insert, update on public.countries to authenticated;

create policy read on public.countries for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.countries for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.countries for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.countries (name, iso_code) values ('India', 'IN'), ('United Arab Emirates', 'AE'), ('United States', 'US'), ('Kenya', 'KE'), ('Nepal', 'NP');

create trigger audit after insert or update or delete on public.countries for each row execute function private.audit();
