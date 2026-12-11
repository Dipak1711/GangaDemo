-- Delete checks (scratch database only).
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
select pg_temp.as_('pg');
insert into public.item_categories (id, name, item_type) values ('00000000-0000-0000-0000-00000000ca01','Temp cat','raw_material');
select pg_temp.as_('adm');
select pg_temp.ok('admin deletes an unused category', pg_temp.fails($$delete from public.item_categories where id='00000000-0000-0000-0000-00000000ca01'$$) is null);
select pg_temp.ok('category is gone', pg_temp.n($$select count(*) from public.item_categories where id='00000000-0000-0000-0000-00000000ca01'$$)=0);
select pg_temp.as_('pg');
insert into public.item_categories (id, name, item_type) values ('00000000-0000-0000-0000-00000000ca02','Temp cat 2','raw_material');
select pg_temp.as_('qc');
select pg_temp.ok('QC inspector cannot delete master data', pg_temp.n($$with d as (delete from public.item_categories where id='00000000-0000-0000-0000-00000000ca02' returning 1) select count(*) from d$$)=0);
select pg_temp.as_('pg');
select pg_temp.as_('adm');
select pg_temp.ok('companies still not deletable', pg_temp.fails($$delete from public.companies$$) is not null);
select pg_temp.as_('adm');
do $$
declare co uuid := '00000000-0000-0000-0000-00000000c0c0'; spec uuid; spec2 uuid; bom uuid; nos uuid; sa uuid;
begin
  insert into public.eng_specifications (company_id, item_id, title) values (co, '00000000-0000-0000-0000-00000000f001', 'Del spec') returning id into spec;
  insert into public.eng_spec_parameters (company_id, spec_id, parameter) values (co, spec, 'P');
  delete from public.eng_specifications where id = spec;
  perform pg_temp.ok('draft spec deleted together with its parameters', not exists (select 1 from public.eng_spec_parameters where spec_id = spec));
  insert into public.eng_specifications (company_id, item_id, title) values (co, '00000000-0000-0000-0000-00000000f001', 'Appr spec') returning id into spec2;
  perform pg_temp.as_('pg');
  update public.eng_specifications set status = 'approved' where id = spec2;
  perform pg_temp.as_('adm');
  delete from public.eng_specifications where id = spec2;
  perform pg_temp.ok('approved spec is not deleted', exists (select 1 from public.eng_specifications where id = spec2));
  select id into nos from public.units limit 1;
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, '00000000-0000-0000-0000-00000000f001', 1, nos) returning id into bom;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (co, bom, '00000000-0000-0000-0000-00000000f002', 2, nos);
  delete from public.bom_headers where id = bom;
  perform pg_temp.ok('draft BOM deleted together with its lines', not exists (select 1 from public.bom_lines where bom_id = bom));
end $$;
rollback;
\echo C7 DELETE CHECKS DONE
