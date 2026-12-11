-- Department D (p1_d_05_receipts_quality_logistics.sql). Run once.
begin;
-- Department D (Person 1), D7, D8, D15: goods receipt (GRN), incoming quality control and inward logistics.
-- Reuses: purchase orders (p1_d_03), stock ledger and private.inv_post (p1_d_04), vendors, items, units, warehouses, storage_locations, transporters,
--         permission quality.read / quality.manage (Department C), app_settings.invoice_qty_tolerance, purchase_events.
-- Adds: inward_shipments, grns(+lines), grn_inspections and the functions that post a receipt, inspect it and release or reject the stock.
-- Receiving never shows prices to the store: the cost for the ledger is read from the order inside the function.

create table public.inward_shipments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  vendor_id uuid not null references public.vendors (id),
  po_id uuid,
  transporter_id uuid references public.transporters (id),
  lr_no text not null default '',
  vehicle_no text not null default '',
  dispatch_date date,
  eta date,
  arrived_on date,
  status text not null default 'in_transit' check (status in ('in_transit', 'arrived', 'received', 'cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (po_id, company_id) references public.purchase_orders (id, company_id)
);
create index on public.inward_shipments (company_id, status);
create index on public.inward_shipments (po_id) where po_id is not null;

create table public.grns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  vendor_id uuid not null references public.vendors (id),
  po_id uuid,
  shipment_id uuid,
  warehouse_id uuid not null,
  received_on date not null default current_date,
  challan_no text not null default '',
  notes text not null default '',
  status text not null default 'draft' check (status in ('draft', 'posted', 'cancelled')),
  posted_at timestamptz,
  posted_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (po_id, company_id) references public.purchase_orders (id, company_id),
  foreign key (shipment_id, company_id) references public.inward_shipments (id, company_id),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);
create index on public.grns (company_id, status);
create index on public.grns (po_id) where po_id is not null;
create index on public.grns (vendor_id);

create table public.grn_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  grn_id uuid not null,
  po_line_id uuid,
  sort_order int not null default 0,
  item_id uuid references public.items (id),
  description text not null default '',
  qty_received numeric(14, 3) not null check (qty_received > 0),
  unit_id uuid references public.units (id),
  batch_no text not null default '',
  location_id uuid references public.storage_locations (id),
  qc_required boolean not null default true,
  qc_status text not null default 'pending' check (qc_status in ('not_required', 'pending', 'accepted', 'partial', 'rejected')),
  qty_accepted numeric(14, 3) not null default 0 check (qty_accepted >= 0),
  qty_rejected numeric(14, 3) not null default 0 check (qty_rejected >= 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  check (qty_accepted + qty_rejected <= qty_received),
  unique (id, company_id),
  foreign key (grn_id, company_id) references public.grns (id, company_id),
  foreign key (po_line_id, company_id) references public.purchase_order_lines (id, company_id)
);
create index on public.grn_lines (grn_id);
create index on public.grn_lines (po_line_id) where po_line_id is not null;
create index on public.grn_lines (qc_status) where qc_status = 'pending';

create table public.grn_inspections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  grn_line_id uuid not null,
  inspected_on date not null default current_date,
  inspector_id uuid default auth.uid(),
  qty_accepted numeric(14, 3) not null check (qty_accepted >= 0),
  qty_rejected numeric(14, 3) not null check (qty_rejected >= 0),
  result text not null check (result in ('accepted', 'partial', 'rejected')),
  checks text not null default '',
  rejection_reason text not null default '',
  disposition text check (disposition in ('return_to_vendor', 'scrap', 'rework_by_vendor')),
  created_at timestamptz not null default now(),
  unique (grn_line_id),
  foreign key (grn_line_id, company_id) references public.grn_lines (id, company_id),
  check (qty_rejected = 0 or (btrim(rejection_reason) <> '' and disposition is not null))
);
create trigger zz_append_only before update or delete on public.grn_inspections for each row execute function private.strategy_append_only();

