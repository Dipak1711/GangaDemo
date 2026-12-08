-- Table: units (shared by all companies)

create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.units (lower(code));

create trigger touch before insert or update on public.units for each row execute function private.touch();

alter table public.units enable row level security;
revoke all on public.units from anon, authenticated;
grant select, insert, update on public.units to authenticated;

create policy read on public.units for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.units for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.units for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.units (code, name) values ('NOS', 'Numbers'), ('KG', 'Kilogram'), ('MT', 'Metric tonne'), ('MTR', 'Metre'), ('LTR', 'Litre'), ('SET', 'Set'), ('BOX', 'Box');

create trigger audit after insert or update or delete on public.units for each row execute function private.audit();
