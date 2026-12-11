-- Removes demo/05_purchase_warehouse.sql data. The ledger and history are append-only, so those guards are lifted for this transaction only.
do $c$
declare tg record; it uuid[] := array(select id from public.items where name like '%[Demo] (D)');
begin
  for tg in select tgrelid::regclass::text t from pg_trigger where tgname = 'zz_append_only' and (tgrelid::regclass::text in ('stock_ledger', 'stock_ledger_values', 'purchase_events', 'grn_inspections')) loop execute format('alter table %s disable trigger zz_append_only', tg.t); end loop;
  delete from public.purchase_events where subject like '%[Demo]%' or notes like '%[Demo]%' or entity_id in (
    select id from public.purchase_requisitions where purpose like '%[Demo]%' union select id from public.rfqs where title like '%[Demo]%' union select id from public.purchase_orders where vendor_id in (select id from public.vendors where name like '%[Demo]')
    union select id from public.grns where vendor_id in (select id from public.vendors where name like '%[Demo]') union select id from public.purchase_invoices where invoice_no like '%[Demo]'
    union select id from public.supplier_returns where reason like '%[Demo]%' union select id from public.stock_documents where reason like '%[Demo]%' or id in (select document_id from public.stock_document_lines where item_id = any (it)) union select id from public.inward_shipments where vendor_id in (select id from public.vendors where name like '%[Demo]')
    union select id from public.vendors where name like '%[Demo]');
  delete from public.stock_ledger_values where ledger_id in (select id from public.stock_ledger where item_id = any (it));
  delete from public.stock_ledger where item_id = any (it);
  delete from public.stock_reservations where item_id = any (it);
  delete from public.stock_document_lines where document_id in (select id from public.stock_documents where company_id in (select company_id from public.stock_documents) and (reason like '%[Demo]%' or id in (select document_id from public.stock_document_lines where item_id = any (it))));
  delete from public.stock_documents where reason like '%[Demo]%' or (doc_type = 'audit' and not exists (select 1 from public.stock_document_lines l where l.document_id = stock_documents.id) and warehouse_id in (select id from public.warehouses where name like '%[Demo]'));
  delete from public.supplier_return_lines where return_id in (select id from public.supplier_returns where reason like '%[Demo]%');
  delete from public.supplier_returns where reason like '%[Demo]%';
  delete from public.purchase_invoice_lines where invoice_id in (select id from public.purchase_invoices where invoice_no like '%[Demo]');
  delete from public.purchase_invoices where invoice_no like '%[Demo]';
  delete from public.grn_inspections where grn_line_id in (select id from public.grn_lines where item_id = any (it));
  delete from public.grn_lines where item_id = any (it);
  delete from public.grns where vendor_id in (select id from public.vendors where name like '%[Demo]') and not exists (select 1 from public.grn_lines l where l.grn_id = grns.id);
  delete from public.inward_shipments where vendor_id in (select id from public.vendors where name like '%[Demo]');
  delete from public.purchase_order_lines where po_id in (select id from public.purchase_orders where vendor_id in (select id from public.vendors where name like '%[Demo]'));
  delete from public.purchase_orders where vendor_id in (select id from public.vendors where name like '%[Demo]');
  update public.rfqs set selected_quotation_id = null where title like '%[Demo]%';
  delete from public.vendor_quotation_lines where quotation_id in (select q.id from public.vendor_quotations q join public.rfqs r on r.id = q.rfq_id where r.title like '%[Demo]%');
  delete from public.vendor_quotations where rfq_id in (select id from public.rfqs where title like '%[Demo]%');
  delete from public.rfq_lines where rfq_id in (select id from public.rfqs where title like '%[Demo]%');
  delete from public.rfqs where title like '%[Demo]%';
  delete from public.purchase_requisition_lines where requisition_id in (select id from public.purchase_requisitions where purpose like '%[Demo]%');
  delete from public.purchase_requisitions where purpose like '%[Demo]%';
  delete from public.item_stock_settings where item_id = any (it);
  delete from public.vendor_items where item_id = any (it);
  delete from public.vendor_bank_accounts where vendor_id in (select id from public.vendors where name like '%[Demo]');
  delete from public.items where id = any (it);
  for tg in select tgrelid::regclass::text t from pg_trigger where tgname = 'zz_append_only' and (tgrelid::regclass::text in ('stock_ledger', 'stock_ledger_values', 'purchase_events', 'grn_inspections')) loop execute format('alter table %s enable trigger zz_append_only', tg.t); end loop;
end
$c$;
-- Removes demo/04_workflows_documents.sql data.
do $c$
begin
  delete from public.document_versions where document_id in (select id from public.documents where title like '%[Demo]');
  delete from public.document_access_events where document_id in (select id from public.documents where title like '%[Demo]');
  delete from public.documents where title like '%[Demo]';
  delete from public.approval_actions where instance_id in (select id from public.workflow_instances where title like '%[Demo]');
  delete from public.workflow_instance_steps where instance_id in (select id from public.workflow_instances where title like '%[Demo]');
  delete from public.workflow_instances where title like '%[Demo]';
  delete from public.workflow_steps where workflow_id in (select id from public.workflows where name like '%[Demo]');
  delete from public.workflows where name like '%[Demo]';