-- ------------------------------------------------------------ helpers, codes, guards
create function private.on_grn_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.code := case tg_table_name when 'grns' then private.next_code('grn:' || new.company_id, 'GRN-', 4) else private.next_code('shipment:' || new.company_id, 'IS-', 4) end;
  return new;
end $$;
revoke execute on function private.on_grn_code() from public;
grant execute on function private.on_grn_code() to authenticated;

create function private.po_vendor(p_id uuid) returns uuid language sql stable security definer set search_path = '' as $$ select vendor_id from public.purchase_orders where id = p_id $$;
create function private.grn_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.grns where id = p_id $$;
revoke execute on function private.grn_status(uuid), private.po_vendor(uuid) from public, anon;
grant execute on function private.grn_status(uuid), private.po_vendor(uuid) to authenticated;

create function private.grn_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status <> 'draft' then raise exception 'A posted goods receipt cannot be changed.'; end if;
  if tg_op = 'INSERT' and exists (select 1 from public.vendors v where v.id = new.vendor_id and v.status <> 'active') then raise exception 'The vendor is not active.'; end if;
  if new.po_id is not null and private.po_vendor(new.po_id) is distinct from new.vendor_id then raise exception 'The order belongs to a different vendor.'; end if;
  return new;
end $$;
create function private.grn_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare gid uuid := case when tg_op = 'DELETE' then old.grn_id else new.grn_id end;
begin
  if current_user = 'authenticated' and private.grn_status(gid) <> 'draft' then raise exception 'A posted goods receipt cannot be changed.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.item_id is null then new.qc_required := false; new.qc_status := 'not_required'; end if;
  if tg_op = 'INSERT' and current_user = 'authenticated' then new.qc_status := case when new.qc_required then 'pending' else 'not_required' end; end if;
  return new;
end $$;
revoke execute on function private.grn_guard(), private.grn_line_guard() from public;
grant execute on function private.grn_guard(), private.grn_line_guard() to authenticated;

create trigger aa_code before insert on public.grns for each row execute function private.on_grn_code();
create trigger aa_code before insert on public.inward_shipments for each row execute function private.on_grn_code();
create trigger touch before insert or update on public.grns for each row execute function private.touch();
create trigger touch before insert or update on public.grn_lines for each row execute function private.touch();
create trigger touch before insert or update on public.inward_shipments for each row execute function private.touch();
create trigger keep_fixed before update on public.grns for each row execute function private.keep_fixed('company_id', 'code', 'vendor_id', 'po_id');
create trigger keep_fixed before update on public.grn_lines for each row execute function private.keep_fixed('company_id', 'grn_id', 'po_line_id');
create trigger keep_fixed before update on public.inward_shipments for each row execute function private.keep_fixed('company_id', 'code', 'vendor_id');
create trigger zz_guard before insert or update on public.grns for each row execute function private.grn_guard();
create trigger zz_guard before insert or update or delete on public.grn_lines for each row execute function private.grn_line_guard();
create trigger audit after insert or update or delete on public.grns for each row execute function private.audit();
create trigger audit after insert or update or delete on public.grn_lines for each row execute function private.audit();
create trigger audit after insert or update or delete on public.inward_shipments for each row execute function private.audit();
create trigger audit after insert on public.grn_inspections for each row execute function private.audit();

