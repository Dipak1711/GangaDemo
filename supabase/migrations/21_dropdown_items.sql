-- Table: dropdown_items

create table public.dropdown_items (
  id uuid primary key default gen_random_uuid(),
  list_key text not null check (list_key in ('documentTypes', 'companyTypes', 'salutations')),
  label text not null check (btrim(label) <> ''),
  active boolean not null default true,
  is_identity boolean not null default false,
  sort_order int not null default 0
);

create unique index on public.dropdown_items (list_key, lower(label));

alter table public.dropdown_items enable row level security;
revoke all on public.dropdown_items from anon, authenticated;

grant select, insert, update, delete on public.dropdown_items to authenticated;

create policy read on public.dropdown_items for select to authenticated using (private.is_active_user());

create policy add on public.dropdown_items for insert to authenticated with check (private.is_system_admin());

create policy change on public.dropdown_items for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

create policy remove on public.dropdown_items for delete to authenticated using (private.is_system_admin());

insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select 'documentTypes', label, ord, label in ('Aadhar', 'PAN Card', 'Bank Passbook')
from unnest(array['Aadhar', 'Bank Passbook', 'Firm Document', 'GST No Certificate', 'IEC Number Certificate', 'MSME Certificate',
  'PAN Card', 'TAN Number', 'TIN No Certificate', 'Rent Agreement', 'Tagline Registration', 'Trademark Certificate'])
  with ordinality as t (label, ord)
union all
select 'companyTypes', label, ord, false
from unnest(array['Proprietorship', 'Partnership', 'LLP', 'Private Limited']) with ordinality as t (label, ord)
union all
select 'salutations', label, ord, false
from unnest(array['Mr.', 'Mrs.', 'Ms.']) with ordinality as t (label, ord);

create trigger audit after insert or update or delete on public.dropdown_items for each row execute function private.audit();
