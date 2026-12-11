-- Demo data, module 5: Purchase, Supply Chain and Warehouse (Department D). Tagged "[Demo]"; clear with demo/05_clear.sql.
-- Run after demo/01_organisation_master.sql (it uses the demo vendors, warehouses and bins). Stock is posted through the real ledger function.
do $d$
declare
  c uuid := (select id from public.companies order by created_at limit 1);
  u uuid[] := array(select distinct a.user_id from public.user_role_assignments a join public.user_profiles p on p.id = a.user_id where a.company_id = (select id from public.companies order by created_at limit 1) and a.revoked_at is null and p.status = 'active' limit 3);
  v uuid[]; w uuid[]; b uuid[]; it uuid[] := '{}'; names text[]; inr uuid; unit uuid; x uuid; i int;
  pr1 uuid; pr2 uuid; pr3 uuid; pr4 uuid; rf uuid; q1 uuid; q2 uuid; q3 uuid; rl uuid[]; po1 uuid; po2 uuid; po3 uuid; po4 uuid; pl1 uuid; pl2 uuid; pl3 uuid; pl4 uuid;
  g1 uuid; g2 uuid; g3 uuid; gl1 uuid; gl2 uuid; gl3 uuid; sh uuid; inv1 uuid; inv2 uuid; inv3 uuid; d1 uuid; d2 uuid; d3 uuid;
