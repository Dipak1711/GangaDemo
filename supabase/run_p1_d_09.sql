-- Department D (p1_d_09_unit_conversion.sql). Run once.
begin;
-- Department D (Person 1): purchase units and stock units are converted with the shared unit_conversions master (one unit = factor of the other).
-- Stock is always held in the item's own unit; orders, receipts, requisitions and quotations may use another unit that has a conversion.
-- Reuses: unit_conversions, items.unit_id. Adds two helper functions and replaces (create or replace, same signatures) the functions that compare or post quantities.

-- How many of p_to make one p_from. No unit, or the same unit, is 1. A conversion saved the other way round is inverted.
create function private.unit_factor(p_from uuid, p_to uuid) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare f numeric;
begin
  if p_from is null or p_to is null or p_from = p_to then return 1; end if;
  select factor into f from public.unit_conversions where from_unit_id = p_from and to_unit_id = p_to;
  if f is not null then return f; end if;
  select 1 / factor into f from public.unit_conversions where from_unit_id = p_to and to_unit_id = p_from;
  if f is not null then return f; end if;
  raise exception 'There is no conversion from % to %. Add it under Master data, Unit conversions.', (select code from public.units where id = p_from), (select code from public.units where id = p_to);
end $$;
revoke execute on function private.unit_factor(uuid, uuid) from public, anon;
grant execute on function private.unit_factor(uuid, uuid) to authenticated;

-- A quantity of an item in the unit given, expressed in the item's own unit.
create function private.to_base(p_item uuid, p_unit uuid, p_qty numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select p_qty * private.unit_factor(p_unit, (select unit_id from public.items where id = p_item))
$$;
revoke execute on function private.to_base(uuid, uuid, numeric) from public, anon;
grant execute on function private.to_base(uuid, uuid, numeric) to authenticated;

-- ------------------------------------------------------------ lines must use a unit that converts to the item's own unit
create or replace function private.po_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare pid uuid := case when tg_op = 'DELETE' then old.po_id else new.po_id end;
begin
  if current_user = 'authenticated' and private.po_status(pid) not in ('draft', 'amending') then
    raise exception 'A purchase order that has been submitted cannot be edited. Start an amendment first.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.item_id is not null and new.unit_id is not null then perform private.to_base(new.item_id, new.unit_id, 1); end if;
  return new;
end $$;

create or replace function private.grn_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare gid uuid := case when tg_op = 'DELETE' then old.grn_id else new.grn_id end;
begin
  if current_user = 'authenticated' and private.grn_status(gid) <> 'draft' then raise exception 'A posted goods receipt cannot be changed.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.item_id is null then new.qc_required := false; new.qc_status := 'not_required'; end if;
  if tg_op = 'INSERT' and current_user = 'authenticated' then new.qc_status := case when new.qc_required then 'pending' else 'not_required' end; end if;
  if new.item_id is not null then
    if new.unit_id is null then new.unit_id := (select unit_id from public.items where id = new.item_id); end if;
    perform private.to_base(new.item_id, new.unit_id, 1);
  end if;
  return new;
end $$;

-- ------------------------------------------------------------ quantities measured against an order line are in the order line's unit
create or replace function private.po_line_received(p_line uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.qty_received * private.unit_factor(l.unit_id, pl.unit_id)), 0)
  from public.grn_lines l join public.grns g on g.id = l.grn_id join public.purchase_order_lines pl on pl.id = l.po_line_id
  where l.po_line_id = p_line and g.status = 'posted'
$$;
create or replace function private.po_received_qty(p_po uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.qty_received * private.unit_factor(l.unit_id, pl.unit_id)), 0)
  from public.grn_lines l join public.grns g on g.id = l.grn_id join public.purchase_order_lines pl on pl.id = l.po_line_id
  where g.po_id = p_po and g.status = 'posted'
$$;
create or replace function private.po_line_billable(p_line uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(private.unit_factor(l.unit_id, pl.unit_id) * case l.qc_status when 'not_required' then l.qty_received when 'pending' then 0 when 'rejected' then 0 else l.qty_accepted end), 0)
  from public.grn_lines l join public.grns g on g.id = l.grn_id join public.purchase_order_lines pl on pl.id = l.po_line_id
  where l.po_line_id = p_line and g.status = 'posted'
$$;

