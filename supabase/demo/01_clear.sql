-- Removes demo/01_organisation_master.sql data.
do $c$
begin
  delete from public.notifications where title like 'Demo:%' or title like '%[Demo]%';
  delete from public.mgmt_announcements where title like '%[Demo]';
  delete from public.task_comments where task_id in (select id from public.tasks where title like '%[Demo]');
  delete from public.tasks where title like '%[Demo]';
  delete from public.storage_locations where warehouse_id in (select id from public.warehouses where name like '%[Demo]');
  delete from public.warehouses where name like '%[Demo]';
  delete from public.customer_addresses where customer_id in (select id from public.customers where name like '%[Demo]');
  delete from public.transporters where name like '%[Demo]';
  delete from public.vendor_addresses where vendor_id in (select id from public.vendors where name like '%[Demo]');
  delete from public.vendor_contacts where vendor_id in (select id from public.vendors where name like '%[Demo]');
  delete from public.vendors where name like '%[Demo]';
  delete from public.tax_codes where code like '%-DEMO';
  delete from public.employee_assignments where employee_id in (select id from public.employees where last_name like '%[Demo]');
  delete from public.employee_private where employee_id in (select id from public.employees where last_name like '%[Demo]');
  delete from public.employees where last_name like '%[Demo]';
  delete from public.designations where name like '%[Demo]';
  delete from public.branch_departments where branch_id in (select id from public.branches where name like '%[Demo]');
  delete from public.branch_contacts where branch_id in (select id from public.branches where name like '%[Demo]');
  delete from public.branches where name like '%[Demo]';
  delete from public.company_social_links where platform like '%[Demo]';
  delete from public.company_contacts where label like '%[Demo]';
  delete from public.company_owners where name like '%[Demo]';
end
$c$;
