-- Drop-down Lists: Main Departments; safer list widening (migration 103). Run once, in order, after run_part12.sql.
begin;

-- ===== 103_person2_dropdown_items_main_departments.sql =====
-- Drop-down Lists: "Main Departments", the names offered when a main (top-level) department is added
-- in Company Profile → Department. Seeded with the eleven standard departments A–K. Adds rows only.
-- Departments themselves already support sub-departments (departments.parent_id), so no table changes.

-- Fix for private.prod_widen_check (from 91): it must change the column's own check, not another check that
-- mentions the column. Same function, safer choice of constraint.
create or replace function private.prod_widen_check(p_table text, p_column text, p_values text[]) returns void
language plpgsql set search_path = '' as $$
declare c record; expr text;
begin
  select conname, pg_get_constraintdef(oid) as def into c
  from pg_constraint where conrelid = p_table::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%' || p_column || '%'
  -- The column's own check (named <table>_<column>_check) first, not another check that merely mentions the column.
  order by (conname = split_part(p_table, '.', 2) || '_' || p_column || '_check') desc, conname limit 1;
  if c.conname is null then raise exception 'No check on %.%', p_table, p_column; end if;
  if (select bool_and(c.def like '%''' || v || '''%') from unnest(p_values) v) then return; end if;
  expr := regexp_replace(c.def, '^CHECK ', '');
  execute format('alter table %s drop constraint %I', p_table, c.conname);
  execute format('alter table %s add constraint %I check (%s or %I = any (%L::text[]))', p_table, c.conname, expr, p_column, p_values);
end $$;
revoke execute on function private.prod_widen_check(text, text, text[]) from public;

-- The company-type layout rule from 99, restored exactly (an earlier run of the helper could have widened it by mistake).
alter table public.dropdown_items drop constraint if exists dropdown_items_layout_check;
alter table public.dropdown_items add constraint dropdown_items_layout_check
  check (layout is null or (list_key = 'companyTypes' and layout in ('single_owner', 'multi_partner')));

-- Department B's migrations replace the allowed list keys with a fixed list. Keep every existing key and add ours.
select private.prod_widen_check('public.dropdown_items', 'list_key', array['sectors', 'mainDepartments']);

insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select 'mainDepartments', label, ord, false
from unnest(array['Management & Administration', 'Sales & Marketing', 'Engineering, Design & Production', 'Purchase, Supply Chain & Warehouse',
  'Finance & Accounts', 'Legal & Compliance', 'HR & Administration', 'Assets & Maintenance', 'IT, ERP & Digital Systems',
  'Business Extensions (Export, Import, Tender, Exhibition & After-Sales Service)', 'Government Information & Compliance Centre'])
  with ordinality as t (label, ord)
on conflict do nothing;

commit;
