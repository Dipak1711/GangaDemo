-- Table: document_access_events (who opened what)
create table public.document_access_events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id),
  company_id uuid not null,
  user_id uuid not null,
  action text not null check (action in ('view', 'download')),
  at timestamptz not null default now()
);

create function public.log_document_access(p_document uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or not private.document_visible(d.company_id, d.department_id, d.confidentiality, d.owner_id, d.entity_type, d.entity_id) then
    raise exception 'You are not allowed to open this document.' using errcode = '42501';
  end if;
  insert into public.document_access_events (document_id, company_id, user_id, action) values (d.id, d.company_id, auth.uid(), p_action);
end $$;
revoke execute on function public.log_document_access(uuid, text) from public, anon;
grant execute on function public.log_document_access(uuid, text) to authenticated;

alter table public.document_access_events enable row level security;
revoke all on public.document_access_events from anon, authenticated;
grant select on public.document_access_events to authenticated;
create policy read on public.document_access_events for select to authenticated using (private.authorize('audit.read', company_id));
