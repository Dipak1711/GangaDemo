-- Department D (p1_d_07_planning_reports.sql). Run once.
begin;
-- Department D (Person 1), D6, D16: purchase planning and reordering, requirements from production and sales orders, dashboard figures,
-- vendor performance and procurement reports, and feeding Department A's targets.
-- Reuses everything built in p1_d_01 to p1_d_06; adds no tables, only functions and three data-source rows.

-- ------------------------------------------------------------ planning: what to buy
-- One row per item that has a reorder setting, stock, an open order or a production demand. Runs with the caller's company access.
create function public.pur_planning(p_company uuid)
returns table (item_id uuid, available numeric, reserved numeric, on_order numeric, requisitioned numeric, production_need numeric, min_qty numeric, reorder_qty numeric,
  projected numeric, suggested numeric, reason text, preferred_vendor_id uuid, lead_time_days int)
language sql stable security definer set search_path = '' as $$
  with a as (select * from public.inv_item_availability(p_company)),
  req as (
    select rl.item_id, sum(greatest(rl.qty - coalesce(po.q, 0), 0)) q
    from public.purchase_requisition_lines rl join public.purchase_requisitions r on r.id = rl.requisition_id
    left join lateral (select sum(l.qty) q from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id where l.requisition_line_id = rl.id and o.status <> 'cancelled') po on true
    where r.company_id = p_company and r.status in ('approved', 'partially_ordered') and rl.item_id is not null group by rl.item_id),
  prod as (
    select c.item_id, sum(greatest(c.required_qty - coalesce(m.issued, 0) + coalesce(m.returned, 0), 0)) q
    from public.prod_order_components c join public.prod_orders o on o.id = c.order_id
    left join lateral (select sum(qty) filter (where kind = 'issue') issued, sum(qty) filter (where kind = 'return') returned from public.prod_material_movements where order_id = o.id and item_id = c.item_id) m on true
    where o.company_id = p_company and o.status in ('draft', 'released', 'in_progress') group by c.item_id),
  prodres as (select item_id, sum(qty - consumed_qty) q from public.stock_reservations where company_id = p_company and status = 'active' and purpose = 'production' group by item_id),
  base as (
    select i.id item_id, coalesce(a.available, 0) av, coalesce(a.reserved, 0) rs, coalesce(a.on_order, 0) oo, coalesce(req.q, 0) rq, greatest(coalesce(prod.q, 0) - coalesce(prodres.q, 0), 0) pn,
      coalesce(st.min_qty, 0) mn, coalesce(st.reorder_qty, 0) ro, st.preferred_vendor_id pv, st.lead_time_days lt
    from public.items i
    left join a on a.item_id = i.id left join req on req.item_id = i.id left join prod on prod.item_id = i.id left join prodres on prodres.item_id = i.id
    left join public.item_stock_settings st on st.company_id = p_company and st.item_id = i.id and st.warehouse_id is null
    where a.item_id is not null or req.item_id is not null or prod.item_id is not null or st.id is not null)
  select b.item_id, b.av, b.rs, b.oo, b.rq, b.pn, b.mn, b.ro,
    b.av - b.rs + b.oo + b.rq - b.pn,
    case when b.av - b.rs + b.oo + b.rq - b.pn < b.mn then greatest(b.mn - (b.av - b.rs + b.oo + b.rq - b.pn), b.ro) else 0 end,
    case when b.av - b.rs + b.oo + b.rq - b.pn >= b.mn then 'Covered' when b.pn > b.av - b.rs + b.oo + b.rq then 'Production shortage' else 'Below minimum' end,
    b.pv, b.lt
  from base b where private.authorize('inventory.read', p_company) or private.authorize('purchase.requisition.manage', p_company)
$$;

