-- Drop-down Lists: Sectors list, document types per section, layout for each company type (migration 99). Run once, in order, after run_part12.sql.
begin;

-- ===== 99_person2_dropdown_items_sectors_document_sections_company_layout.sql =====
-- Drop-down Lists: (1) a "Sectors" list, (2) document types that can be switched on or off per section,
-- (3) a layout template for each company type. Adds columns to dropdown_items; no existing data is changed or removed.
--   sections : for documentTypes, the places the type is offered: owner, company, branch, department, sales
--   layout   : for companyTypes, "single_owner" (one owner, no percentage split) or "multi_partner" (several partners or directors with percentages)

-- Department B's migrations replace the allowed list keys with a fixed list. Keep every existing key and add ours.
select private.prod_widen_check('public.dropdown_items', 'list_key', array['sectors']);

alter table public.dropdown_items add column if not exists sections text[] not null default '{owner,company,branch,department,sales}';
alter table public.dropdown_items add column if not exists layout text;

alter table public.dropdown_items drop constraint if exists dropdown_items_sections_check;
alter table public.dropdown_items add constraint dropdown_items_sections_check
  check (sections <@ array['owner', 'company', 'branch', 'department', 'sales']::text[]);
alter table public.dropdown_items drop constraint if exists dropdown_items_layout_check;
alter table public.dropdown_items add constraint dropdown_items_layout_check
  check (layout is null or (list_key = 'companyTypes' and layout in ('single_owner', 'multi_partner')));

-- Existing company types keep the layout they already had.
update public.dropdown_items set layout = case when label = 'Proprietorship' then 'single_owner' else 'multi_partner' end
where list_key = 'companyTypes' and layout is null;

insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select 'sectors', label, ord, false
from unnest(array['Agriculture', 'Agriculture machinery', 'Engineering', 'Manufacturing', 'Pharma', 'Chemicals', 'Food processing', 'Textiles',
  'Automobile', 'Construction', 'Trading', 'IT and services', 'Other']) with ordinality as t (label, ord)
on conflict do nothing;

commit;
