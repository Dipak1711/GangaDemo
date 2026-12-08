-- Table: designations

create table public.designations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  level int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);

create unique index designations_name_key on public.designations (company_id, lower(name)) where archived_at is null;

create trigger touch before insert or update on public.designations for each row execute function private.touch();

alter table public.designations enable row level security;
revoke all on public.designations from anon, authenticated;

grant select, insert, update on public.designations to authenticated;

create policy read on public.designations for select to authenticated using (private.is_member(company_id));

create policy add on public.designations for insert to authenticated with check (private.authorize('designation.manage', company_id));

create policy change on public.designations for update to authenticated
  using (private.authorize('designation.manage', company_id)) with check (private.authorize('designation.manage', company_id));

create trigger audit after insert or update or delete on public.designations for each row execute function private.audit();
