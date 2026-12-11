-- Department D (p1_d_03_purchase_orders.sql). Run once.
begin;
-- Department D (Person 1), D5: purchase orders (from an awarded quotation, from a requisition for direct purchase, or typed in).
-- Reuses: vendors, items, units, currencies, warehouses, requisitions and quotations (p1_d_02), app_settings.po_approval_limit, purchase_events, private.approvers.
-- Adds: purchase_orders(+lines) and the functions that submit, approve, issue, amend, close and cancel them.

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  vendor_id uuid not null references public.vendors (id),
  requisition_id uuid,
  rfq_id uuid,
  quotation_id uuid,
  branch_id uuid,
  warehouse_id uuid references public.warehouses (id),
  currency_id uuid not null references public.currencies (id),
  exchange_rate numeric(14, 6) not null default 1 check (exchange_rate > 0),
  order_date date not null default current_date,
  delivery_date date,
  payment_terms text not null default '',
  delivery_terms text not null default '',
  terms text not null default '',
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'issued', 'amending', 'partially_received', 'received', 'closed', 'cancelled')),
  amendment_no int not null default 0,
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  issued_at timestamptz,
  close_reason text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (delivery_date is null or delivery_date >= order_date),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (requisition_id, company_id) references public.purchase_requisitions (id, company_id),
  foreign key (rfq_id, company_id) references public.rfqs (id, company_id),
  foreign key (quotation_id, company_id) references public.vendor_quotations (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);
create index on public.purchase_orders (company_id, status);
create index on public.purchase_orders (vendor_id);
create index on public.purchase_orders (requisition_id) where requisition_id is not null;

create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  po_id uuid not null,
  sort_order int not null default 0,
  requisition_line_id uuid,
  item_id uuid references public.items (id),
  description text not null default '',
  qty numeric(14, 3) not null default 1 check (qty > 0),
  unit_id uuid references public.units (id),
  unit_price numeric(14, 2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  tax_percent numeric(5, 2) not null default 0 check (tax_percent between 0 and 100),
  delivery_date date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  unique (id, company_id),
  foreign key (po_id, company_id) references public.purchase_orders (id, company_id),
  foreign key (requisition_line_id, company_id) references public.purchase_requisition_lines (id, company_id)
);
create index on public.purchase_order_lines (po_id);
create index on public.purchase_order_lines (requisition_line_id) where requisition_line_id is not null;
create index on public.purchase_order_lines (item_id) where item_id is not null;

-- ------------------------------------------------------------ helpers, guards, codes
create function private.po_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.purchase_orders where id = p_id $$;
revoke execute on function private.po_status(uuid) from public, anon;
grant execute on function private.po_status(uuid) to authenticated;

create function private.on_po_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin new.code := private.next_code('po:' || new.company_id, 'PO-', 4); return new; end $$;
revoke execute on function private.on_po_code() from public;
grant execute on function private.on_po_code() to authenticated;

create function private.po_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and exists (select 1 from public.vendors v where v.id = new.vendor_id and v.status <> 'active') then raise exception 'The vendor is not active.'; end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status not in ('draft', 'amending') then
    raise exception 'A purchase order that has been submitted cannot be edited. Start an amendment first.';
  end if;
  return new;
end $$;
create function private.po_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare pid uuid := case when tg_op = 'DELETE' then old.po_id else new.po_id end;
begin
  if current_user = 'authenticated' and private.po_status(pid) not in ('draft', 'amending') then
    raise exception 'A purchase order that has been submitted cannot be edited. Start an amendment first.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.po_guard(), private.po_line_guard() from public;
grant execute on function private.po_guard(), private.po_line_guard() to authenticated;

