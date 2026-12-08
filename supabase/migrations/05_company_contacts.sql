-- Table: company_contacts

create table public.company_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department text not null default '',
  label text not null default '',
  email text not null default '',
  mobile text not null default '',
  whatsapp text not null default '',
  sort_order int not null default 0
);

create index on public.company_contacts (company_id);

alter table public.company_contacts enable row level security;
revoke all on public.company_contacts from anon, authenticated;

grant select, insert, update, delete on public.company_contacts to authenticated;

create policy read on public.company_contacts for select to authenticated using (private.authorize('company.read', company_id));
create policy add on public.company_contacts for insert to authenticated with check (private.authorize('company.update', company_id));
create policy change on public.company_contacts for update to authenticated using (private.authorize('company.update', company_id)) with check (private.authorize('company.update', company_id));
create policy remove on public.company_contacts for delete to authenticated using (private.authorize('company.update', company_id));

create trigger audit after insert or update or delete on public.company_contacts for each row execute function private.audit();