-- ------------------------------------------------------------ posting a receipt and an inspection: stock goes in the item's unit, the cost per item unit
create or replace function public.pur_grn_post(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.purchase_orders; r public.grns; l record; tol numeric; ordered numeric; got numeric; cost numeric; pu uuid; iu uuid; base_qty numeric;
begin
  select * into r from public.grns where id = p_id for update;
  if r.id is null or not private.authorize('purchase.receive', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft receipt can be posted.'; end if;
  if not exists (select 1 from public.grn_lines where grn_id = r.id) then raise exception 'Add at least one line.'; end if;
  if r.po_id is not null then
    select * into g from public.purchase_orders where id = r.po_id for update;
    if g.status not in ('approved', 'issued', 'partially_received') then raise exception 'Goods can be received only against an issued order.'; end if;
  end if;
  select invoice_qty_tolerance into tol from public.app_settings;
  for l in select * from public.grn_lines where grn_id = r.id order by sort_order, created_at loop
    if l.po_line_id is not null then
      select qty, unit_id into ordered, pu from public.purchase_order_lines where id = l.po_line_id;
      got := private.po_line_received(l.po_line_id);
      if got + l.qty_received * private.unit_factor(l.unit_id, pu) > ordered * (1 + coalesce(tol, 0) / 100) then
        raise exception 'More than the order allows: ordered %, already received %, now %.', ordered, got, l.qty_received * private.unit_factor(l.unit_id, pu);
      end if;
    end if;
    if l.item_id is not null then
      select unit_id into iu from public.items where id = l.item_id;
      base_qty := l.qty_received * private.unit_factor(l.unit_id, iu);
      cost := null;
      if l.po_line_id is not null then
        select unit_id into pu from public.purchase_order_lines where id = l.po_line_id;
        cost := private.po_line_cost(l.po_line_id) / private.unit_factor(pu, iu);
      end if;
      perform private.inv_post(r.company_id, l.item_id, r.warehouse_id, l.location_id, case when l.qc_required then 'quarantine' else 'available' end, base_qty, l.batch_no, 'grn_receipt', 'grn', r.id, r.received_on, l.notes, cost);
    end if;
  end loop;
  update public.grns set status = 'posted', posted_at = now(), posted_by = auth.uid() where id = r.id;
  perform private.pur_log(r.company_id, 'grn', r.id, 'Receipt posted');
  if r.shipment_id is not null then update public.inward_shipments set status = 'received', arrived_on = coalesce(arrived_on, r.received_on) where id = r.shipment_id and status in ('in_transit', 'arrived'); end if;
  if r.po_id is not null then perform private.po_refresh_status(r.po_id); end if;
end $$;

create or replace function public.pur_grn_inspect(p_line uuid, p_accepted numeric, p_rejected numeric, p_checks text default '', p_reason text default '', p_disposition text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.grn_lines; g public.grns; res text; f numeric; cost numeric; pu uuid; iu uuid;
begin
  select * into l from public.grn_lines where id = p_line for update;
  select * into g from public.grns where id = l.grn_id;
  if l.id is null or not private.authorize('quality.manage', l.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'posted' then raise exception 'Inspect goods after the receipt is posted.'; end if;
  if l.qc_status <> 'pending' then raise exception 'This line is not waiting for inspection.'; end if;
  if coalesce(p_accepted, 0) < 0 or coalesce(p_rejected, 0) < 0 or p_accepted + p_rejected <> l.qty_received then raise exception 'Accepted and rejected must add up to the received quantity (%).', l.qty_received; end if;
  if p_rejected > 0 and (btrim(coalesce(p_reason, '')) = '' or p_disposition is null) then raise exception 'Give the reason and what happens to the rejected goods.'; end if;
  res := case when p_rejected = 0 then 'accepted' when p_accepted = 0 then 'rejected' else 'partial' end;
  select unit_id into iu from public.items where id = l.item_id;
  f := private.unit_factor(l.unit_id, iu);
  if l.po_line_id is not null then select unit_id into pu from public.purchase_order_lines where id = l.po_line_id; cost := private.po_line_cost(l.po_line_id) / private.unit_factor(pu, iu); end if;
  insert into public.grn_inspections (company_id, grn_line_id, qty_accepted, qty_rejected, result, checks, rejection_reason, disposition)
  values (l.company_id, l.id, p_accepted, p_rejected, res, coalesce(p_checks, ''), coalesce(p_reason, ''), case when p_rejected > 0 then p_disposition end);
  update public.grn_lines set qc_status = res, qty_accepted = p_accepted, qty_rejected = p_rejected where id = l.id;
  if p_accepted > 0 then
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'quarantine', -p_accepted * f, l.batch_no, 'qc_release', 'grn', g.id, current_date, 'Inspection passed');
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'available', p_accepted * f, l.batch_no, 'qc_release', 'grn', g.id, current_date, 'Inspection passed', cost);
  end if;
  if p_rejected > 0 then
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'quarantine', -p_rejected * f, l.batch_no, 'qc_reject', 'grn', g.id, current_date, p_reason);
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'rejected', p_rejected * f, l.batch_no, 'qc_reject', 'grn', g.id, current_date, p_reason, cost);
  end if;
  perform private.pur_log(l.company_id, 'grn', g.id, 'Inspection: ' || res || ' (' || p_accepted || ' accepted, ' || p_rejected || ' rejected)', p_reason);