create trigger aa_code before insert on public.purchase_orders for each row execute function private.on_po_code();
create trigger touch before insert or update on public.purchase_orders for each row execute function private.touch();
create trigger touch before insert or update on public.purchase_order_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.purchase_orders for each row execute function private.keep_fixed('company_id', 'code', 'vendor_id', 'requisition_id', 'rfq_id', 'quotation_id');
create trigger keep_fixed before update on public.purchase_order_lines for each row execute function private.keep_fixed('company_id', 'po_id');
create trigger zz_guard before insert or update on public.purchase_orders for each row execute function private.po_guard();
create trigger zz_guard before insert or update or delete on public.purchase_order_lines for each row execute function private.po_line_guard();
create trigger audit after insert or update or delete on public.purchase_orders for each row execute function private.audit();
create trigger audit after insert or update or delete on public.purchase_order_lines for each row execute function private.audit();

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;
revoke all on public.purchase_orders, public.purchase_order_lines from anon, authenticated;
grant select on public.purchase_orders to authenticated;
grant insert (company_id, vendor_id, requisition_id, branch_id, warehouse_id, currency_id, exchange_rate, order_date, delivery_date, payment_terms, delivery_terms, terms) on public.purchase_orders to authenticated;
grant update (branch_id, warehouse_id, currency_id, exchange_rate, order_date, delivery_date, payment_terms, delivery_terms, terms) on public.purchase_orders to authenticated;
create policy read on public.purchase_orders for select to authenticated using (private.authorize('purchase.po.read', company_id) or private.authorize('purchase.po.manage', company_id) or private.authorize('purchase.po.approve', company_id));
create policy add on public.purchase_orders for insert to authenticated with check (private.authorize('purchase.po.manage', company_id));
create policy change on public.purchase_orders for update to authenticated using (private.authorize('purchase.po.manage', company_id)) with check (private.authorize('purchase.po.manage', company_id));
grant select, delete on public.purchase_order_lines to authenticated;
grant insert (company_id, po_id, sort_order, requisition_line_id, item_id, description, qty, unit_id, unit_price, discount_percent, tax_percent, delivery_date) on public.purchase_order_lines to authenticated;
grant update (sort_order, item_id, description, qty, unit_id, unit_price, discount_percent, tax_percent, delivery_date) on public.purchase_order_lines to authenticated;
create policy read on public.purchase_order_lines for select to authenticated using (private.authorize('purchase.po.read', company_id) or private.authorize('purchase.po.manage', company_id) or private.authorize('purchase.po.approve', company_id));
create policy add on public.purchase_order_lines for insert to authenticated with check (private.authorize('purchase.po.manage', company_id));
create policy change on public.purchase_order_lines for update to authenticated using (private.authorize('purchase.po.manage', company_id)) with check (private.authorize('purchase.po.manage', company_id));
create policy remove on public.purchase_order_lines for delete to authenticated using (private.authorize('purchase.po.manage', company_id));

