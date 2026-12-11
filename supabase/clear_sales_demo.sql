-- Removes everything seed_sales_demo.sql added (records tagged "[Demo]" and what hangs from them). Real records are untouched.
do $clear$
declare cu uuid[] := array(select id from public.customers where name like '%[Demo]');
begin
  -- actual values are append-only; the guard is lifted only for the demo rows, then put back
  alter table public.mgmt_target_updates disable trigger zz_append_only;
  delete from public.mgmt_target_updates where target_id in (select t.id from public.mgmt_targets t join public.mgmt_goals g on g.id = t.goal_id where g.title like '%[Demo]');
  alter table public.mgmt_target_updates enable trigger zz_append_only;
  delete from public.mgmt_targets where goal_id in (select id from public.mgmt_goals where title like '%[Demo]');
  alter table public.mgmt_approval_events disable trigger zz_append_only;
  delete from public.mgmt_approval_events where entity_id in (select id from public.mgmt_goals where title like '%[Demo]');
  alter table public.mgmt_approval_events enable trigger zz_append_only;
  delete from public.mgmt_goals where title like '%[Demo]';
  delete from public.crm_activities where customer_id = any (cu) or lead_id in (select id from public.leads where name like '%[Demo]%') or enquiry_id in (select id from public.enquiries where customer_id = any (cu))
    or order_id in (select id from public.sales_orders where customer_id = any (cu)) or quotation_id in (select id from public.sales_quotations where customer_id = any (cu))
    or case_id in (select id from public.service_cases where subject like '%[Demo]' or customer_id = any (cu)) or tender_id in (select id from public.tenders where title like '%[Demo]') or dealer_id in (select id from public.dealer_profiles where customer_id = any (cu));
  delete from public.service_cases where subject like '%[Demo]' or customer_id = any (cu);
  delete from public.tender_requirements where tender_id in (select id from public.tenders where title like '%[Demo]');
  delete from public.tenders where title like '%[Demo]';
  delete from public.dealer_profiles where customer_id = any (cu);
  delete from public.sales_territories where name like '%[Demo]';
  delete from public.sales_order_lines where order_id in (select id from public.sales_orders where customer_id = any (cu));
  delete from public.sales_orders where customer_id = any (cu);
  delete from public.sales_quotation_line_costs where line_id in (select l.id from public.sales_quotation_lines l join public.sales_quotations q on q.id = l.quotation_id where q.customer_id = any (cu));
  delete from public.sales_quotation_lines where quotation_id in (select id from public.sales_quotations where customer_id = any (cu));
  delete from public.sales_quotations where customer_id = any (cu);
  delete from public.crm_item_lines where lead_id in (select id from public.leads where name like '%[Demo]%') or enquiry_id in (select id from public.enquiries where customer_id = any (cu));
  delete from public.enquiries where customer_id = any (cu);
  delete from public.leads where name like '%[Demo]%';
  delete from public.marketing_campaigns where name like '%[Demo]';
  delete from public.customer_accounts where customer_id = any (cu);
  delete from public.customer_contacts where customer_id = any (cu);
  delete from public.customer_addresses where customer_id = any (cu);
  delete from public.customers where id = any (cu);
  delete from public.items where name like '%[Demo]';
  delete from public.units where name like '%[Demo]';
end
$clear$;
