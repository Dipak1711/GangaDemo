-- Table: document_versions (never changed or removed), with the private file bucket
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id),
  company_id uuid not null,
  version_no int not null,
  storage_path text not null unique,
  file_name text not null,
  mime text not null default '',
  size int not null default 0 check (size between 0 and 5242880),
  note text not null default '',
  uploaded_by uuid,
  uploaded_at timestamptz not null default now(),
  unique (document_id, version_no)
);

create function public.add_document_version(p_document uuid, p_path text, p_file_name text, p_mime text, p_size int, p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.documents; v_id uuid;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.document_writable(d.company_id, d.department_id, d.confidentiality) then
    raise exception 'You are not allowed to add to this document.' using errcode = '42501';
  end if;
  if p_path not like d.company_id || '/' || d.id || '/%' then
    raise exception 'The file is not stored with this document.';
  end if;
  insert into public.document_versions (document_id, company_id, version_no, storage_path, file_name, mime, size, note, uploaded_by)
  values (d.id, d.company_id, coalesce((select max(version_no) from public.document_versions where document_id = d.id), 0) + 1,
          p_path, p_file_name, coalesce(p_mime, ''), p_size, coalesce(p_note, ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.add_document_version(uuid, text, text, text, int, text) from public, anon;
grant execute on function public.add_document_version(uuid, text, text, text, int, text) to authenticated;

alter table public.document_versions enable row level security;
revoke all on public.document_versions from anon, authenticated;
grant select on public.document_versions to authenticated;
-- Visible exactly when the document is.
create policy read on public.document_versions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array[
  'application/pdf', 'image/jpeg', 'image/png', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

-- Paths are company/document/file. No update or delete rules, so files are never overwritten.
create function private.can_store(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.documents d
    where d.id::text = split_part(p_path, '/', 2) and d.company_id::text = split_part(p_path, '/', 1)
      and private.document_writable(d.company_id, d.department_id, d.confidentiality))
$$;
revoke execute on function private.can_store(text) from public;
grant execute on function private.can_store(text) to authenticated;

create policy ganga_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and exists (select 1 from public.document_versions v where v.storage_path = objects.name));
create policy ganga_documents_add on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and private.can_store(objects.name));

create trigger audit after insert or update or delete on public.document_versions for each row execute function private.audit();
