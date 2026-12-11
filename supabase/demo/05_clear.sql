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
