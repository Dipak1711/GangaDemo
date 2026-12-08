-- Table: company_social_links

create table public.company_social_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  platform text not null default '',
  url text not null default ''
);

create index on public.company_social_links (company_id);

alter table public.company_social_links enable row level security;
revoke all on public.company_social_links from anon, authenticated;

grant select, insert, update, delete on public.company_social_links to authenticated;

create policy read on public.company_social_links for select to authenticated using (private.authorize('company.read', company_id));
create policy add on public.company_social_links for insert to authenticated with check (private.authorize('company.update', company_id));
create policy change on public.company_social_links for update to authenticated using (private.authorize('company.update', company_id)) with check (private.authorize('company.update', company_id));
create policy remove on public.company_social_links for delete to authenticated using (private.authorize('company.update', company_id));

create trigger audit after insert or update or delete on public.company_social_links for each row execute function private.audit();
