-- Table: branch_contacts

create table public.branch_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  branch_id uuid not null,
  name text not null default '',
  mobile text not null default '',
  whatsapp text not null default '',
  email text not null default '',
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);

create index on public.branch_contacts (branch_id);

alter table public.branch_contacts enable row level security;
revoke all on public.branch_contacts from anon, authenticated;

grant select, insert, update, delete on public.branch_contacts to authenticated;

create policy read on public.branch_contacts for select to authenticated using (private.authorize('branch.read', company_id, branch_id));

create policy add on public.branch_contacts for insert to authenticated with check (private.authorize('branch.update', company_id, branch_id));

create policy change on public.branch_contacts for update to authenticated
  using (private.authorize('branch.update', company_id, branch_id)) with check (private.authorize('branch.update', company_id, branch_id));

create policy remove on public.branch_contacts for delete to authenticated using (private.authorize('branch.update', company_id, branch_id));

create trigger audit after insert or update or delete on public.branch_contacts for each row execute function private.audit();
