-- Department D (p1_d_04_inventory.sql). Run once.
begin;
-- Department D (Person 1), D9-D12: inventory and the stock ledger, reservations, material issue and returns, transfers, adjustments and physical audits.
-- Reuses: items, units, warehouses, storage_locations, prod_orders / prod_order_components / prod_material_movements / prod_outputs (Department C), sales_orders (Department B),
--         app_settings.block_negative_stock, purchase_events, private.approvers.
-- Rule: every change of stock is one row in stock_ledger, written only by private.inv_post. Balances are always calculated from the ledger (view and functions), never stored.
-- Quantities are in the item's own unit. Stock is held in three buckets: available, quarantine (received, waiting for inspection) and rejected.

create table public.stock_ledger (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  item_id uuid not null references public.items (id),
  warehouse_id uuid not null,
  location_id uuid references public.storage_locations (id),
  bucket text not null default 'available' check (bucket in ('available', 'quarantine', 'rejected')),
  qty_delta numeric(14, 3) not null check (qty_delta <> 0),
  batch_no text not null default '',
  kind text not null check (kind in ('opening', 'grn_receipt', 'qc_release', 'qc_reject', 'issue_production', 'return_production', 'issue_other', 'return_other', 'production_receipt',
    'transfer_out', 'transfer_in', 'adjustment', 'audit_adjustment', 'supplier_return', 'rejected_disposal')),
  ref_type text not null default '',
  ref_id uuid,
  doc_date date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);
create index on public.stock_ledger (company_id, item_id, warehouse_id, bucket);
create index on public.stock_ledger (ref_type, ref_id);
create trigger zz_append_only before update or delete on public.stock_ledger for each row execute function private.strategy_append_only();

-- What the stock cost when it arrived. Separate so quantities can be shown without prices.
create table public.stock_ledger_values (
  ledger_id uuid primary key references public.stock_ledger (id),
  company_id uuid not null references public.companies (id),
  unit_cost numeric(14, 4) not null check (unit_cost >= 0)
);
create trigger zz_append_only before update or delete on public.stock_ledger_values for each row execute function private.strategy_append_only();

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  item_id uuid not null references public.items (id),
  warehouse_id uuid,
  qty numeric(14, 3) not null check (qty > 0),
  consumed_qty numeric(14, 3) not null default 0 check (consumed_qty >= 0),
  purpose text not null default 'production' check (purpose in ('production', 'sales', 'other')),
  prod_order_id uuid,
  sales_order_id uuid,
  status text not null default 'active' check (status in ('active', 'released', 'consumed')),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (consumed_qty <= qty),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id),
  foreign key (prod_order_id, company_id) references public.prod_orders (id, company_id),
  foreign key (sales_order_id, company_id) references public.sales_orders (id, company_id)
);
create index on public.stock_reservations (company_id, item_id) where status = 'active';
create index on public.stock_reservations (prod_order_id) where prod_order_id is not null;

-- Issue, return, transfer, adjustment and physical audit are one kind of document with lines.
create table public.stock_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  doc_type text not null check (doc_type in ('issue', 'return', 'transfer', 'adjustment', 'audit')),
  warehouse_id uuid not null,
  to_warehouse_id uuid,
  doc_date date not null default current_date,
  prod_order_id uuid,
  reason text not null default '',
  notes text not null default '',
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'posted', 'cancelled')),
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (doc_type <> 'transfer' or (to_warehouse_id is not null and to_warehouse_id <> warehouse_id)),
  check (doc_type = 'transfer' or to_warehouse_id is null),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id),
  foreign key (to_warehouse_id, company_id) references public.warehouses (id, company_id),
  foreign key (prod_order_id, company_id) references public.prod_orders (id, company_id)
);
create index on public.stock_documents (company_id, doc_type, status);

create table public.stock_document_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  document_id uuid not null,
  sort_order int not null default 0,
  item_id uuid not null references public.items (id),
  qty numeric(14, 3) not null default 0,
  system_qty numeric(14, 3),
  counted_qty numeric(14, 3) check (counted_qty is null or counted_qty >= 0),
  location_id uuid references public.storage_locations (id),
  to_location_id uuid references public.storage_locations (id),
  batch_no text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (document_id, company_id) references public.stock_documents (id, company_id)
);
create index on public.stock_document_lines (document_id);

