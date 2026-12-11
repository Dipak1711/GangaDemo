-- Drop-down Lists checks (scratch database only).
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
select pg_temp.as_('adm');
-- Aadhar on for Owner only
update public.dropdown_items set sections = array['owner'] where list_key = 'documentTypes' and label = 'Aadhar';
select pg_temp.ok('Aadhar is offered in Owner documents', exists (select 1 from public.dropdown_items where label='Aadhar' and active and 'owner' = any(sections)));
select pg_temp.ok('Aadhar is not offered in Company documents', not exists (select 1 from public.dropdown_items where label='Aadhar' and active and 'company' = any(sections)));
select pg_temp.ok('Aadhar is not offered in Sales', not exists (select 1 from public.dropdown_items where label='Aadhar' and active and 'sales' = any(sections)));
select pg_temp.ok('other types are still offered everywhere', pg_temp.n($$select count(*) from public.dropdown_items where list_key='documentTypes' and label='PAN Card' and sections @> array['owner','company','branch','department','sales']$$)=1);
select pg_temp.refused('unknown section refused', pg_temp.fails($$update public.dropdown_items set sections = array['moon'] where label='Aadhar'$$), 'check');
-- new company type with a layout
insert into public.dropdown_items (list_key, label, sort_order, layout) values ('companyTypes', 'Trust', 9, 'multi_partner');
select pg_temp.ok('custom company type keeps its layout', (select layout from public.dropdown_items where label='Trust') = 'multi_partner');
select pg_temp.refused('layout must be one of the two templates', pg_temp.fails($$insert into public.dropdown_items (list_key, label, sort_order, layout) values ('companyTypes','X',10,'other')$$), 'check');
select pg_temp.refused('layout only for company types', pg_temp.fails($$insert into public.dropdown_items (list_key, label, sort_order, layout) values ('sectors','Y',10,'single_owner')$$), 'check');
select pg_temp.ok('sectors list exists', pg_temp.n($$select count(*) from public.dropdown_items where list_key='sectors'$$) >= 10);
delete from public.dropdown_items where list_key='documentTypes' and label='Aadhar';
select pg_temp.ok('admin can remove a document type', not exists (select 1 from public.dropdown_items where label='Aadhar'));
select pg_temp.as_('qc');
select pg_temp.ok('non-admin cannot remove one', pg_temp.n($$with d as (delete from public.dropdown_items where label='PAN Card' returning 1) select count(*) from d$$)=0);
rollback;
\echo C8 DROPDOWN CHECKS DONE
