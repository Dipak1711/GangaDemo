-- Document code on every document: Generate the next free DOC-#### or type one; never repeated in a company (migration 102). Run once, in order, after run_part12.sql.
begin;

-- ===== 102_person2_documents_code_generate_unique.sql =====
-- Document code on every document: type one, press Generate for the next free DOC-#### of the company,
-- or leave it blank and the system gives one on save. A code is never given twice and never repeated in a company.
-- Replaces private.document_code() (from 41) so a typed or generated code is kept; behaviour for a blank code is unchanged.

create or replace function private.document_free_code(p_company uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  loop
    c := private.next_code('document:' || p_company, 'DOC-', 4);
    -- Skips any number someone already typed by hand.
    exit when not exists (select 1 from public.documents d where d.company_id = p_company and upper(d.code) = upper(c));
  end loop;
  return c;
end $$;
revoke execute on function private.document_free_code(uuid) from public;

create or replace function private.document_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := btrim(coalesce(new.code, ''));
  if new.code = '' then
    new.code := private.document_free_code(new.company_id);
  elsif length(new.code) > 30 then
    raise exception 'A document code can be at most 30 characters.';
  elsif exists (select 1 from public.documents d where d.company_id = new.company_id and upper(d.code) = upper(new.code)) then
    raise exception 'Document code % is already used. Press Generate for a new one, or type another.', new.code;
  end if;
  new.owner_id := auth.uid();
  return new;
end $$;

-- Reserves the next free code for the Generate button. Each call gives a new one, so two people never get the same code.
create or replace function public.document_next_code(p_company uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.authorize('document.upload', p_company) or private.authorize('company.update', p_company)) then
    raise exception 'You are not allowed to add documents in this company.';
  end if;
  return private.document_free_code(p_company);
end $$;
revoke execute on function public.document_next_code(uuid) from public, anon;
grant execute on function public.document_next_code(uuid) to authenticated;

commit;