-- ------------------------------------------------------------ helpers
create function private.doc_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.stock_documents where id = p_id $$;
create function private.doc_type(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select doc_type from public.stock_documents where id = p_id $$;
revoke execute on function private.doc_status(uuid), private.doc_type(uuid) from public, anon;
grant execute on function private.doc_status(uuid), private.doc_type(uuid) to authenticated;

create function private.on_stock_doc_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('stockdoc:' || new.doc_type || ':' || new.company_id, case new.doc_type when 'issue' then 'MI-' when 'return' then 'MR-' when 'transfer' then 'ST-' when 'adjustment' then 'AD-' else 'SA-' end, 4);
  return new;
end $$;
revoke execute on function private.on_stock_doc_code() from public;
grant execute on function private.on_stock_doc_code() to authenticated;

create function private.stock_doc_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status <> 'draft' then raise exception 'This document is no longer a draft and cannot be changed.'; end if;
  if new.prod_order_id is not null and new.doc_type not in ('issue', 'return') then raise exception 'Only issues and returns can be tied to a production order.'; end if;
  return new;
end $$;
create function private.stock_doc_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare did uuid := case when tg_op = 'DELETE' then old.document_id else new.document_id end; t text := private.doc_type(did);
begin
  if current_user = 'authenticated' and private.doc_status(did) <> 'draft' then raise exception 'This document is no longer a draft and cannot be changed.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if t in ('issue', 'return', 'transfer') and new.qty <= 0 then raise exception 'Enter a quantity above zero.'; end if;
  if t = 'adjustment' and new.qty = 0 then raise exception 'Enter the quantity to add (positive) or remove (negative).'; end if;
  return new;
end $$;
revoke execute on function private.stock_doc_guard(), private.stock_doc_line_guard() from public;
grant execute on function private.stock_doc_guard(), private.stock_doc_line_guard() to authenticated;
create function private.reservation_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status <> 'active' then raise exception 'This reservation is finished.'; end if;
  return new;
end $$;
revoke execute on function private.reservation_guard() from public;
grant execute on function private.reservation_guard() to authenticated;

create trigger aa_code before insert on public.stock_documents for each row execute function private.on_stock_doc_code();
create trigger touch before insert or update on public.stock_documents for each row execute function private.touch();
create trigger touch before insert or update on public.stock_document_lines for each row execute function private.touch();
create trigger touch before insert or update on public.stock_reservations for each row execute function private.touch();
create trigger keep_fixed before update on public.stock_documents for each row execute function private.keep_fixed('company_id', 'code', 'doc_type');
create trigger keep_fixed before update on public.stock_document_lines for each row execute function private.keep_fixed('company_id', 'document_id');
create trigger keep_fixed before update on public.stock_reservations for each row execute function private.keep_fixed('company_id', 'item_id');
create trigger zz_guard before insert or update on public.stock_documents for each row execute function private.stock_doc_guard();
create trigger zz_guard before insert or update or delete on public.stock_document_lines for each row execute function private.stock_doc_line_guard();
create trigger zz_guard before update on public.stock_reservations for each row execute function private.reservation_guard();
create trigger audit after insert or update or delete on public.stock_documents for each row execute function private.audit();
create trigger audit after insert or update or delete on public.stock_reservations for each row execute function private.audit();

-- ------------------------------------------------------------ the one place that writes stock
create function private.inv_post(p_company uuid, p_item uuid, p_warehouse uuid, p_location uuid, p_bucket text, p_delta numeric, p_batch text, p_kind text,
  p_ref_type text, p_ref_id uuid, p_date date, p_note text, p_cost numeric default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare lid uuid; bal numeric; blocked boolean;
begin
  if p_delta = 0 then return null; end if;
  if not exists (select 1 from public.items where id = p_item) then raise exception 'That item does not exist.'; end if;
  if not exists (select 1 from public.warehouses where id = p_warehouse and company_id = p_company) then raise exception 'That warehouse does not belong to this company.'; end if;
  if p_location is not null and not exists (select 1 from public.storage_locations where id = p_location and warehouse_id = p_warehouse) then raise exception 'That bin is not in the warehouse.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company::text || p_item::text || p_warehouse::text || p_bucket, 0));
  if p_delta < 0 then
    select block_negative_stock into blocked from public.app_settings;
    if coalesce(blocked, false) then
      select coalesce(sum(qty_delta), 0) into bal from public.stock_ledger
      where company_id = p_company and item_id = p_item and warehouse_id = p_warehouse and bucket = p_bucket and (p_location is null or location_id is not distinct from p_location);
      if bal + p_delta < 0 then
        raise exception 'Not enough stock: % available in % (needed %).', bal, (select code from public.items where id = p_item), -p_delta;
      end if;
    end if;
  end if;
  insert into public.stock_ledger (company_id, item_id, warehouse_id, location_id, bucket, qty_delta, batch_no, kind, ref_type, ref_id, doc_date, note)
  values (p_company, p_item, p_warehouse, p_location, p_bucket, p_delta, coalesce(p_batch, ''), p_kind, coalesce(p_ref_type, ''), p_ref_id, coalesce(p_date, current_date), coalesce(p_note, '')) returning id into lid;
  if p_cost is not null then insert into public.stock_ledger_values (ledger_id, company_id, unit_cost) values (lid, p_company, p_cost); end if;
  return lid;
end $$;
revoke execute on function private.inv_post(uuid, uuid, uuid, uuid, text, numeric, text, text, text, uuid, date, text, numeric) from public, anon, authenticated;

-- ------------------------------------------------------------ access
alter table public.stock_ledger enable row level security;
alter table public.stock_ledger_values enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.stock_documents enable row level security;
alter table public.stock_document_lines enable row level security;
revoke all on public.stock_ledger, public.stock_ledger_values, public.stock_reservations, public.stock_documents, public.stock_document_lines from anon, authenticated;
grant select on public.stock_ledger, public.stock_ledger_values, public.stock_reservations, public.stock_documents to authenticated;
create policy read on public.stock_ledger for select to authenticated using (private.authorize('inventory.read', company_id) or private.authorize('inventory.manage', company_id));
create policy read on public.stock_ledger_values for select to authenticated using (private.authorize('inventory.valuation.read', company_id));
create policy read on public.stock_reservations for select to authenticated using (private.authorize('inventory.read', company_id) or private.authorize('inventory.manage', company_id));
create policy read on public.stock_documents for select to authenticated using (private.authorize('inventory.read', company_id) or private.authorize('inventory.manage', company_id) or private.authorize('inventory.approve', company_id));
grant insert (company_id, doc_type, warehouse_id, to_warehouse_id, doc_date, prod_order_id, reason, notes) on public.stock_documents to authenticated;
grant update (warehouse_id, to_warehouse_id, doc_date, prod_order_id, reason, notes) on public.stock_documents to authenticated;
create policy add on public.stock_documents for insert to authenticated with check (private.authorize('inventory.manage', company_id));
create policy change on public.stock_documents for update to authenticated using (private.authorize('inventory.manage', company_id)) with check (private.authorize('inventory.manage', company_id));
grant select, delete on public.stock_document_lines to authenticated;
grant insert (company_id, document_id, sort_order, item_id, qty, location_id, to_location_id, batch_no, note) on public.stock_document_lines to authenticated;
grant update (sort_order, item_id, qty, counted_qty, location_id, to_location_id, batch_no, note) on public.stock_document_lines to authenticated;
create policy read on public.stock_document_lines for select to authenticated using (exists (select 1 from public.stock_documents d where d.id = document_id));
create policy add on public.stock_document_lines for insert to authenticated with check (private.authorize('inventory.manage', company_id));
create policy change on public.stock_document_lines for update to authenticated using (private.authorize('inventory.manage', company_id)) with check (private.authorize('inventory.manage', company_id));
create policy remove on public.stock_document_lines for delete to authenticated using (private.authorize('inventory.manage', company_id));

-- Balances: a view over the ledger, so a balance can never differ from its movements.
create view public.inv_stock_balance with (security_invoker = true) as
  select company_id, item_id, warehouse_id, location_id, bucket, batch_no, sum(qty_delta) as qty
  from public.stock_ledger group by company_id, item_id, warehouse_id, location_id, bucket, batch_no having sum(qty_delta) <> 0;
revoke all on public.inv_stock_balance from anon, authenticated;
grant select on public.inv_stock_balance to authenticated;

-- Received quantity of one order line (replaced by the real calculation when goods receipts arrive, p1_d_05).
create function private.po_line_received(p_line uuid) returns numeric language sql stable security definer set search_path = '' as $$ select 0::numeric $$;
revoke execute on function private.po_line_received(uuid) from public, anon;
grant execute on function private.po_line_received(uuid) to authenticated;

-- ------------------------------------------------------------ reading stock
-- One row per item and warehouse: what is available, waiting for inspection, rejected, reserved, free to use, and the alert level.
create function public.inv_stock_summary(p_company uuid)
returns table (item_id uuid, warehouse_id uuid, available numeric, quarantine numeric, rejected numeric, reserved numeric, free numeric, min_qty numeric, reorder_qty numeric, below_min boolean)
language sql stable set search_path = '' as $$
  with s as (
    select b.item_id, b.warehouse_id,
      coalesce(sum(qty_delta) filter (where bucket = 'available'), 0) av, coalesce(sum(qty_delta) filter (where bucket = 'quarantine'), 0) qa, coalesce(sum(qty_delta) filter (where bucket = 'rejected'), 0) rj
    from public.stock_ledger b where b.company_id = p_company group by 1, 2),
  r as (
    select item_id, warehouse_id, sum(qty - consumed_qty) q from public.stock_reservations where company_id = p_company and status = 'active' group by 1, 2)
  select s.item_id, s.warehouse_id, s.av, s.qa, s.rj, coalesce(r.q, 0), s.av - coalesce(r.q, 0),
    coalesce(st.min_qty, sc.min_qty, 0), coalesce(st.reorder_qty, sc.reorder_qty, 0), s.av < coalesce(st.min_qty, sc.min_qty, 0)
  from s
  left join r on r.item_id = s.item_id and r.warehouse_id = s.warehouse_id
  left join public.item_stock_settings st on st.company_id = p_company and st.item_id = s.item_id and st.warehouse_id = s.warehouse_id
  left join public.item_stock_settings sc on sc.company_id = p_company and sc.item_id = s.item_id and sc.warehouse_id is null
$$;

-- Stock that is fine at warehouse level but needs a company view (an item with a company-wide minimum): totals across warehouses.
create function public.inv_item_availability(p_company uuid)
returns table (item_id uuid, available numeric, quarantine numeric, reserved numeric, free numeric, min_qty numeric, reorder_qty numeric, on_order numeric)
language sql stable security definer set search_path = '' as $$
  with s as (
    select item_id, coalesce(sum(qty_delta) filter (where bucket = 'available'), 0) av, coalesce(sum(qty_delta) filter (where bucket = 'quarantine'), 0) qa
    from public.stock_ledger where company_id = p_company group by 1),
  r as (select item_id, sum(qty - consumed_qty) q from public.stock_reservations where company_id = p_company and status = 'active' group by 1),
  o as (
    select l.item_id, sum(l.qty - private.po_line_received(l.id)) q
    from public.purchase_order_lines l join public.purchase_orders po on po.id = l.po_id
    where l.company_id = p_company and l.item_id is not null and po.status in ('approved', 'issued', 'partially_received', 'amending') group by 1)
  select i.id, coalesce(s.av, 0), coalesce(s.qa, 0), coalesce(r.q, 0), coalesce(s.av, 0) - coalesce(r.q, 0), coalesce(st.min_qty, 0), coalesce(st.reorder_qty, 0), greatest(coalesce(o.q, 0), 0)
  from public.items i
  left join s on s.item_id = i.id left join r on r.item_id = i.id left join o on o.item_id = i.id
  left join public.item_stock_settings st on st.company_id = p_company and st.item_id = i.id and st.warehouse_id is null
  where private.authorize('inventory.read', p_company) and (s.item_id is not null or r.item_id is not null or o.item_id is not null or st.id is not null)
$$;

-- Value of stock at the weighted average cost of what was received at a cost. Needs the valuation right (the cost rows are hidden without it).
create function public.inv_valuation(p_company uuid)
returns table (item_id uuid, warehouse_id uuid, qty numeric, avg_cost numeric, value numeric)
language sql stable set search_path = '' as $$
  with c as (
    select l.item_id, sum(l.qty_delta * v.unit_cost) / nullif(sum(l.qty_delta), 0) avg_cost
    from public.stock_ledger l join public.stock_ledger_values v on v.ledger_id = l.id where l.company_id = p_company and l.qty_delta > 0 group by l.item_id),
  q as (select item_id, warehouse_id, sum(qty_delta) qty from public.stock_ledger where company_id = p_company and bucket in ('available', 'quarantine') group by 1, 2 having sum(qty_delta) <> 0)
  select q.item_id, q.warehouse_id, q.qty, round(c.avg_cost, 4), round(q.qty * c.avg_cost, 2) from q left join c on c.item_id = q.item_id
  where private.authorize('inventory.valuation.read', p_company)
$$;

-- Control check: stock that has gone below zero, and ledger rows that are not tied to a source document.
create function public.inv_reconcile(p_company uuid)
returns table (problem text, item_id uuid, warehouse_id uuid, detail numeric)
language sql stable set search_path = '' as $$
  select 'negative balance', item_id, warehouse_id, sum(qty_delta) from public.stock_ledger where company_id = p_company group by item_id, warehouse_id, bucket having sum(qty_delta) < 0
  union all
  select 'entry without a source', item_id, warehouse_id, qty_delta from public.stock_ledger where company_id = p_company and ref_id is null and kind <> 'opening'
$$;

-- ------------------------------------------------------------ posting documents
-- Issue, return and transfer post as soon as they are confirmed. Adjustments and audits go through approval first (below).
create function private.inv_post_document(p_doc public.stock_documents) returns void
language plpgsql security definer set search_path = '' as $$
declare l record; o public.prod_orders; c public.prod_order_components; issued numeric; returned numeric; wasted numeric; left_qty numeric; r record; kind_out text; use_qty numeric;
begin
  if p_doc.prod_order_id is not null then
    select * into o from public.prod_orders where id = p_doc.prod_order_id for update;
    if o.status not in ('released', 'in_progress') then raise exception 'Material can be moved only for a released production order that is not finished.'; end if;
  end if;
  for l in select * from public.stock_document_lines where document_id = p_doc.id order by sort_order, created_at loop
    if p_doc.doc_type = 'issue' then
      if p_doc.prod_order_id is not null then
        select * into c from public.prod_order_components where order_id = o.id and item_id = l.item_id;
        if c.id is null then raise exception 'That material is not part of the production order.'; end if;
        select coalesce(sum(qty) filter (where kind = 'issue'), 0), coalesce(sum(qty) filter (where kind = 'return'), 0) into issued, returned from public.prod_material_movements where order_id = o.id and item_id = l.item_id;
        if issued - returned + l.qty > c.required_qty * 1.05 then raise exception 'That is more than 5%% above what the production order needs (%).', round(c.required_qty, 3); end if;
      end if;
      perform private.inv_post(p_doc.company_id, l.item_id, p_doc.warehouse_id, l.location_id, 'available', -l.qty, l.batch_no, case when p_doc.prod_order_id is not null then 'issue_production' else 'issue_other' end, 'stock_document', p_doc.id, p_doc.doc_date, l.note);
      if p_doc.prod_order_id is not null then
        perform set_config('p1d.skip_prod_ledger', '1', true);
        insert into public.prod_material_movements (company_id, order_id, item_id, unit_id, qty, kind, warehouse_id, note) values (o.company_id, o.id, l.item_id, c.unit_id, l.qty, 'issue', p_doc.warehouse_id, 'Stock issue ' || p_doc.code);
        perform set_config('p1d.skip_prod_ledger', '', true);
        left_qty := l.qty;
        for r in select id, qty - consumed_qty as open from public.stock_reservations where prod_order_id = o.id and item_id = l.item_id and status = 'active' order by created_at loop
          exit when left_qty <= 0;
          use_qty := least(left_qty, r.open);
          update public.stock_reservations set consumed_qty = consumed_qty + use_qty, status = case when consumed_qty + use_qty >= qty then 'consumed' else status end where id = r.id;
          left_qty := left_qty - use_qty;
        end loop;
      end if;
    elsif p_doc.doc_type = 'return' then
      if p_doc.prod_order_id is not null then
        select * into c from public.prod_order_components where order_id = o.id and item_id = l.item_id;
        if c.id is null then raise exception 'That material is not part of the production order.'; end if;
        select coalesce(sum(qty) filter (where kind = 'issue'), 0), coalesce(sum(qty) filter (where kind = 'return'), 0), coalesce(sum(qty) filter (where kind = 'scrap'), 0) into issued, returned, wasted from public.prod_material_movements where order_id = o.id and item_id = l.item_id;
        if l.qty > issued - returned - wasted then raise exception 'Only % is still with the production order.', round(issued - returned - wasted, 3); end if;
        perform set_config('p1d.skip_prod_ledger', '1', true);
        insert into public.prod_material_movements (company_id, order_id, item_id, unit_id, qty, kind, warehouse_id, note) values (o.company_id, o.id, l.item_id, c.unit_id, l.qty, 'return', p_doc.warehouse_id, 'Stock return ' || p_doc.code);
        perform set_config('p1d.skip_prod_ledger', '', true);
      end if;
      perform private.inv_post(p_doc.company_id, l.item_id, p_doc.warehouse_id, l.location_id, 'available', l.qty, l.batch_no, case when p_doc.prod_order_id is not null then 'return_production' else 'return_other' end, 'stock_document', p_doc.id, p_doc.doc_date, l.note);
    elsif p_doc.doc_type = 'transfer' then
      perform private.inv_post(p_doc.company_id, l.item_id, p_doc.warehouse_id, l.location_id, 'available', -l.qty, l.batch_no, 'transfer_out', 'stock_document', p_doc.id, p_doc.doc_date, l.note);
      perform private.inv_post(p_doc.company_id, l.item_id, p_doc.to_warehouse_id, l.to_location_id, 'available', l.qty, l.batch_no, 'transfer_in', 'stock_document', p_doc.id, p_doc.doc_date, l.note);
    else
      if l.qty <> 0 then
        perform private.inv_post(p_doc.company_id, l.item_id, p_doc.warehouse_id, l.location_id, 'available', l.qty, l.batch_no, case when p_doc.doc_type = 'audit' then 'audit_adjustment' else 'adjustment' end, 'stock_document', p_doc.id, p_doc.doc_date, coalesce(nullif(l.note, ''), p_doc.reason));
      end if;
    end if;
  end loop;
  update public.stock_documents set status = 'posted', posted_at = now() where id = p_doc.id;
  perform private.pur_log(p_doc.company_id, 'stock_document', p_doc.id, 'Posted to the stock ledger');
end $$;
revoke execute on function private.inv_post_document(public.stock_documents) from public, anon, authenticated;

create function public.inv_doc_post(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.stock_documents;
begin
  select * into d from public.stock_documents where id = p_id for update;
  if d.id is null or not private.authorize('inventory.manage', d.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if d.doc_type in ('adjustment', 'audit') then raise exception 'Adjustments and audits are submitted for approval.'; end if;
  if d.status <> 'draft' then raise exception 'Only a draft can be posted.'; end if;
  if not exists (select 1 from public.stock_document_lines where document_id = d.id) then raise exception 'Add at least one line.'; end if;
  perform private.inv_post_document(d);
end $$;

create function public.inv_doc_submit(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.stock_documents; a uuid;
begin
  select * into d from public.stock_documents where id = p_id for update;
  if d.id is null or not private.authorize('inventory.manage', d.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if d.doc_type not in ('adjustment', 'audit') then raise exception 'Only adjustments and audits need approval.'; end if;
  if d.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  if not exists (select 1 from public.stock_document_lines where document_id = d.id) then raise exception 'Add at least one line.'; end if;
  if btrim(d.reason) = '' then raise exception 'Give the reason.'; end if;
  if d.doc_type = 'audit' then
    if exists (select 1 from public.stock_document_lines where document_id = d.id and counted_qty is null) then raise exception 'Enter the counted quantity on every line.'; end if;
    update public.stock_document_lines set qty = counted_qty - coalesce(system_qty, 0) where document_id = d.id;
  end if;
  update public.stock_documents set status = 'pending_approval', submitted_at = now(), submitted_by = auth.uid() where id = d.id;
  perform private.pur_log(d.company_id, 'stock_document', d.id, 'Submitted for approval', d.reason);
  for a in select x from private.approvers(d.company_id, 'inventory.approve') x where x <> auth.uid() loop
    perform private.notify(a, d.company_id, 'Stock ' || d.doc_type || ' ' || d.code || ' needs approval', '/inventory/audits?id=' || d.id);
  end loop;
end $$;

create function public.inv_doc_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare d public.stock_documents;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into d from public.stock_documents where id = p_id for update;
  if d.id is null or not private.authorize('inventory.approve', d.company_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if d.status <> 'pending_approval' then raise exception 'Only a document waiting for approval can be decided.'; end if;
  if d.submitted_by = auth.uid() and exists (select 1 from private.approvers(d.company_id, 'inventory.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  update public.stock_documents set decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = d.id;
  if p_decision = 'approved' then
    perform private.inv_post_document(d);
    perform private.pur_log(d.company_id, 'stock_document', d.id, 'Approved', p_comment);
  else
    update public.stock_documents set status = 'draft' where id = d.id;
    perform private.pur_log(d.company_id, 'stock_document', d.id, 'Rejected, returned for correction', p_comment);
  end if;
  perform private.notify(d.submitted_by, d.company_id, initcap(p_decision) || ': stock ' || d.doc_type || ' ' || d.code, '/inventory/audits?id=' || d.id);
end $$;

create function public.inv_doc_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.stock_documents;
begin
  select * into d from public.stock_documents where id = p_id for update;
  if d.id is null or not private.authorize('inventory.manage', d.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if d.status not in ('draft', 'pending_approval') then raise exception 'A posted document cannot be cancelled. Make a reversing document instead.'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why.'; end if;
  update public.stock_documents set status = 'cancelled' where id = d.id;
  perform private.pur_log(d.company_id, 'stock_document', d.id, 'Cancelled', p_reason);
end $$;

-- A physical audit starts with a snapshot of the system quantity of every item in the warehouse.
create function public.inv_audit_start(p_warehouse uuid, p_reason text default 'Physical stock count') returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid; nid uuid;
begin
  select company_id into cid from public.warehouses where id = p_warehouse;
  if cid is null or not private.authorize('inventory.manage', cid) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  insert into public.stock_documents (company_id, doc_type, warehouse_id, reason, created_by) values (cid, 'audit', p_warehouse, coalesce(nullif(btrim(p_reason), ''), 'Physical stock count'), auth.uid()) returning id into nid;
  insert into public.stock_document_lines (company_id, document_id, item_id, qty, system_qty)
  select cid, nid, item_id, 0, sum(qty_delta) from public.stock_ledger where company_id = cid and warehouse_id = p_warehouse and bucket = 'available' group by item_id having sum(qty_delta) <> 0;
  perform private.pur_log(cid, 'stock_document', nid, 'Physical audit started');
  return nid;
end $$;

-- ------------------------------------------------------------ reservations
create function public.inv_reserve(p_item uuid, p_qty numeric, p_warehouse uuid, p_company uuid, p_purpose text default 'other', p_prod_order uuid default null, p_sales_order uuid default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare free numeric; nid uuid;
begin
  if not private.authorize('inventory.manage', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'Enter a quantity above zero.'; end if;
  select coalesce(sum(qty_delta) filter (where bucket = 'available'), 0) - coalesce((select sum(qty - consumed_qty) from public.stock_reservations r where r.company_id = p_company and r.item_id = p_item and r.status = 'active'
    and (p_warehouse is null or r.warehouse_id is null or r.warehouse_id = p_warehouse)), 0) into free
  from public.stock_ledger where company_id = p_company and item_id = p_item and (p_warehouse is null or warehouse_id = p_warehouse);
  if p_qty > free then raise exception 'Only % is free to reserve.', free; end if;
  insert into public.stock_reservations (company_id, item_id, warehouse_id, qty, purpose, prod_order_id, sales_order_id, note) values (p_company, p_item, p_warehouse, p_qty, p_purpose, p_prod_order, p_sales_order, coalesce(p_note, '')) returning id into nid;
  perform private.pur_log(p_company, 'reservation', nid, 'Reserved ' || p_qty, p_note);
  return nid;
end $$;

create function public.inv_release(p_id uuid, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.stock_reservations;
begin
  select * into r from public.stock_reservations where id = p_id for update;
  if r.id is null or not private.authorize('inventory.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'active' then raise exception 'This reservation is finished.'; end if;
  update public.stock_reservations set status = 'released', note = case when btrim(coalesce(p_note, '')) = '' then note else p_note end where id = r.id;
  perform private.pur_log(r.company_id, 'reservation', r.id, 'Reservation released', p_note);
end $$;

-- Reserve the remaining material need of a production order, as far as stock is free. Returns what could not be covered.
create function public.inv_reserve_for_order(p_order uuid) returns table (item_id uuid, required numeric, reserved_now numeric, short numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare o public.prod_orders; c record; need numeric; free numeric; take numeric;
begin
  select * into o from public.prod_orders where id = p_order for update;
  if o.id is null or not private.authorize('inventory.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('draft', 'released', 'in_progress') then raise exception 'This production order is finished.'; end if;
  for c in select * from public.prod_order_components where order_id = o.id loop
    select c.required_qty
      - coalesce((select sum(qty) filter (where kind = 'issue') - coalesce(sum(qty) filter (where kind = 'return'), 0) from public.prod_material_movements m where m.order_id = o.id and m.item_id = c.item_id), 0)
      - coalesce((select sum(qty - consumed_qty) from public.stock_reservations r where r.prod_order_id = o.id and r.item_id = c.item_id and r.status = 'active'), 0) into need;
    select coalesce(sum(qty_delta) filter (where bucket = 'available'), 0) - coalesce((select sum(qty - consumed_qty) from public.stock_reservations r where r.company_id = o.company_id and r.item_id = c.item_id and r.status = 'active'), 0) into free
    from public.stock_ledger where company_id = o.company_id and item_id = c.item_id and (o.warehouse_id is null or warehouse_id = o.warehouse_id);
    need := greatest(need, 0); take := greatest(least(need, free), 0);
    if take > 0 then
      insert into public.stock_reservations (company_id, item_id, warehouse_id, qty, purpose, prod_order_id, note) values (o.company_id, c.item_id, o.warehouse_id, take, 'production', o.id, 'Reserved for ' || coalesce(o.code, ''));
    end if;
    item_id := c.item_id; required := c.required_qty; reserved_now := take; short := need - take;
    return next;
  end loop;
  perform private.pur_log(o.company_id, 'reservation', o.id, 'Material reserved for production order ' || coalesce(o.code, ''));
end $$;

-- B (sales): can the stock cover a sales order? One row per product line.
create function public.inv_order_availability(p_sales_order uuid) returns table (item_id uuid, ordered numeric, available numeric, reserved numeric, free numeric, shortfall numeric)
language sql stable security definer set search_path = '' as $$
  select l.item_id, sum(l.quantity), coalesce(s.av, 0), coalesce(r.q, 0), coalesce(s.av, 0) - coalesce(r.q, 0), greatest(sum(l.quantity) - (coalesce(s.av, 0) - coalesce(r.q, 0)), 0)
  from public.sales_order_lines l join public.sales_orders o on o.id = l.order_id
  left join lateral (select sum(qty_delta) filter (where bucket = 'available') av from public.stock_ledger where company_id = o.company_id and item_id = l.item_id) s on true
  left join lateral (select sum(qty - consumed_qty) q from public.stock_reservations where company_id = o.company_id and item_id = l.item_id and status = 'active') r on true
  where l.order_id = p_sales_order and l.item_id is not null and private.authorize('inventory.read', o.company_id)
  group by l.item_id, s.av, r.q
$$;

-- ------------------------------------------------------------ Department C hooks: their material moves and finished-goods receipts reach the ledger automatically
create function private.inv_from_prod_movement() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('p1d.skip_prod_ledger', true) = '1' or new.kind not in ('issue', 'return') then return new; end if;
  if new.warehouse_id is null then
    perform private.pur_log(new.company_id, 'stock_document', new.id, 'Production material move not posted to stock: no warehouse', new.kind || ' ' || new.qty);
    return new;
  end if;
  perform private.inv_post(new.company_id, new.item_id, new.warehouse_id, null, 'available', case when new.kind = 'issue' then -new.qty else new.qty end, '',
    case when new.kind = 'issue' then 'issue_production' else 'return_production' end, 'prod_material_movement', new.id, new.moved_on, new.note);
  return new;
end $$;
create function private.inv_from_prod_output() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.warehouse_id is null then
    perform private.pur_log(new.company_id, 'stock_document', new.id, 'Finished goods not posted to stock: no warehouse', new.qty_good::text);
    return new;
  end if;
  perform private.inv_post(new.company_id, new.item_id, new.warehouse_id, null, 'available', new.qty_good, new.batch_no, 'production_receipt', 'prod_output', new.id, new.received_on, new.note);
  return new;
end $$;
revoke execute on function private.inv_from_prod_movement(), private.inv_from_prod_output() from public, anon, authenticated;
create trigger zz_stock_ledger after insert on public.prod_material_movements for each row execute function private.inv_from_prod_movement();
create trigger zz_stock_ledger after insert on public.prod_outputs for each row execute function private.inv_from_prod_output();

revoke execute on function public.inv_stock_summary(uuid), public.inv_item_availability(uuid), public.inv_valuation(uuid), public.inv_reconcile(uuid), public.inv_doc_post(uuid), public.inv_doc_submit(uuid),
  public.inv_doc_decide(uuid, text, text), public.inv_doc_cancel(uuid, text), public.inv_audit_start(uuid, text), public.inv_reserve(uuid, numeric, uuid, uuid, text, uuid, uuid, text),
  public.inv_release(uuid, text), public.inv_reserve_for_order(uuid), public.inv_order_availability(uuid) from public, anon;
grant execute on function public.inv_stock_summary(uuid), public.inv_item_availability(uuid), public.inv_valuation(uuid), public.inv_reconcile(uuid), public.inv_doc_post(uuid), public.inv_doc_submit(uuid),
  public.inv_doc_decide(uuid, text, text), public.inv_doc_cancel(uuid, text), public.inv_audit_start(uuid, text), public.inv_reserve(uuid, numeric, uuid, uuid, text, uuid, uuid, text),
  public.inv_release(uuid, text), public.inv_reserve_for_order(uuid), public.inv_order_availability(uuid) to authenticated;
commit;