end
$c$;
-- Removes demo/03_meetings_policies_risks_budgets.sql data. Append-only history guards are lifted for this transaction only.
do $c$
declare r record; ids uuid[];
begin
  for r in select tgrelid::regclass::text t from pg_trigger where tgname = 'zz_append_only' and tgrelid::regclass::text like '%mgmt_%' loop execute format('alter table %s disable trigger zz_append_only', r.t); end loop;
  ids := array(select id from public.mgmt_meetings where title like '%[Demo]') || array(select id from public.mgmt_policies where title like '%[Demo]') || array(select id from public.mgmt_policy_versions where policy_id in (select id from public.mgmt_policies where title like '%[Demo]'))
    || array(select id from public.mgmt_risks where title like '%[Demo]') || array(select id from public.mgmt_budgets where notes like '%[Demo]') || array(select id from public.mgmt_issues where title like '%[Demo]') || array(select id from public.mgmt_decisions where text like '%[Demo]');
  delete from public.mgmt_approval_events where entity_id = any (ids);
  delete from public.mgmt_budget_lines where budget_id in (select id from public.mgmt_budgets where notes like '%[Demo]');
  delete from public.mgmt_budgets where notes like '%[Demo]';
  delete from public.mgmt_budget_categories where name like '%[Demo]' and parent_id is not null;
  delete from public.mgmt_budget_categories where name like '%[Demo]';
  delete from public.mgmt_budget_cycles cy where not exists (select 1 from public.mgmt_budgets b where b.cycle_id = cy.id) and cy.opens_on = make_date(cy.financial_year, 2, 1) and not exists (select 1 from public.mgmt_budget_lines);
  delete from public.mgmt_issue_updates where issue_id in (select id from public.mgmt_issues where title like '%[Demo]');
  delete from public.mgmt_issues where title like '%[Demo]';
  delete from public.mgmt_risk_mitigations where risk_id in (select id from public.mgmt_risks where title like '%[Demo]');
  delete from public.mgmt_risk_updates where risk_id in (select id from public.mgmt_risks where title like '%[Demo]');
  delete from public.mgmt_risks where title like '%[Demo]';
  delete from public.mgmt_policy_acknowledgements where version_id in (select id from public.mgmt_policy_versions where policy_id in (select id from public.mgmt_policies where title like '%[Demo]'));
  delete from public.mgmt_policy_versions where policy_id in (select id from public.mgmt_policies where title like '%[Demo]');
  delete from public.mgmt_policies where title like '%[Demo]';
  delete from public.mgmt_decision_actions where decision_id in (select id from public.mgmt_decisions where text like '%[Demo]');
  delete from public.mgmt_decisions where text like '%[Demo]';
  delete from public.mgmt_meeting_attendees where meeting_id in (select id from public.mgmt_meetings where title like '%[Demo]');
  delete from public.mgmt_agenda_items where title like '%[Demo]' and parent_id is not null;
  delete from public.mgmt_agenda_items where meeting_id in (select id from public.mgmt_meetings where title like '%[Demo]');
  delete from public.mgmt_meetings where title like '%[Demo]';
  delete from public.mgmt_responsibilities where title like '%[Demo]';
  delete from public.mgmt_department_profiles where purpose like '%[Demo]';
  for r in select tgrelid::regclass::text t from pg_trigger where tgname = 'zz_append_only' and tgrelid::regclass::text like '%mgmt_%' loop execute format('alter table %s enable trigger zz_append_only', r.t); end loop;
end
$c$;
-- Removes demo/02_strategy_goals_performance.sql data.
do $c$
declare sp uuid[] := array(select id from public.mgmt_strategic_plans where title like '%[Demo]'); rv uuid[] := array(select id from public.mgmt_perf_reviews where summary like '%[Demo]%'); vv uuid[] := array(select id from public.mgmt_vision_versions where vision like '%[Demo]%'); g uuid[] := array(select id from public.mgmt_goals where title like '%[Demo]' and title not like 'Grow domestic%');
begin
  delete from public.mgmt_perf_reviews where summary like '%[Demo]%';
  alter table public.mgmt_perf_readings disable trigger zz_append_only;
  delete from public.mgmt_perf_readings where indicator_id in (select id from public.mgmt_perf_indicators where name like '%[Demo]');
  alter table public.mgmt_perf_readings enable trigger zz_append_only;
  delete from public.mgmt_perf_indicators where name like '%[Demo]';
  alter table public.mgmt_target_updates disable trigger zz_append_only;
  delete from public.mgmt_target_updates where target_id in (select id from public.mgmt_targets where goal_id = any (g));
  alter table public.mgmt_target_updates enable trigger zz_append_only;
  delete from public.mgmt_targets where goal_id = any (g);
  alter table public.mgmt_approval_events disable trigger zz_append_only;
  delete from public.mgmt_approval_events where entity_id = any (g) or entity_id = any (sp) or entity_id = any (vv) or entity_id = any (rv);
  alter table public.mgmt_approval_events enable trigger zz_append_only;
  delete from public.mgmt_goals where id = any (g);
  alter table public.mgmt_progress_notes disable trigger zz_append_only;
  delete from public.mgmt_progress_notes where note like '%[Demo]';
  alter table public.mgmt_progress_notes enable trigger zz_append_only;
  delete from public.mgmt_milestones where title like '%[Demo]';
  delete from public.mgmt_initiatives where title like '%[Demo]';
  delete from public.mgmt_annual_plans where plan_id = any (sp);
  delete from public.mgmt_plan_objectives where title like '%[Demo]' and parent_id is not null;
  delete from public.mgmt_plan_objectives where title like '%[Demo]';
  delete from public.mgmt_strategic_plans where id = any (sp);
  delete from public.mgmt_vision_values where title like '%[Demo]';
  delete from public.mgmt_vision_versions where vision like '%[Demo]%';
end
$c$;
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