-- A requisition for chosen items at their suggested quantities (source: reorder).
create function public.pur_requisition_from_planning(p_company uuid, p_items uuid[], p_purpose text default 'Reorder from planning') returns uuid
language plpgsql security definer set search_path = '' as $$
declare nid uuid;
begin
  if not private.authorize('purchase.requisition.manage', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if p_items is null or cardinality(p_items) = 0 then raise exception 'Choose at least one item.'; end if;
  if not exists (select 1 from public.pur_planning(p_company) p where p.item_id = any (p_items) and p.suggested > 0) then raise exception 'None of the chosen items needs ordering.'; end if;
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, source, priority, requested_by, direct_purchase) values (p_company, 'Raw material', p_purpose, 'reorder', 'normal', auth.uid(), false) returning id into nid;
  insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, item_id, qty, unit_id, notes)
  select p_company, nid, row_number() over (order by p.item_id), p.item_id, p.suggested, (select unit_id from public.items where id = p.item_id), p.reason
  from public.pur_planning(p_company) p where p.item_id = any (p_items) and p.suggested > 0;
  perform private.pur_log(p_company, 'requisition', nid, 'Created from purchase planning');
  return nid;
end $$;

-- C (production): a requisition for the material a production order is short of (what it still needs, less stock that is free or already reserved for it).
create function public.pur_requisition_from_order(p_order uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; nid uuid; c record; need numeric; cover numeric; n int := 0;
begin
  select * into o from public.prod_orders where id = p_order;
  if o.id is null or not private.authorize('purchase.requisition.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('draft', 'released', 'in_progress') then raise exception 'This production order is finished.'; end if;
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, source, prod_order_id, branch_id, needed_by, requested_by, priority)
  values (o.company_id, 'Raw material', 'Material for production order ' || coalesce(o.code, ''), 'production', o.id, o.branch_id, o.planned_start, auth.uid(), case o.priority when 'urgent' then 'urgent' when 'high' then 'high' else 'normal' end) returning id into nid;
  for c in select * from public.prod_order_components where order_id = o.id loop
    need := c.required_qty - coalesce((select sum(qty) filter (where kind = 'issue') - coalesce(sum(qty) filter (where kind = 'return'), 0) from public.prod_material_movements where order_id = o.id and item_id = c.item_id), 0);
    select coalesce(sum(qty - consumed_qty) filter (where prod_order_id = o.id), 0) + greatest(coalesce((select sum(qty_delta) filter (where bucket = 'available') from public.stock_ledger where company_id = o.company_id and item_id = c.item_id), 0)
      - coalesce((select sum(qty - consumed_qty) from public.stock_reservations where company_id = o.company_id and item_id = c.item_id and status = 'active'), 0), 0) into cover
    from public.stock_reservations where company_id = o.company_id and item_id = c.item_id and status = 'active';
    if need - coalesce(cover, 0) > 0 then
      insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, item_id, qty, unit_id, required_by, notes) values (o.company_id, nid, n, c.item_id, need - coalesce(cover, 0), c.unit_id, o.planned_start, 'Shortage for ' || coalesce(o.code, ''));
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'Stock already covers this production order.'; end if;
  perform private.pur_log(o.company_id, 'requisition', nid, 'Created from production order ' || coalesce(o.code, ''));
  return nid;
end $$;