begin
  if c is null or cardinality(u) = 0 then raise exception 'There is no company or user yet.'; end if;
  if exists (select 1 from public.items where name like '%[Demo] (D)') then raise exception 'Demo data is already there. Run demo/05_clear.sql first.'; end if;
  v := array(select id from public.vendors where name like '%[Demo]' order by name);
  w := array(select id from public.warehouses where company_id = c and name like '%[Demo]' order by code);
  b := array(select id from public.storage_locations where company_id = c and warehouse_id = w[1] order by code);
  if cardinality(v) < 3 or cardinality(w) < 2 then raise exception 'Run demo/01_organisation_master.sql first.'; end if;
  select id into inr from public.currencies where code = 'INR' limit 1; if inr is null then select id into inr from public.currencies limit 1; end if;
  select id into unit from public.units order by code limit 1;
  update public.vendors set qualification = 'approved' where id = any (v) and qualification <> 'rejected';

  names := array['Steel plate 6mm', 'Ball bearing 6205', 'Industrial paint 20L', 'Packing carton large', 'Welding rod 3.15mm', 'Safety gloves', 'Laser printer toner'];
  for i in 1..7 loop
    insert into public.items (name, unit_id, item_type) values (names[i] || ' [Demo] (D)', unit, case when i in (1, 2, 5) then 'raw_material' when i = 4 then 'packing_material' else 'consumable' end) returning id into x; it := it || x;
  end loop;
  insert into public.vendor_items (vendor_id, item_id, vendor_item_code, lead_time_days, min_order_qty, is_preferred) values
    (v[3], it[1], 'SP-6', 7, 100, true), (v[3], it[5], 'WR-315', 5, 50, true), (v[1], it[2], 'BB-6205', 10, 100, true), (v[2], it[4], 'PC-L', 4, 200, true), (v[4], it[3], 'IP-20', 8, 10, false);
  insert into public.vendor_bank_accounts (vendor_id, account_name, bank_name, account_no, ifsc, branch, is_primary) values
    (v[3], 'Shakti Steel Works', 'State Bank of India', '30011223344', 'SBIN0000123', 'Rajkot', true), (v[1], 'Bharat Bearings', 'HDFC Bank', '50200099887766', 'HDFC0000456', 'Pune', true);
  insert into public.item_stock_settings (company_id, item_id, min_qty, reorder_qty, max_qty, lead_time_days, preferred_vendor_id) values
    (c, it[1], 200, 500, 1000, 7, v[3]), (c, it[2], 150, 300, 800, 10, v[1]), (c, it[3], 20, 40, 100, 8, v[4]), (c, it[4], 300, 600, 1500, 4, v[2]), (c, it[5], 100, 200, 500, 5, v[3]), (c, it[6], 40, 100, 300, 3, null);

  -- opening stock (the real ledger function, with a cost)
  perform private.inv_post(c, it[1], w[1], b[1], 'available', 420, '', 'opening', 'opening', gen_random_uuid(), current_date - 120, 'Opening stock [Demo]', 62);
  perform private.inv_post(c, it[2], w[1], b[1], 'available', 90, '', 'opening', 'opening', gen_random_uuid(), current_date - 120, 'Opening stock [Demo]', 118);
  perform private.inv_post(c, it[3], w[1], null, 'available', 35, '', 'opening', 'opening', gen_random_uuid(), current_date - 120, 'Opening stock [Demo]', 2150);
  perform private.inv_post(c, it[4], w[2], null, 'available', 260, '', 'opening', 'opening', gen_random_uuid(), current_date - 120, 'Opening stock [Demo]', 48);
  perform private.inv_post(c, it[5], w[1], null, 'available', 60, '', 'opening', 'opening', gen_random_uuid(), current_date - 120, 'Opening stock [Demo]', 9.5);
  perform private.inv_post(c, it[6], w[2], null, 'available', 150, '', 'opening', 'opening', gen_random_uuid(), current_date - 120, 'Opening stock [Demo]', 35);

  -- requisitions
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, needed_by, priority, requested_by, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment, source)
  values (c, 'Raw material', 'Steel and bearings for the thresher line [Demo]', current_date + 12, 'high', u[1], 'ordered', now() - interval '40 days', u[1], now() - interval '39 days', coalesce(u[2], u[1]), 'Approved', 'manual') returning id into pr1;
  insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, item_id, qty, unit_id, required_by) values (c, pr1, 1, it[1], 600, unit, current_date + 12), (c, pr1, 2, it[2], 400, unit, current_date + 12);
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, needed_by, priority, requested_by, status, submitted_at, submitted_by, direct_purchase, decided_at, decided_by, decision_comment)
  values (c, 'Stationery', 'Office toner and gloves [Demo]', current_date + 5, 'normal', u[1], 'approved', now() - interval '6 days', u[1], true, now() - interval '5 days', coalesce(u[2], u[1]), 'Approved') returning id into pr2;
  insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, item_id, qty, unit_id) values (c, pr2, 1, it[7], 6, unit), (c, pr2, 2, it[6], 100, unit);
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, needed_by, priority, requested_by, status, submitted_at, submitted_by)
  values (c, 'Packing material', 'Cartons for the export order [Demo]', current_date + 20, 'normal', u[1], 'pending_approval', now() - interval '1 day', u[1]) returning id into pr3;
  insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, item_id, qty, unit_id) values (c, pr3, 1, it[4], 500, unit);
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, needed_by, priority, requested_by, status)
  values (c, 'Machinery', 'Second welding set [Demo]', current_date + 45, 'low', u[1], 'draft') returning id into pr4;
  insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, description, qty) values (c, pr4, 1, 'Inverter welding machine 400A', 1);

  -- an RFQ with three quotations, awarded, and the order from it
  insert into public.rfqs (company_id, requisition_id, title, due_date, status) values (c, pr1, 'RFQ steel and bearings [Demo]', current_date - 30, 'awarded') returning id into rf;
  insert into public.rfq_lines (company_id, rfq_id, requisition_line_id, sort_order, item_id, qty, unit_id) select c, rf, l.id, l.sort_order, l.item_id, l.qty, l.unit_id from public.purchase_requisition_lines l where l.requisition_id = pr1;
  rl := array(select id from public.rfq_lines where rfq_id = rf order by sort_order);
  insert into public.vendor_quotations (company_id, rfq_id, vendor_id, status, quote_no, quote_date, currency_id, delivery_days, payment_terms, received_at) values (c, rf, v[3], 'selected', 'SSW/221', current_date - 33, inr, 8, '30 days', now() - interval '33 days') returning id into q1;
  insert into public.vendor_quotations (company_id, rfq_id, vendor_id, status, quote_no, quote_date, currency_id, delivery_days, payment_terms, received_at) values (c, rf, v[1], 'rejected', 'BB/907', current_date - 32, inr, 12, '45 days', now() - interval '32 days') returning id into q2;
  insert into public.vendor_quotations (company_id, rfq_id, vendor_id, status, quote_no, quote_date, currency_id, delivery_days, payment_terms, received_at) values (c, rf, v[2], 'rejected', 'OM/55', current_date - 31, inr, 15, '15 days', now() - interval '31 days') returning id into q3;
  insert into public.vendor_quotation_lines (company_id, quotation_id, rfq_line_id, unit_price, tax_percent, lead_time_days) values
    (c, q1, rl[1], 60, 18, 7), (c, q1, rl[2], 115, 18, 10), (c, q2, rl[1], 64, 18, 10), (c, q2, rl[2], 112, 18, 12), (c, q3, rl[1], 66, 18, 14), (c, q3, rl[2], 120, 18, 15);
  update public.rfqs set selected_quotation_id = q1, award_reason = 'Lowest total and shortest delivery', awarded_at = now() - interval '29 days' where id = rf;

  insert into public.purchase_orders (company_id, vendor_id, requisition_id, rfq_id, quotation_id, warehouse_id, currency_id, order_date, delivery_date, payment_terms, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment, issued_at)
  values (c, v[3], pr1, rf, q1, w[1], inr, current_date - 28, current_date - 14, '30 days', 'partially_received', now() - interval '28 days', u[1], now() - interval '27 days', coalesce(u[2], u[1]), 'Approved', now() - interval '27 days') returning id into po1;
  insert into public.purchase_order_lines (company_id, po_id, sort_order, item_id, qty, unit_id, unit_price, tax_percent, requisition_line_id, delivery_date)
  select c, po1, l.sort_order, l.item_id, l.qty, l.unit_id, case l.sort_order when 1 then 60 else 115 end, 18, l.id, current_date - 14 from public.purchase_requisition_lines l where l.requisition_id = pr1;
  select id into pl1 from public.purchase_order_lines where po_id = po1 and sort_order = 1; select id into pl2 from public.purchase_order_lines where po_id = po1 and sort_order = 2;
  -- a second order, fully received and invoiced
  insert into public.purchase_orders (company_id, vendor_id, warehouse_id, currency_id, order_date, delivery_date, payment_terms, status, submitted_at, submitted_by, decided_at, decided_by, decision_comment, issued_at)
  values (c, v[2], w[2], inr, current_date - 50, current_date - 40, '15 days', 'received', now() - interval '50 days', u[1], now() - interval '50 days', u[1], 'Within the approval limit', now() - interval '50 days') returning id into po2;
  insert into public.purchase_order_lines (company_id, po_id, sort_order, item_id, qty, unit_id, unit_price, tax_percent) values (c, po2, 1, it[4], 300, unit, 46, 12) returning id into pl3;
  -- a large one waiting for approval, and a draft
  insert into public.purchase_orders (company_id, vendor_id, warehouse_id, currency_id, order_date, delivery_date, status, submitted_at, submitted_by)
  values (c, v[3], w[1], inr, current_date - 1, current_date + 14, 'pending_approval', now() - interval '1 day', u[1]) returning id into po3;
  insert into public.purchase_order_lines (company_id, po_id, sort_order, item_id, qty, unit_id, unit_price, tax_percent) values (c, po3, 1, it[1], 2500, unit, 61, 18), (c, po3, 2, it[5], 600, unit, 9.4, 18);
  insert into public.purchase_orders (company_id, vendor_id, warehouse_id, currency_id, order_date, status) values (c, v[1], w[1], inr, current_date, 'draft') returning id into po4;
  insert into public.purchase_order_lines (company_id, po_id, sort_order, item_id, qty, unit_id, unit_price, tax_percent) values (c, po4, 1, it[2], 200, unit, 116, 18);

  -- shipments and receipts
  insert into public.inward_shipments (company_id, vendor_id, po_id, lr_no, vehicle_no, dispatch_date, eta, arrived_on, status) values (c, v[3], po1, 'LR-88121', 'GJ03AB4411', current_date - 20, current_date - 15, current_date - 14, 'received') returning id into sh;
  insert into public.inward_shipments (company_id, vendor_id, po_id, lr_no, vehicle_no, dispatch_date, eta, status) values (c, v[3], po1, 'LR-88500', 'GJ03CD9090', current_date - 6, current_date - 2, 'in_transit');
  insert into public.inward_shipments (company_id, vendor_id, lr_no, vehicle_no, dispatch_date, eta, status) values (c, v[1], 'LR-90012', 'MH12XY7788', current_date - 1, current_date + 3, 'in_transit');
  insert into public.grns (company_id, vendor_id, po_id, shipment_id, warehouse_id, received_on, challan_no, status, posted_at, posted_by) values (c, v[3], po1, sh, w[1], current_date - 14, 'CH-7781', 'posted', now() - interval '14 days', u[1]) returning id into g1;
  insert into public.grn_lines (company_id, grn_id, po_line_id, sort_order, item_id, qty_received, unit_id, qc_required, qc_status, qty_accepted, qty_rejected) values
    (c, g1, pl1, 1, it[1], 400, unit, true, 'partial', 380, 20) returning id into gl1;
  insert into public.grn_lines (company_id, grn_id, po_line_id, sort_order, item_id, qty_received, unit_id, qc_required, qc_status, qty_accepted, qty_rejected) values
    (c, g1, pl2, 2, it[2], 250, unit, true, 'accepted', 250, 0) returning id into gl2;
  insert into public.grn_inspections (company_id, grn_line_id, qty_accepted, qty_rejected, result, checks, rejection_reason, disposition) values
    (c, gl1, 380, 20, 'partial', 'Thickness and surface checked', 'Rust spots on 20 plates', 'return_to_vendor'), (c, gl2, 250, 0, 'accepted', 'Bore and play checked', '', null);
  perform private.inv_post(c, it[1], w[1], null, 'available', 380, '', 'qc_release', 'grn', g1, current_date - 13, 'Inspection passed', 60);
  perform private.inv_post(c, it[1], w[1], null, 'rejected', 20, '', 'qc_reject', 'grn', g1, current_date - 13, 'Rust spots', 60);
  perform private.inv_post(c, it[2], w[1], null, 'available', 250, '', 'qc_release', 'grn', g1, current_date - 13, 'Inspection passed', 115);
  insert into public.grns (company_id, vendor_id, po_id, warehouse_id, received_on, challan_no, status, posted_at, posted_by) values (c, v[2], po2, w[2], current_date - 42, 'PC-1201', 'posted', now() - interval '42 days', u[1]) returning id into g2;
  insert into public.grn_lines (company_id, grn_id, po_line_id, sort_order, item_id, qty_received, unit_id, qc_required, qc_status, qty_accepted) values (c, g2, pl3, 1, it[4], 300, unit, false, 'not_required', 0);
  perform private.inv_post(c, it[4], w[2], null, 'available', 300, '', 'grn_receipt', 'grn', g2, current_date - 42, 'Received', 46);
  insert into public.grns (company_id, vendor_id, warehouse_id, received_on, challan_no, status, notes) values (c, v[1], w[1], current_date, 'BB-DC-31', 'draft', 'Direct receipt, waiting for the order [Demo]') returning id into g3;
  insert into public.grn_lines (company_id, grn_id, sort_order, item_id, qty_received, unit_id, qc_required, qc_status) values (c, g3, 1, it[2], 100, unit, true, 'pending');
  insert into public.grns (company_id, vendor_id, po_id, warehouse_id, received_on, challan_no, status, posted_at, posted_by) values (c, v[3], po1, w[1], current_date - 3, 'CH-7902', 'posted', now() - interval '3 days', u[1]) returning id into x;
  insert into public.grn_lines (company_id, grn_id, po_line_id, sort_order, item_id, qty_received, unit_id, qc_required, qc_status) values (c, x, pl1, 1, it[1], 100, unit, true, 'pending') returning id into gl3;
  perform private.inv_post(c, it[1], w[1], null, 'quarantine', 100, '', 'grn_receipt', 'grn', x, current_date - 3, 'Received, waiting for inspection', 60);

  -- invoices: one matched and released, one with a price difference, one just received
  insert into public.purchase_invoices (company_id, vendor_id, po_id, invoice_no, invoice_date, due_date, currency_id, subtotal, tax_amount, total_amount, status, released_at, released_by)
  values (c, v[2], po2, 'PC/2026/412 [Demo]', current_date - 38, current_date - 23, inr, 13800, 1656, 15456, 'approved', now() - interval '36 days', u[1]) returning id into inv1;
  insert into public.purchase_invoice_lines (company_id, invoice_id, po_line_id, description, qty, unit_price, tax_percent, match_result) values (c, inv1, pl3, 'Packing carton large', 300, 46, 12, 'ok');
  insert into public.purchase_invoices (company_id, vendor_id, po_id, invoice_no, invoice_date, due_date, currency_id, subtotal, tax_amount, total_amount, status)
  values (c, v[3], po1, 'SSW/INV/1840 [Demo]', current_date - 10, current_date + 20, inr, 23850, 4293, 28143, 'mismatch') returning id into inv2;
  insert into public.purchase_invoice_lines (company_id, invoice_id, po_line_id, description, qty, unit_price, tax_percent, match_result) values (c, inv2, pl1, 'Steel plate 6mm', 380, 62.5, 18, 'price_variance');
  insert into public.purchase_invoices (company_id, vendor_id, po_id, invoice_no, invoice_date, due_date, currency_id, subtotal, tax_amount, total_amount, status)
  values (c, v[3], po1, 'SSW/INV/1902 [Demo]', current_date - 1, current_date + 29, inr, 28750, 5175, 33925, 'received') returning id into inv3;
  insert into public.purchase_invoice_lines (company_id, invoice_id, po_line_id, description, qty, unit_price, tax_percent) values (c, inv3, pl2, 'Ball bearing 6205', 250, 115, 18);

  -- a supplier return for the rejected plates
  insert into public.supplier_returns (company_id, vendor_id, po_id, grn_id, warehouse_id, kind, reason, expected_resolution, expected_replacement_date, lr_no, status, sent_at)
  values (c, v[3], po1, g1, w[1], 'return', 'Quality below specification [Demo]', 'replacement', current_date + 6, 'GP-441', 'sent', now() - interval '9 days') returning id into x;
  insert into public.supplier_return_lines (company_id, return_id, grn_line_id, item_id, qty, from_bucket) values (c, x, gl1, it[1], 12, 'rejected');
  perform private.inv_post(c, it[1], w[1], null, 'rejected', -12, '', 'supplier_return', 'supplier_return', x, current_date - 9, 'Quality below specification');

  -- stock operations: an issue to the workshop, a transfer, a pending adjustment and an audit being counted
  insert into public.stock_documents (company_id, doc_type, warehouse_id, doc_date, reason, status, posted_at) values (c, 'issue', w[1], current_date - 8, 'Frame welding, bay 2 [Demo]', 'posted', now() - interval '8 days') returning id into d1;
  insert into public.stock_document_lines (company_id, document_id, item_id, qty, location_id) values (c, d1, it[1], 150, b[1]), (c, d1, it[5], 25, null);
  perform private.inv_post(c, it[1], w[1], b[1], 'available', -150, '', 'issue_other', 'stock_document', d1, current_date - 8, 'Frame welding');
  perform private.inv_post(c, it[5], w[1], null, 'available', -25, '', 'issue_other', 'stock_document', d1, current_date - 8, 'Frame welding');
  insert into public.stock_documents (company_id, doc_type, warehouse_id, to_warehouse_id, doc_date, reason, status, posted_at) values (c, 'transfer', w[1], w[2], current_date - 5, 'Move paint to the second store [Demo]', 'posted', now() - interval '5 days') returning id into d2;
  insert into public.stock_document_lines (company_id, document_id, item_id, qty) values (c, d2, it[3], 10);
  perform private.inv_post(c, it[3], w[1], null, 'available', -10, '', 'transfer_out', 'stock_document', d2, current_date - 5, 'Move paint');
  perform private.inv_post(c, it[3], w[2], null, 'available', 10, '', 'transfer_in', 'stock_document', d2, current_date - 5, 'Move paint');
  insert into public.stock_documents (company_id, doc_type, warehouse_id, doc_date, reason, status, submitted_at, submitted_by) values (c, 'adjustment', w[1], current_date - 1, 'Bearings damaged in storage [Demo]', 'pending_approval', now() - interval '1 day', u[1]) returning id into d3;
  insert into public.stock_document_lines (company_id, document_id, item_id, qty, note) values (c, d3, it[2], -6, 'Damaged by water');
  insert into public.stock_documents (company_id, doc_type, warehouse_id, doc_date, reason, status) values (c, 'audit', w[1], current_date, 'Monthly count [Demo]', 'draft') returning id into x;
  insert into public.stock_document_lines (company_id, document_id, item_id, qty, system_qty, counted_qty) select c, x, item_id, 0, sum(qty_delta), null from public.stock_ledger where company_id = c and warehouse_id = w[1] and bucket = 'available' and item_id = any (it) group by item_id having sum(qty_delta) <> 0;
  insert into public.stock_reservations (company_id, item_id, warehouse_id, qty, purpose, note) values (c, it[1], w[1], 120, 'other', 'Held for the export order [Demo]');

  insert into public.purchase_events (company_id, entity_type, entity_id, subject, notes) values
    (c, 'requisition', pr1, 'Submitted for approval', ''), (c, 'requisition', pr1, 'Approved', 'Approved'), (c, 'rfq', rf, 'Awarded to Shakti Steel Works [Demo]', 'Lowest total and shortest delivery'),
    (c, 'purchase_order', po1, 'Order issued', ''), (c, 'grn', g1, 'Receipt posted', ''), (c, 'grn', g1, 'Inspection: partial (380 accepted, 20 rejected)', 'Rust spots on 20 plates'),
    (c, 'invoice', inv2, 'Three-way match found 1 difference(s)', ''), (c, 'supplier_return', x, 'Goods sent back to the supplier', ''), (c, 'stock_document', d1, 'Posted to the stock ledger', '');
end
$d$;
