-- Delete icon support: masters any time, workflow records (Departments B and C) only at their first stage, with their lines (migration 97). Run once, in order, after run_part12.sql.
begin;

-- ===== 97_person2_delete_entries_masters_and_deptC_drafts.sql =====
-- Lets people with the edit permission delete entries from list pages across departments.
-- Master data: any time. Records that follow a workflow (Departments B and C): only while still at their first, unapproved stage.
-- Additive: grants DELETE and adds a "remove_entry" policy that reuses each table's existing edit condition.
-- Rows that are used elsewhere are still refused by their foreign keys, so those must be archived instead.
-- Not touched: companies, branches, employees, users, roles, workflows and approved/progressed records.
do $$
declare
  t text;
  q text;
  early jsonb := '{
    "bom_headers": ["draft"], "eng_specifications": ["draft"], "eng_drawings": ["draft"], "prod_plans": ["draft"], "prod_orders": ["draft"],
    "sales_quotations": ["draft"], "sales_orders": ["draft"], "leads": ["new", "contacted"], "enquiries": ["new"],
    "marketing_campaigns": ["planned"], "service_cases": ["open"], "tenders": ["identified"], "dealer_profiles": ["applied"]}';
  masters text[] := array['item_categories', 'units', 'unit_conversions', 'countries', 'states', 'currencies', 'tax_codes',
    'transporters', 'warehouses', 'storage_locations', 'designations', 'departments', 'items', 'vendors', 'customers', 'sales_territories'];
begin
  foreach t in array masters || array(select jsonb_object_keys(early)) loop
    if to_regclass('public.' || t) is null then continue; end if;
    select coalesce(qual, 'true') into q from pg_policies
      where schemaname = 'public' and tablename = t and cmd = 'UPDATE' order by policyname limit 1;
    if q is null then continue; end if;
    if early ? t then
      q := '(' || q || ') and status in (' || (select string_agg(quote_literal(v), ', ') from jsonb_array_elements_text(early -> t) v) || ')';
    end if;
    execute format('grant delete on public.%I to authenticated', t);
    execute format('drop policy if exists remove_entry on public.%I', t);
    execute format('create policy remove_entry on public.%I for delete to authenticated using (%s)', t, q);
  end loop;
end $$;

-- Deleting a draft record also removes its own lines (they have no meaning without it). Runs as the person deleting,
-- so the same permissions and draft-only guards on the lines still apply.
create or replace function private.delete_own_lines() returns trigger language plpgsql set search_path = '' as $$
declare child text := tg_argv[0]; fk text := tg_argv[1];
begin
  if to_regclass('public.' || child) is not null then
    execute format('delete from public.%I where %I = $1', child, fk) using old.id;
  end if;
  return old;
end $$;
do $$
declare r record;
begin
  for r in select * from (values
    ('eng_specifications', 'eng_spec_parameters', 'spec_id'), ('bom_headers', 'bom_lines', 'bom_id'), ('bom_headers', 'bom_operations', 'bom_id'),
    ('sales_quotations', 'sales_quotation_lines', 'quotation_id'), ('sales_orders', 'sales_order_lines', 'order_id')) as v (parent, child, fk)
  loop
    if to_regclass('public.' || r.parent) is null or to_regclass('public.' || r.child) is null then continue; end if;
    execute format('drop trigger if exists aa_delete_%s on public.%I', r.child, r.parent);
    execute format('create trigger aa_delete_%s before delete on public.%I for each row execute function private.delete_own_lines(%L, %L)', r.child, r.parent, r.child, r.fk);
  end loop;
end $$;


commit;