end $$;

-- ------------------------------------------------------------ what is on order, in the item's unit
create or replace function public.inv_item_availability(p_company uuid)
returns table (item_id uuid, available numeric, quarantine numeric, reserved numeric, free numeric, min_qty numeric, reorder_qty numeric, on_order numeric)
language sql stable security definer set search_path = '' as $$
  with s as (
    select item_id, coalesce(sum(qty_delta) filter (where bucket = 'available'), 0) av, coalesce(sum(qty_delta) filter (where bucket = 'quarantine'), 0) qa
    from public.stock_ledger where company_id = p_company group by 1),
  r as (select item_id, sum(qty - consumed_qty) q from public.stock_reservations where company_id = p_company and status = 'active' group by 1),
  o as (
    select l.item_id, sum((l.qty - private.po_line_received(l.id)) * private.unit_factor(l.unit_id, i.unit_id)) q
    from public.purchase_order_lines l join public.purchase_orders po on po.id = l.po_id join public.items i on i.id = l.item_id
    where l.company_id = p_company and po.status in ('approved', 'issued', 'partially_received', 'amending') group by l.item_id)
  select i.id, coalesce(s.av, 0), coalesce(s.qa, 0), coalesce(r.q, 0), coalesce(s.av, 0) - coalesce(r.q, 0), coalesce(st.min_qty, 0), coalesce(st.reorder_qty, 0), greatest(coalesce(o.q, 0), 0)
  from public.items i
  left join s on s.item_id = i.id left join r on r.item_id = i.id left join o on o.item_id = i.id
  left join public.item_stock_settings st on st.company_id = p_company and st.item_id = i.id and st.warehouse_id is null
  where private.authorize('inventory.read', p_company) and (s.item_id is not null or r.item_id is not null or o.item_id is not null or st.id is not null)
$$;

-- ------------------------------------------------------------ planning: requisitions, orders and production needs in the item's unit
create or replace function public.pur_planning(p_company uuid)
returns table (item_id uuid, available numeric, reserved numeric, on_order numeric, requisitioned numeric, production_need numeric, min_qty numeric, reorder_qty numeric,
  projected numeric, suggested numeric, reason text, preferred_vendor_id uuid, lead_time_days int)
language sql stable security definer set search_path = '' as $$
  with a as (select * from public.inv_item_availability(p_company)),
  req as (
    select rl.item_id, sum(greatest(rl.qty * private.unit_factor(rl.unit_id, i.unit_id) - coalesce(po.q, 0), 0)) q
    from public.purchase_requisition_lines rl join public.purchase_requisitions r on r.id = rl.requisition_id join public.items i on i.id = rl.item_id
    left join lateral (select sum(l.qty * private.unit_factor(l.unit_id, i.unit_id)) q from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id where l.requisition_line_id = rl.id and o.status <> 'cancelled') po on true
    where r.company_id = p_company and r.status in ('approved', 'partially_ordered') group by rl.item_id),
  prod as (
    select c.item_id, sum(greatest(c.required_qty - coalesce(m.issued, 0) + coalesce(m.returned, 0), 0) * private.unit_factor(c.unit_id, i.unit_id)) q
    from public.prod_order_components c join public.prod_orders o on o.id = c.order_id join public.items i on i.id = c.item_id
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
commit;