-- ------------------------------------------------------------ access
alter table public.inward_shipments enable row level security;
alter table public.grns enable row level security;
alter table public.grn_lines enable row level security;
alter table public.grn_inspections enable row level security;
revoke all on public.inward_shipments, public.grns, public.grn_lines, public.grn_inspections from anon, authenticated;
grant select on public.inward_shipments, public.grns, public.grn_inspections to authenticated;
create policy read on public.inward_shipments for select to authenticated using (private.authorize('purchase.grn.read', company_id) or private.authorize('purchase.receive', company_id));
grant insert (company_id, vendor_id, po_id, transporter_id, lr_no, vehicle_no, dispatch_date, eta, notes) on public.inward_shipments to authenticated;
grant update (transporter_id, lr_no, vehicle_no, dispatch_date, eta, notes) on public.inward_shipments to authenticated;
create policy add on public.inward_shipments for insert to authenticated with check (private.authorize('purchase.receive', company_id));
create policy change on public.inward_shipments for update to authenticated using (status in ('in_transit', 'arrived') and private.authorize('purchase.receive', company_id)) with check (private.authorize('purchase.receive', company_id));
create policy read on public.grns for select to authenticated using (private.authorize('purchase.grn.read', company_id) or private.authorize('purchase.receive', company_id));
grant insert (company_id, vendor_id, po_id, shipment_id, warehouse_id, received_on, challan_no, notes) on public.grns to authenticated;
grant update (shipment_id, warehouse_id, received_on, challan_no, notes) on public.grns to authenticated;
create policy add on public.grns for insert to authenticated with check (private.authorize('purchase.receive', company_id));
create policy change on public.grns for update to authenticated using (private.authorize('purchase.receive', company_id)) with check (private.authorize('purchase.receive', company_id));
grant select, delete on public.grn_lines to authenticated;
grant insert (company_id, grn_id, po_line_id, sort_order, item_id, description, qty_received, unit_id, batch_no, location_id, qc_required, notes) on public.grn_lines to authenticated;
grant update (sort_order, item_id, description, qty_received, unit_id, batch_no, location_id, qc_required, notes) on public.grn_lines to authenticated;
create policy read on public.grn_lines for select to authenticated using (private.authorize('purchase.grn.read', company_id) or private.authorize('purchase.receive', company_id));
create policy add on public.grn_lines for insert to authenticated with check (private.authorize('purchase.receive', company_id));
create policy change on public.grn_lines for update to authenticated using (private.authorize('purchase.receive', company_id)) with check (private.authorize('purchase.receive', company_id));
create policy remove on public.grn_lines for delete to authenticated using (private.authorize('purchase.receive', company_id));
create policy read on public.grn_inspections for select to authenticated using (private.authorize('purchase.grn.read', company_id) or private.authorize('quality.read', company_id) or private.authorize('quality.manage', company_id));

