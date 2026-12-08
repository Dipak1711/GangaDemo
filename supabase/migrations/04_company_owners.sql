-- Table: company_owners

-- Proprietor, partners or directors.
create table public.company_owners (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  salutation text not null default '',
  name text not null check (btrim(name) <> ''),
  designation text not null default '',
  mobile text not null default '',
  email text not null default '',
  share_pct numeric(5, 2) check (share_pct between 0 and 100),
  profit_pct numeric(5, 2) check (profit_pct between 0 and 100),
  loss_pct numeric(5, 2) check (loss_pct between 0 and 100),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id)
);

create index on public.company_owners (company_id);

create trigger touch before insert or update on public.company_owners for each row execute function private.touch();

create trigger assign_code before insert on public.company_owners for each row execute function private.assign_code();

alter table public.company_owners enable row level security;
revoke all on public.company_owners from anon, authenticated;

grant select, insert, update on public.company_owners to authenticated;

create policy read on public.company_owners for select to authenticated using (private.authorize('company.read', company_id));
create policy add on public.company_owners for insert to authenticated with check (private.authorize('company.update', company_id));
create policy change on public.company_owners for update to authenticated using (private.authorize('company.update', company_id)) with check (private.authorize('company.update', company_id));
create policy remove on public.company_owners for delete to authenticated using (private.authorize('company.update', company_id));

create trigger audit after insert or update or delete on public.company_owners for each row execute function private.audit();