-- B (sales): a requisition for the products a sales order is short of.
create function public.pur_requisition_from_sales_order(p_order uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.sales_orders; nid uuid; n int;
begin
  select * into o from public.sales_orders where id = p_order;
  if o.id is null or not private.authorize('purchase.requisition.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  insert into public.purchase_requisitions (company_id, requirement_type, purpose, source, sales_order_id, needed_by, requested_by)
  values (o.company_id, 'Raw material', 'Stock for sales order ' || o.code, 'sales', o.id, o.delivery_date, auth.uid()) returning id into nid;
  insert into public.purchase_requisition_lines (company_id, requisition_id, sort_order, item_id, qty, unit_id, required_by, notes)
  select o.company_id, nid, row_number() over (), a.item_id, a.shortfall, (select unit_id from public.items where id = a.item_id), o.delivery_date, 'Short for ' || o.code
  from public.inv_order_availability(o.id) a where a.shortfall > 0;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Stock already covers this sales order.'; end if;
  perform private.pur_log(o.company_id, 'requisition', nid, 'Created from sales order ' || o.code);
  return nid;
end $$;

-- ------------------------------------------------------------ dashboard counts (each count follows the caller's own access)
create function public.pur_dashboard(p_company uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'requisitions_pending', (select count(*) from public.purchase_requisitions where company_id = p_company and status = 'pending_approval'),
    'requisitions_to_order', (select count(*) from public.purchase_requisitions where company_id = p_company and status in ('approved', 'partially_ordered')),
    'rfqs_open', (select count(*) from public.rfqs where company_id = p_company and status = 'sent'),
    'pos_pending', (select count(*) from public.purchase_orders where company_id = p_company and status = 'pending_approval'),
    'pos_open', (select count(*) from public.purchase_orders where company_id = p_company and status in ('approved', 'issued', 'partially_received')),
    'pos_overdue', (select count(*) from public.purchase_orders where company_id = p_company and status in ('issued', 'partially_received') and delivery_date < current_date),
    'shipments_in_transit', (select count(*) from public.inward_shipments where company_id = p_company and status = 'in_transit'),
    'shipments_late', (select count(*) from public.inward_shipments where company_id = p_company and status = 'in_transit' and eta < current_date),
    'grn_drafts', (select count(*) from public.grns where company_id = p_company and status = 'draft'),
    'inspections_pending', (select count(*) from public.grn_lines l join public.grns g on g.id = l.grn_id where g.company_id = p_company and g.status = 'posted' and l.qc_status = 'pending'),
    'invoices_to_match', (select count(*) from public.purchase_invoices where company_id = p_company and status = 'received'),
    'invoices_mismatch', (select count(*) from public.purchase_invoices where company_id = p_company and status = 'mismatch'),
    'returns_open', (select count(*) from public.supplier_returns where company_id = p_company and status in ('draft', 'sent')),
    'below_min', (select count(*) from public.inv_item_availability(p_company) a where a.min_qty > 0 and a.available - a.reserved < a.min_qty),
    'audits_pending', (select count(*) from public.stock_documents where company_id = p_company and status = 'pending_approval'),
    'negative_stock', (select count(*) from public.inv_reconcile(p_company) where problem = 'negative balance'))
$$;

-- ------------------------------------------------------------ vendor performance and spend (needs the report right; shows commercial totals)
create function public.pur_vendor_performance(p_company uuid, p_from date, p_to date)
returns table (vendor_id uuid, orders bigint, order_value numeric, lines_received bigint, on_time bigint, qty_received numeric, qty_accepted numeric, qty_rejected numeric, returns bigint, avg_lead_days numeric)
language sql stable security definer set search_path = '' as $$
  with o as (
    select po.vendor_id, count(*) n, coalesce(sum(t.total), 0) value from public.purchase_orders po
    left join lateral (select sum(l.qty * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)) * po.exchange_rate total from public.purchase_order_lines l where l.po_id = po.id) t on true
    where po.company_id = p_company and po.order_date between p_from and p_to and po.status not in ('draft', 'cancelled', 'pending_approval') group by po.vendor_id),
  g as (
    select gr.vendor_id, count(*) lines, count(*) filter (where gr.received_on <= coalesce(pl.delivery_date, po.delivery_date, gr.received_on)) ontime,
      sum(l.qty_received) got, sum(case l.qc_status when 'not_required' then l.qty_received when 'pending' then 0 else l.qty_accepted end) acc, sum(l.qty_rejected) rej,
      avg(gr.received_on - po.order_date) lead
    from public.grn_lines l join public.grns gr on gr.id = l.grn_id left join public.purchase_order_lines pl on pl.id = l.po_line_id left join public.purchase_orders po on po.id = gr.po_id
    where gr.company_id = p_company and gr.status = 'posted' and gr.received_on between p_from and p_to group by gr.vendor_id),
  r as (select vendor_id, count(*) n from public.supplier_returns where company_id = p_company and status <> 'cancelled' and created_at::date between p_from and p_to group by vendor_id)
  select v.id, coalesce(o.n, 0), round(coalesce(o.value, 0), 2), coalesce(g.lines, 0), coalesce(g.ontime, 0), coalesce(g.got, 0), coalesce(g.acc, 0), coalesce(g.rej, 0), coalesce(r.n, 0), round(g.lead, 1)
  from public.vendors v left join o on o.vendor_id = v.id left join g on g.vendor_id = v.id left join r on r.vendor_id = v.id
  where private.authorize('purchase.report.read', p_company) and (o.vendor_id is not null or g.vendor_id is not null or r.vendor_id is not null)
$$;

-- Spend by month and vendor (orders that were approved or later).
create function public.pur_spend(p_company uuid, p_from date, p_to date) returns table (month date, vendor_id uuid, requirement_type text, value numeric)
language sql stable security definer set search_path = '' as $$
  select date_trunc('month', po.order_date)::date, po.vendor_id, coalesce(nullif(pr.requirement_type, ''), 'Not stated'),
    round(sum(l.qty * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)) * po.exchange_rate, 2)
  from public.purchase_orders po join public.purchase_order_lines l on l.po_id = po.id left join public.purchase_requisitions pr on pr.id = po.requisition_id
  where po.company_id = p_company and po.order_date between p_from and p_to and po.status not in ('draft', 'cancelled', 'pending_approval') and private.authorize('purchase.report.read', p_company)
  group by 1, 2, 3, po.exchange_rate
$$;

-- Stock movement summary per item for a period, by kind of movement.
create function public.inv_movement_summary(p_company uuid, p_from date, p_to date)
returns table (item_id uuid, receipts numeric, issues numeric, returns numeric, transfers_net numeric, adjustments numeric, other numeric)
language sql stable set search_path = '' as $$
  select item_id,
    coalesce(sum(qty_delta) filter (where kind in ('grn_receipt', 'production_receipt', 'opening')), 0),
    coalesce(sum(qty_delta) filter (where kind in ('issue_production', 'issue_other')), 0),
    coalesce(sum(qty_delta) filter (where kind in ('return_production', 'return_other', 'supplier_return')), 0),
    coalesce(sum(qty_delta) filter (where kind in ('transfer_in', 'transfer_out')), 0),
    coalesce(sum(qty_delta) filter (where kind in ('adjustment', 'audit_adjustment', 'rejected_disposal')), 0),
    coalesce(sum(qty_delta) filter (where kind in ('qc_release', 'qc_reject')), 0)
  from public.stock_ledger where company_id = p_company and doc_date between p_from and p_to group by item_id
$$;

-- ------------------------------------------------------------ feeding Department A's targets
insert into public.mgmt_data_sources (key, module, label, unit) values
  ('purchase.po_value', 'Purchase and Stores', 'Purchase order value', 'INR'),
  ('purchase.on_time_delivery', 'Purchase and Stores', 'Supplier deliveries on time', '%'),
  ('inventory.below_min_items', 'Purchase and Stores', 'Items below their minimum stock', 'count')
on conflict do nothing;

create function public.purchase_sync_targets(p_company uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare t record; a date; b date; val numeric; last_val numeric; added int := 0; ids uuid[];
begin
  if not private.authorize('goals.update', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  for t in
    select tg.id, tg.company_id, tg.source_key, tg.period_start, tg.period_end, g.department_id
    from public.mgmt_targets tg join public.mgmt_goals g on g.id = tg.goal_id
    where tg.company_id = p_company and g.status = 'approved' and tg.source_key in ('stores.stock_value', 'purchase.po_value', 'purchase.on_time_delivery', 'inventory.below_min_items') and tg.period_start <= current_date
  loop
    if t.department_id is not null then
      with recursive tree as (select id from public.departments where id = t.department_id union all select d.id from public.departments d join tree on d.parent_id = tree.id)
      select array_agg(id) into ids from tree;
      if not exists (select 1 from public.departments x where x.id = any (ids) and x.code ~ '^D') then continue; end if;
    end if;
    a := t.period_start; b := least(t.period_end, current_date);
    if t.source_key = 'stores.stock_value' then
      select coalesce(sum(round(q.qty * c.avg_cost, 2)), 0) into val from (
        select item_id, sum(qty_delta) qty from public.stock_ledger where company_id = t.company_id and bucket in ('available', 'quarantine') and doc_date <= b group by item_id) q
        left join (select l.item_id, sum(l.qty_delta * v.unit_cost) / nullif(sum(l.qty_delta), 0) avg_cost from public.stock_ledger l join public.stock_ledger_values v on v.ledger_id = l.id where l.company_id = t.company_id and l.qty_delta > 0 and l.doc_date <= b group by l.item_id) c on c.item_id = q.item_id;
    elsif t.source_key = 'purchase.po_value' then
      select coalesce(sum(l.qty * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100) * po.exchange_rate), 0) into val
      from public.purchase_order_lines l join public.purchase_orders po on po.id = l.po_id where po.company_id = t.company_id and po.order_date between a and b and po.status not in ('draft', 'cancelled', 'pending_approval');
    elsif t.source_key = 'purchase.on_time_delivery' then
      select case when count(*) = 0 then null else round(100.0 * count(*) filter (where gr.received_on <= coalesce(pl.delivery_date, po.delivery_date, gr.received_on)) / count(*), 1) end into val
      from public.grn_lines l join public.grns gr on gr.id = l.grn_id left join public.purchase_order_lines pl on pl.id = l.po_line_id left join public.purchase_orders po on po.id = gr.po_id
      where gr.company_id = t.company_id and gr.status = 'posted' and gr.received_on between a and b;
      if val is null then continue; end if;
    else
      select count(*) into val from public.inv_item_availability(t.company_id) x where x.min_qty > 0 and x.available - x.reserved < x.min_qty;
    end if;
    select u.actual into last_val from public.mgmt_target_updates u where u.target_id = t.id order by u.as_of desc, u.created_at desc limit 1;
    if last_val is distinct from round(val, 2) then
      insert into public.mgmt_target_updates (company_id, target_id, as_of, actual, origin, note) values (t.company_id, t.id, b, round(val, 2), 'connected', 'Calculated from purchase and stock records');
      added := added + 1;
    end if;
  end loop;
  return added;
end $$;
update public.mgmt_data_sources set connected = true where key in ('stores.stock_value', 'purchase.po_value', 'purchase.on_time_delivery', 'inventory.below_min_items');

revoke execute on function public.pur_planning(uuid), public.pur_requisition_from_planning(uuid, uuid[], text), public.pur_requisition_from_order(uuid), public.pur_requisition_from_sales_order(uuid),
  public.pur_dashboard(uuid), public.pur_vendor_performance(uuid, date, date), public.pur_spend(uuid, date, date), public.inv_movement_summary(uuid, date, date), public.purchase_sync_targets(uuid) from public, anon;
grant execute on function public.pur_planning(uuid), public.pur_requisition_from_planning(uuid, uuid[], text), public.pur_requisition_from_order(uuid), public.pur_requisition_from_sales_order(uuid),
  public.pur_dashboard(uuid), public.pur_vendor_performance(uuid, date, date), public.pur_spend(uuid, date, date), public.inv_movement_summary(uuid, date, date), public.purchase_sync_targets(uuid) to authenticated;
commit;