-- ------------------------------------------------------------ received quantities (replace the placeholders from p1_d_03 and p1_d_04)
create or replace function private.po_line_received(p_line uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.qty_received), 0) from public.grn_lines l join public.grns g on g.id = l.grn_id where l.po_line_id = p_line and g.status = 'posted'
$$;
create or replace function private.po_received_qty(p_po uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.qty_received), 0) from public.grn_lines l join public.grns g on g.id = l.grn_id where g.po_id = p_po and g.status = 'posted'
$$;
-- Cost of one unit in the company currency: price less discount, tax left out.
create function private.po_line_cost(p_line uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select round(l.unit_price * (1 - l.discount_percent / 100) * o.exchange_rate, 4) from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id where l.id = p_line
$$;
revoke execute on function private.po_line_cost(uuid) from public, anon, authenticated;

-- Pending quantities of an order for the receiving screen. Shows no prices.
create function public.pur_po_open_lines(p_po uuid) returns table (line_id uuid, item_id uuid, description text, unit_id uuid, ordered numeric, received numeric, pending numeric)
language sql stable security definer set search_path = '' as $$
  select l.id, l.item_id, l.description, l.unit_id, l.qty, private.po_line_received(l.id), greatest(l.qty - private.po_line_received(l.id), 0)
  from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id
  where l.po_id = p_po and (private.authorize('purchase.receive', o.company_id) or private.authorize('purchase.po.read', o.company_id) or private.authorize('purchase.grn.read', o.company_id))
  order by l.sort_order, l.created_at
$$;

-- A draft receipt with the pending quantities of the order as its lines.
create function public.pur_grn_from_po(p_po uuid, p_warehouse uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders; nid uuid;
begin
  select * into o from public.purchase_orders where id = p_po;
  if o.id is null or not private.authorize('purchase.receive', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('approved', 'issued', 'partially_received') then raise exception 'Goods can be received only against an issued order.'; end if;
  insert into public.grns (company_id, vendor_id, po_id, warehouse_id, created_by) values (o.company_id, o.vendor_id, o.id, coalesce(p_warehouse, o.warehouse_id), auth.uid()) returning id into nid;
  insert into public.grn_lines (company_id, grn_id, po_line_id, sort_order, item_id, description, qty_received, unit_id, qc_required, qc_status)
  select l.company_id, nid, l.id, l.sort_order, l.item_id, l.description, l.qty - private.po_line_received(l.id), l.unit_id, l.item_id is not null, case when l.item_id is not null then 'pending' else 'not_required' end
  from public.purchase_order_lines l where l.po_id = o.id and l.qty - private.po_line_received(l.id) > 0;
  perform private.pur_log(o.company_id, 'grn', nid, 'Receipt started against ' || o.code);
  return nid;
end $$;

-- ------------------------------------------------------------ posting a receipt
create function private.po_refresh_status(p_po uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders; open_lines int; got numeric; nxt text;
begin
  select * into o from public.purchase_orders where id = p_po for update;
  if o.id is null or o.status not in ('approved', 'issued', 'partially_received', 'received') then return; end if;
  select count(*) filter (where l.qty - private.po_line_received(l.id) > 0), coalesce(sum(private.po_line_received(l.id)), 0) into open_lines, got from public.purchase_order_lines l where l.po_id = o.id;
  nxt := case when got = 0 then o.status when open_lines = 0 then 'received' else 'partially_received' end;
  if nxt <> o.status and not (got = 0) then
    update public.purchase_orders set status = nxt where id = o.id;
    perform private.pur_log(o.company_id, 'purchase_order', o.id, 'Order ' || replace(nxt, '_', ' '));
  end if;
end $$;
revoke execute on function private.po_refresh_status(uuid) from public, anon, authenticated;

create function public.pur_grn_post(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.purchase_orders; r public.grns; l record; tol numeric; ordered numeric; got numeric; cost numeric;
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
      select qty into ordered from public.purchase_order_lines where id = l.po_line_id;
      got := private.po_line_received(l.po_line_id);
      if got + l.qty_received > ordered * (1 + coalesce(tol, 0) / 100) then
        raise exception 'More than the order allows: ordered %, already received %, now %.', ordered, got, l.qty_received;
      end if;
    end if;
    if l.item_id is not null then
      cost := case when l.po_line_id is not null then private.po_line_cost(l.po_line_id) end;
      perform private.inv_post(r.company_id, l.item_id, r.warehouse_id, l.location_id, case when l.qc_required then 'quarantine' else 'available' end, l.qty_received, l.batch_no, 'grn_receipt', 'grn', r.id, r.received_on, l.notes, cost);
    end if;
  end loop;
  update public.grns set status = 'posted', posted_at = now(), posted_by = auth.uid() where id = r.id;
  perform private.pur_log(r.company_id, 'grn', r.id, 'Receipt posted');
  if r.shipment_id is not null then update public.inward_shipments set status = 'received', arrived_on = coalesce(arrived_on, r.received_on) where id = r.shipment_id and status in ('in_transit', 'arrived'); end if;
  if r.po_id is not null then perform private.po_refresh_status(r.po_id); end if;
end $$;

create function public.pur_grn_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.grns;
begin
  select * into r from public.grns where id = p_id for update;
  if r.id is null or not private.authorize('purchase.receive', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'A posted receipt cannot be cancelled. Return the goods to the supplier instead.'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why.'; end if;
  update public.grns set status = 'cancelled' where id = r.id;
  perform private.pur_log(r.company_id, 'grn', r.id, 'Receipt cancelled', p_reason);
end $$;

-- ------------------------------------------------------------ incoming inspection: accepted goes to available stock, rejected to the rejected bucket
create function public.pur_grn_inspect(p_line uuid, p_accepted numeric, p_rejected numeric, p_checks text default '', p_reason text default '', p_disposition text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.grn_lines; g public.grns; res text;
begin
  select * into l from public.grn_lines where id = p_line for update;
  select * into g from public.grns where id = l.grn_id;
  if l.id is null or not private.authorize('quality.manage', l.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if g.status <> 'posted' then raise exception 'Inspect goods after the receipt is posted.'; end if;
  if l.qc_status <> 'pending' then raise exception 'This line is not waiting for inspection.'; end if;
  if coalesce(p_accepted, 0) < 0 or coalesce(p_rejected, 0) < 0 or p_accepted + p_rejected <> l.qty_received then raise exception 'Accepted and rejected must add up to the received quantity (%).', l.qty_received; end if;
  if p_rejected > 0 and (btrim(coalesce(p_reason, '')) = '' or p_disposition is null) then raise exception 'Give the reason and what happens to the rejected goods.'; end if;
  res := case when p_rejected = 0 then 'accepted' when p_accepted = 0 then 'rejected' else 'partial' end;
  insert into public.grn_inspections (company_id, grn_line_id, qty_accepted, qty_rejected, result, checks, rejection_reason, disposition)
  values (l.company_id, l.id, p_accepted, p_rejected, res, coalesce(p_checks, ''), coalesce(p_reason, ''), case when p_rejected > 0 then p_disposition end);
  update public.grn_lines set qc_status = res, qty_accepted = p_accepted, qty_rejected = p_rejected where id = l.id;
  if p_accepted > 0 then
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'quarantine', -p_accepted, l.batch_no, 'qc_release', 'grn', g.id, current_date, 'Inspection passed');
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'available', p_accepted, l.batch_no, 'qc_release', 'grn', g.id, current_date, 'Inspection passed', case when l.po_line_id is not null then private.po_line_cost(l.po_line_id) end);
  end if;
  if p_rejected > 0 then
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'quarantine', -p_rejected, l.batch_no, 'qc_reject', 'grn', g.id, current_date, p_reason);
    perform private.inv_post(l.company_id, l.item_id, g.warehouse_id, l.location_id, 'rejected', p_rejected, l.batch_no, 'qc_reject', 'grn', g.id, current_date, p_reason, case when l.po_line_id is not null then private.po_line_cost(l.po_line_id) end);
  end if;
  perform private.pur_log(l.company_id, 'grn', g.id, 'Inspection: ' || res || ' (' || p_accepted || ' accepted, ' || p_rejected || ' rejected)', p_reason);
end $$;

-- ------------------------------------------------------------ inward shipments
create function public.pur_shipment_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare s public.inward_shipments;
begin
  select * into s from public.inward_shipments where id = p_id for update;
  if s.id is null or not private.authorize('purchase.receive', s.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if not ((s.status = 'in_transit' and p_status in ('arrived', 'cancelled')) or (s.status = 'arrived' and p_status = 'cancelled')) then raise exception 'A shipment cannot move from % to %.', replace(s.status, '_', ' '), p_status; end if;
  if p_status = 'cancelled' and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  update public.inward_shipments set status = p_status, arrived_on = case when p_status = 'arrived' then current_date else arrived_on end where id = s.id;
  perform private.pur_log(s.company_id, 'shipment', s.id, 'Shipment ' || replace(p_status, '_', ' '), p_note);
end $$;

revoke execute on function public.pur_po_open_lines(uuid), public.pur_grn_from_po(uuid, uuid), public.pur_grn_post(uuid), public.pur_grn_cancel(uuid, text),
  public.pur_grn_inspect(uuid, numeric, numeric, text, text, text), public.pur_shipment_set_status(uuid, text, text) from public, anon;
grant execute on function public.pur_po_open_lines(uuid), public.pur_grn_from_po(uuid, uuid), public.pur_grn_post(uuid), public.pur_grn_cancel(uuid, text),
  public.pur_grn_inspect(uuid, numeric, numeric, text, text, text), public.pur_shipment_set_status(uuid, text, text) to authenticated;
commit;
