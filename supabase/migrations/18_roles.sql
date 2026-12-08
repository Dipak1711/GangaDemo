-- Table: roles

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  description text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.roles for each row execute function private.touch();

alter table public.roles enable row level security;
revoke all on public.roles from anon, authenticated;

grant select, insert, update, delete on public.roles to authenticated;

create policy read on public.roles for select to authenticated using (private.is_active_user());

create policy add on public.roles for insert to authenticated with check (private.is_system_admin());

create policy change on public.roles for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

create policy remove on public.roles for delete to authenticated using (private.is_system_admin());

insert into public.roles (name, description) values
  ('ERP Administrator', 'Full access within a company'),
  ('Management', 'Views the whole company'),
  ('HR Officer', 'Manages employees'),
  ('Department Manager', 'Views their own department'),
  ('Department Employee', 'Views their own record');

create trigger audit after insert or update or delete on public.roles for each row execute function private.audit();
