-- Table: documents (the record; the files are in document_versions)
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  title text not null check (btrim(title) <> ''),
  category text not null default '',
  number text not null default '',
  department_id uuid,
  entity_type text not null default 'company' check (entity_type in ('company', 'branch', 'employee', 'customer', 'vendor')),
  entity_id uuid,
  confidentiality text not null default 'internal' check (confidentiality in ('internal', 'confidential')),
  expiry_date date,
  owner_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.documents (company_id);
create index on public.documents (entity_type, entity_id);

create function private.document_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('document:' || new.company_id, 'DOC-', 4);
  new.owner_id := auth.uid();
  return new;
end $$;
revoke execute on function private.document_code() from public;
create trigger document_code before insert on public.documents for each row execute function private.document_code();
create trigger touch before insert or update on public.documents for each row execute function private.touch();
create trigger keep_fixed before update on public.documents for each row execute function private.keep_fixed('company_id', 'code', 'owner_id', 'entity_type', 'entity_id');

-- Who may see a document: confidential ones need their own permission. People always see their own papers.
create function private.document_visible(p_company uuid, p_department uuid, p_confidentiality text, p_owner uuid, p_entity_type text, p_entity uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and (
    p_owner = auth.uid()
    or (p_entity_type = 'employee' and exists (select 1 from public.employees e where e.id = p_entity and e.user_id = auth.uid()))
    or (private.authorize('document.read', p_company, null, p_department)
        and (p_confidentiality = 'internal' or private.authorize('document.confidential', p_company)))
  )
$$;
create function private.document_writable(p_company uuid, p_department uuid, p_confidentiality text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('document.upload', p_company, null, p_department)
     and (p_confidentiality = 'internal' or private.authorize('document.confidential', p_company))
$$;
revoke execute on function private.document_visible(uuid, uuid, text, uuid, text, uuid), private.document_writable(uuid, uuid, text) from public;
grant execute on function private.document_visible(uuid, uuid, text, uuid, text, uuid), private.document_writable(uuid, uuid, text) to authenticated;

alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, insert, update on public.documents to authenticated;
create policy read on public.documents for select to authenticated
  using (private.document_visible(company_id, department_id, confidentiality, owner_id, entity_type, entity_id));
create policy add on public.documents for insert to authenticated
  with check (private.document_writable(company_id, department_id, confidentiality));
create policy change on public.documents for update to authenticated
  using (private.document_writable(company_id, department_id, confidentiality))
  with check (private.document_writable(company_id, department_id, confidentiality));

create trigger audit after insert or update or delete on public.documents for each row execute function private.audit();