-- ------------------------------------------------------------ requisition progress: ordered quantity against requested quantity
create function private.pr_progress(p_requisition uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions; asked numeric; ordered numeric; nxt text;
begin
  select * into r from public.purchase_requisitions where id = p_requisition for update;
  if r.id is null or r.status not in ('approved', 'partially_ordered', 'ordered') then return; end if;
  select coalesce(sum(qty), 0) into asked from public.purchase_requisition_lines where requisition_id = r.id;
  select coalesce(sum(least(pl.qty, rl.qty)), 0) into ordered
  from public.purchase_requisition_lines rl
  left join lateral (select sum(l.qty) qty from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id where l.requisition_line_id = rl.id and o.status <> 'cancelled') pl on true
  where rl.requisition_id = r.id and pl.qty is not null;
  nxt := case when ordered = 0 then 'approved' when ordered >= asked then 'ordered' else 'partially_ordered' end;
  if nxt <> r.status then
    update public.purchase_requisitions set status = nxt where id = r.id;
    perform private.pur_log(r.company_id, 'requisition', r.id, 'Requisition ' || replace(nxt, '_', ' '));
  end if;
end $$;
revoke execute on function private.pr_progress(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ creating orders
-- From the awarded quotation: copies the vendor, currency, terms, and the priced lines.
create function public.pur_po_from_quotation(p_rfq uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.rfqs; q public.vendor_quotations; nid uuid; rbranch uuid;
begin
  select * into r from public.rfqs where id = p_rfq;
  if r.id is null or not private.authorize('purchase.po.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'awarded' or r.selected_quotation_id is null then raise exception 'Award the RFQ to a vendor first.'; end if;
  if exists (select 1 from public.purchase_orders where quotation_id = r.selected_quotation_id and status <> 'cancelled') then raise exception 'A purchase order already exists for this quotation.'; end if;
  select * into q from public.vendor_quotations where id = r.selected_quotation_id;
  if r.requisition_id is not null then select branch_id into rbranch from public.purchase_requisitions where id = r.requisition_id; end if;
  insert into public.purchase_orders (company_id, vendor_id, requisition_id, rfq_id, quotation_id, branch_id, currency_id, exchange_rate, payment_terms, delivery_terms, delivery_date, created_by)
  values (r.company_id, q.vendor_id, r.requisition_id, r.id, q.id, rbranch, q.currency_id, q.exchange_rate, q.payment_terms, q.delivery_terms,
    case when q.delivery_days is not null then current_date + q.delivery_days end, auth.uid()) returning id into nid;
  insert into public.purchase_order_lines (company_id, po_id, sort_order, requisition_line_id, item_id, description, qty, unit_id, unit_price, discount_percent, tax_percent, delivery_date)
  select r.company_id, nid, rl.sort_order, rl.requisition_line_id, rl.item_id, rl.description, coalesce(l.qty_offered, rl.qty), rl.unit_id, l.unit_price, l.discount_percent, l.tax_percent,
    case when l.lead_time_days is not null then current_date + l.lead_time_days end
  from public.vendor_quotation_lines l join public.rfq_lines rl on rl.id = l.rfq_line_id where l.quotation_id = q.id;
  perform private.pur_log(r.company_id, 'purchase_order', nid, 'Created from the awarded quotation ' || q.code);
  perform private.pur_log(r.company_id, 'rfq', r.id, 'Purchase order created');
  return nid;
end $$;

-- Direct purchase from an approved requisition (no RFQ): the prices are entered on the draft.
create function public.pur_po_from_requisition(p_requisition uuid, p_vendor uuid, p_currency uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions; nid uuid;
begin
  select * into r from public.purchase_requisitions where id = p_requisition;
  if r.id is null or not private.authorize('purchase.po.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status not in ('approved', 'partially_ordered') then raise exception 'Only an approved requisition can be ordered.'; end if;
  if not r.direct_purchase then raise exception 'This requisition is marked for RFQ. Use an RFQ, or mark it as a direct purchase.'; end if;
  insert into public.purchase_orders (company_id, vendor_id, requisition_id, branch_id, currency_id, created_by) values (r.company_id, p_vendor, r.id, r.branch_id, p_currency, auth.uid()) returning id into nid;
  insert into public.purchase_order_lines (company_id, po_id, sort_order, requisition_line_id, item_id, description, qty, unit_id, delivery_date)
  select l.company_id, nid, l.sort_order, l.id, l.item_id, l.description, l.qty, l.unit_id, l.required_by from public.purchase_requisition_lines l where l.requisition_id = r.id;
  perform private.pur_log(r.company_id, 'purchase_order', nid, 'Direct purchase from ' || r.code);
  perform private.pur_log(r.company_id, 'requisition', r.id, 'Direct purchase order created');
  return nid;
end $$;

-- Quantity received against an order (replaced by the real calculation when goods receipts arrive, p1_d_05).
create function private.po_received_qty(p_po uuid) returns numeric language sql stable security definer set search_path = '' as $$ select 0::numeric $$;
revoke execute on function private.po_received_qty(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ approval, issue, amendment, closing
-- Total in the company currency, calculated from the lines.
create function private.po_total(p_po uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select round(coalesce(sum(l.qty * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)), 0) * (select exchange_rate from public.purchase_orders where id = p_po), 2)
  from public.purchase_order_lines l where l.po_id = p_po
$$;
revoke execute on function private.po_total(uuid) from public, anon, authenticated;

create function public.pur_po_submit(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders; lim numeric; tot numeric; nxt text; a uuid; v public.vendors;
begin
  select * into o from public.purchase_orders where id = p_id for update;
  if o.id is null or not private.authorize('purchase.po.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('draft', 'amending') then raise exception 'Only a draft or an order being amended can be submitted.'; end if;
  if not exists (select 1 from public.purchase_order_lines where po_id = o.id) then raise exception 'Add at least one line.'; end if;
  if exists (select 1 from public.purchase_order_lines where po_id = o.id and unit_price = 0) then raise exception 'Every line needs a price.'; end if;
  select * into v from public.vendors where id = o.vendor_id;
  if v.qualification <> 'approved' then raise exception 'The vendor must be approved before an order is placed.'; end if;
  select po_approval_limit into lim from public.app_settings;
  tot := private.po_total(o.id);
  nxt := case when tot > coalesce(lim, 100000) then 'pending_approval' else 'approved' end;
  update public.purchase_orders set status = nxt, submitted_at = now(), submitted_by = auth.uid(),
    decided_at = case when nxt = 'approved' then now() end, decided_by = case when nxt = 'approved' then auth.uid() end,
    decision_comment = case when nxt = 'approved' then 'Within the approval limit' end where id = o.id;
  perform private.pur_log(o.company_id, 'purchase_order', o.id, case when nxt = 'approved' then 'Approved (within the limit)' else 'Submitted for approval' end);
  if nxt = 'pending_approval' then
    for a in select x from private.approvers(o.company_id, 'purchase.po.approve') x where x <> auth.uid() loop
      perform private.notify(a, o.company_id, 'Purchase order ' || o.code || ' needs approval', '/purchase/orders?id=' || o.id);
    end loop;
  end if;
  perform private.pr_progress(o.requisition_id);
  return nxt;
end $$;

create function public.pur_po_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into o from public.purchase_orders where id = p_id for update;
  if o.id is null or not private.authorize('purchase.po.approve', o.company_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if o.status <> 'pending_approval' then raise exception 'Only an order waiting for approval can be decided.'; end if;
  if o.submitted_by = auth.uid() and exists (select 1 from private.approvers(o.company_id, 'purchase.po.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  update public.purchase_orders set status = case when p_decision = 'approved' then 'approved' when amendment_no > 0 then 'amending' else 'draft' end,
    decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = o.id;
  perform private.pur_log(o.company_id, 'purchase_order', o.id, case when p_decision = 'approved' then 'Order approved' else 'Order rejected, returned for changes' end, p_comment);
  perform private.notify(o.submitted_by, o.company_id, initcap(p_decision) || ': purchase order ' || o.code, '/purchase/orders?id=' || o.id);
end $$;

-- Issue to the vendor (the order becomes binding). Received goods move it on to partially received / received (p1_d_05).
create function public.pur_po_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders; allowed text[];
begin
  select * into o from public.purchase_orders where id = p_id for update;
  if o.id is null or not private.authorize('purchase.po.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  allowed := case o.status when 'draft' then array['cancelled'] when 'pending_approval' then array['cancelled'] when 'amending' then array['cancelled'] when 'approved' then array['issued', 'cancelled']
    when 'issued' then array['closed', 'cancelled'] when 'partially_received' then array['closed'] when 'received' then array['closed'] else array[]::text[] end;
  if not (p_status = any (allowed)) then raise exception 'A purchase order cannot move from % to %.', replace(o.status, '_', ' '), replace(p_status, '_', ' '); end if;
  if p_status in ('cancelled', 'closed') and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  if p_status = 'cancelled' and private.po_received_qty(o.id) > 0 then raise exception 'Goods have been received against this order. Close it instead.'; end if;
  update public.purchase_orders set status = p_status, issued_at = case when p_status = 'issued' then now() else issued_at end, close_reason = case when p_status in ('closed', 'cancelled') then p_note else close_reason end where id = o.id;
  perform private.pur_log(o.company_id, 'purchase_order', o.id, 'Order ' || replace(p_status, '_', ' '), p_note);
  perform private.pr_progress(o.requisition_id);
end $$;

create function public.pur_po_amend(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why the order is being amended.'; end if;
  select * into o from public.purchase_orders where id = p_id for update;
  if o.id is null or not private.authorize('purchase.po.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('approved', 'issued', 'partially_received') then raise exception 'Only an approved or issued order can be amended.'; end if;
  update public.purchase_orders set status = 'amending', amendment_no = amendment_no + 1 where id = o.id;
  perform private.pur_log(o.company_id, 'purchase_order', o.id, 'Amendment ' || (o.amendment_no + 1) || ' started', p_reason);
end $$;

create function public.pur_po_totals(p_company uuid) returns table (po_id uuid, subtotal numeric, tax numeric, total numeric, line_count bigint)
language sql stable set search_path = '' as $$
  select l.po_id,
    round(sum(l.qty * l.unit_price * (1 - l.discount_percent / 100)) * o.exchange_rate, 2),
    round(sum(l.qty * l.unit_price * (1 - l.discount_percent / 100) * l.tax_percent / 100) * o.exchange_rate, 2),
    round(sum(l.qty * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)) * o.exchange_rate, 2), count(*)
  from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id where l.company_id = p_company group by l.po_id, o.exchange_rate
$$;

revoke execute on function public.pur_po_from_quotation(uuid), public.pur_po_from_requisition(uuid, uuid, uuid), public.pur_po_submit(uuid), public.pur_po_decide(uuid, text, text),
  public.pur_po_set_status(uuid, text, text), public.pur_po_amend(uuid, text), public.pur_po_totals(uuid) from public, anon;
grant execute on function public.pur_po_from_quotation(uuid), public.pur_po_from_requisition(uuid, uuid, uuid), public.pur_po_submit(uuid), public.pur_po_decide(uuid, text, text),
  public.pur_po_set_status(uuid, text, text), public.pur_po_amend(uuid, text), public.pur_po_totals(uuid) to authenticated;
commit;
