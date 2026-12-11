-- Department D (p1_d_06_invoices_returns.sql). Run once.
begin;
-- Department D (Person 1), D13, D14: supplier invoice coordination with three-way matching, and supplier returns, claims and replacements.
-- Reuses: purchase orders and lines (p1_d_03), goods receipts and inspections (p1_d_05), the stock ledger (p1_d_04), vendors, currencies, transporters,
--         app_settings tolerances, returnReasons list, purchase_events.
-- Finance (Department E) owns accounting entries and payments: an invoice is only checked here and then released to Finance (status approved).
-- Adds: purchase_invoices(+lines), supplier_returns(+lines) and their functions.

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, 'purchase.return.manage', 'company'::public.access_scope from public.roles r where r.name = 'Store Keeper' on conflict do nothing;

-- ------------------------------------------------------------ supplier invoices
create table public.purchase_invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  vendor_id uuid not null references public.vendors (id),
  po_id uuid,
  invoice_no text not null check (btrim(invoice_no) <> ''),
  invoice_date date not null default current_date,
  due_date date,
  currency_id uuid not null references public.currencies (id),
  exchange_rate numeric(14, 6) not null default 1 check (exchange_rate > 0),
  subtotal numeric(16, 2) not null default 0 check (subtotal >= 0),
  tax_amount numeric(16, 2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(16, 2) not null default 0 check (total_amount >= 0),
  status text not null default 'received' check (status in ('received', 'matched', 'mismatch', 'approved', 'held', 'cancelled')),
  hold_reason text not null default '',
  override_reason text not null default '',
  released_at timestamptz,
  released_by uuid,
  finance_ref text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (due_date is null or due_date >= invoice_date),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (po_id, company_id) references public.purchase_orders (id, company_id)
);
-- The same supplier invoice number is never entered twice (a cancelled one does not count).
create unique index on public.purchase_invoices (company_id, vendor_id, lower(invoice_no)) where status <> 'cancelled';
create index on public.purchase_invoices (company_id, status);
create index on public.purchase_invoices (po_id) where po_id is not null;

create table public.purchase_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  invoice_id uuid not null,
  po_line_id uuid,
  description text not null default '',
  qty numeric(14, 3) not null check (qty > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  tax_percent numeric(5, 2) not null default 0 check (tax_percent between 0 and 100),
  match_result text not null default 'pending' check (match_result in ('pending', 'ok', 'price_variance', 'qty_exceeds_received', 'no_receipt', 'not_on_order')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (invoice_id, company_id) references public.purchase_invoices (id, company_id),
  foreign key (po_line_id, company_id) references public.purchase_order_lines (id, company_id)
);
create index on public.purchase_invoice_lines (invoice_id);
create index on public.purchase_invoice_lines (po_line_id) where po_line_id is not null;

-- ------------------------------------------------------------ supplier returns and claims
create table public.supplier_returns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  vendor_id uuid not null references public.vendors (id),
  po_id uuid,
  grn_id uuid,
  warehouse_id uuid not null,
  kind text not null default 'return' check (kind in ('return', 'claim')),
  reason text not null default '',
  expected_resolution text not null default 'replacement' check (expected_resolution in ('replacement', 'credit_note', 'refund')),
  expected_replacement_date date,
  transporter_id uuid references public.transporters (id),
  lr_no text not null default '',
  claim_amount numeric(16, 2) check (claim_amount is null or claim_amount >= 0),
  credit_note_no text not null default '',
  credit_amount numeric(16, 2) check (credit_amount is null or credit_amount >= 0),
  replacement_grn_id uuid,
  status text not null default 'draft' check (status in ('draft', 'sent', 'resolved', 'closed', 'cancelled')),
  sent_at timestamptz,
  resolved_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (po_id, company_id) references public.purchase_orders (id, company_id),
  foreign key (grn_id, company_id) references public.grns (id, company_id),
  foreign key (replacement_grn_id, company_id) references public.grns (id, company_id),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);
create index on public.supplier_returns (company_id, status);
create index on public.supplier_returns (vendor_id);

create table public.supplier_return_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  return_id uuid not null,
  grn_line_id uuid,
  item_id uuid references public.items (id),
  description text not null default '',
  qty numeric(14, 3) not null check (qty > 0),
  from_bucket text not null default 'rejected' check (from_bucket in ('rejected', 'available')),
  location_id uuid references public.storage_locations (id),
  batch_no text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  foreign key (return_id, company_id) references public.supplier_returns (id, company_id),
  foreign key (grn_line_id, company_id) references public.grn_lines (id, company_id)
);
create index on public.supplier_return_lines (return_id);

-- ------------------------------------------------------------ codes and guards
create function private.on_inv_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.code := case tg_table_name when 'purchase_invoices' then private.next_code('pinv:' || new.company_id, 'PI-', 4) else private.next_code('sret:' || new.company_id, 'SR-', 4) end;
  return new;
end $$;
revoke execute on function private.on_inv_code() from public;
grant execute on function private.on_inv_code() to authenticated;

create function private.pinv_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.purchase_invoices where id = p_id $$;
create function private.sret_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.supplier_returns where id = p_id $$;
revoke execute on function private.pinv_status(uuid), private.sret_status(uuid) from public, anon;
grant execute on function private.pinv_status(uuid), private.sret_status(uuid) to authenticated;

create function private.pinv_reset(p_id uuid) returns void language sql security definer set search_path = '' as $$ update public.purchase_invoices set status = 'received' where id = p_id and status in ('matched', 'mismatch') $$;
revoke execute on function private.pinv_reset(uuid) from public, anon;
grant execute on function private.pinv_reset(uuid) to authenticated;

create function private.pinv_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and exists (select 1 from public.vendors v where v.id = new.vendor_id and v.status = 'blocked') then raise exception 'The vendor is blocked.'; end if;
  if new.po_id is not null and private.po_vendor(new.po_id) is distinct from new.vendor_id then raise exception 'The order belongs to a different vendor.'; end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' then
    if old.status in ('approved', 'cancelled') then raise exception 'This invoice has been released or cancelled and cannot be changed.'; end if;
    if old.status in ('matched', 'mismatch') and (new.subtotal, new.tax_amount, new.total_amount, new.po_id) is distinct from (old.subtotal, old.tax_amount, old.total_amount, old.po_id) then
      new.status := 'received';
    end if;
  end if;
  return new;
end $$;
create function private.pinv_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare iid uuid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end; st text := private.pinv_status(iid);
begin
  if current_user = 'authenticated' then
    if st in ('approved', 'cancelled') then raise exception 'This invoice has been released or cancelled and cannot be changed.'; end if;
    if tg_op <> 'DELETE' then new.match_result := 'pending'; end if;
    if st in ('matched', 'mismatch') then perform private.pinv_reset(iid); end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create function private.sret_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status not in ('draft', 'sent') then raise exception 'This return is closed and cannot be changed.'; end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status = 'sent' and (new.warehouse_id, new.vendor_id, new.kind) is distinct from (old.warehouse_id, old.vendor_id, old.kind) then raise exception 'The goods have already left. Only the follow-up details can change.'; end if;
  return new;
end $$;
create function private.sret_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare rid uuid := case when tg_op = 'DELETE' then old.return_id else new.return_id end;
begin
  if current_user = 'authenticated' and private.sret_status(rid) <> 'draft' then raise exception 'The goods have already left. The lines cannot change.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.pinv_guard(), private.pinv_line_guard(), private.sret_guard(), private.sret_line_guard() from public;
grant execute on function private.pinv_guard(), private.pinv_line_guard(), private.sret_guard(), private.sret_line_guard() to authenticated;

create trigger aa_code before insert on public.purchase_invoices for each row execute function private.on_inv_code();
create trigger aa_code before insert on public.supplier_returns for each row execute function private.on_inv_code();
create trigger touch before insert or update on public.purchase_invoices for each row execute function private.touch();
create trigger touch before insert or update on public.purchase_invoice_lines for each row execute function private.touch();
create trigger touch before insert or update on public.supplier_returns for each row execute function private.touch();
create trigger touch before insert or update on public.supplier_return_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.purchase_invoices for each row execute function private.keep_fixed('company_id', 'code', 'vendor_id');
create trigger keep_fixed before update on public.purchase_invoice_lines for each row execute function private.keep_fixed('company_id', 'invoice_id');
create trigger keep_fixed before update on public.supplier_returns for each row execute function private.keep_fixed('company_id', 'code', 'vendor_id');
create trigger keep_fixed before update on public.supplier_return_lines for each row execute function private.keep_fixed('company_id', 'return_id');
create trigger zz_guard before insert or update on public.purchase_invoices for each row execute function private.pinv_guard();
create trigger zz_guard before insert or update or delete on public.purchase_invoice_lines for each row execute function private.pinv_line_guard();
create trigger zz_guard before insert or update on public.supplier_returns for each row execute function private.sret_guard();
create trigger zz_guard before insert or update or delete on public.supplier_return_lines for each row execute function private.sret_line_guard();
create trigger audit after insert or update or delete on public.purchase_invoices for each row execute function private.audit();
create trigger audit after insert or update or delete on public.supplier_returns for each row execute function private.audit();

-- ------------------------------------------------------------ access
alter table public.purchase_invoices enable row level security;
alter table public.purchase_invoice_lines enable row level security;
alter table public.supplier_returns enable row level security;
alter table public.supplier_return_lines enable row level security;
revoke all on public.purchase_invoices, public.purchase_invoice_lines, public.supplier_returns, public.supplier_return_lines from anon, authenticated;
grant select on public.purchase_invoices, public.supplier_returns to authenticated;
create policy read on public.purchase_invoices for select to authenticated using (private.authorize('purchase.invoice.read', company_id) or private.authorize('purchase.invoice.manage', company_id));
grant insert (company_id, vendor_id, po_id, invoice_no, invoice_date, due_date, currency_id, exchange_rate, subtotal, tax_amount, total_amount, notes) on public.purchase_invoices to authenticated;
grant update (po_id, invoice_no, invoice_date, due_date, currency_id, exchange_rate, subtotal, tax_amount, total_amount, notes) on public.purchase_invoices to authenticated;
create policy add on public.purchase_invoices for insert to authenticated with check (private.authorize('purchase.invoice.manage', company_id));
create policy change on public.purchase_invoices for update to authenticated using (private.authorize('purchase.invoice.manage', company_id)) with check (private.authorize('purchase.invoice.manage', company_id));
grant select, delete on public.purchase_invoice_lines to authenticated;
grant insert (company_id, invoice_id, po_line_id, description, qty, unit_price, tax_percent) on public.purchase_invoice_lines to authenticated;
grant update (po_line_id, description, qty, unit_price, tax_percent) on public.purchase_invoice_lines to authenticated;
create policy read on public.purchase_invoice_lines for select to authenticated using (private.authorize('purchase.invoice.read', company_id) or private.authorize('purchase.invoice.manage', company_id));
create policy add on public.purchase_invoice_lines for insert to authenticated with check (private.authorize('purchase.invoice.manage', company_id));
create policy change on public.purchase_invoice_lines for update to authenticated using (private.authorize('purchase.invoice.manage', company_id)) with check (private.authorize('purchase.invoice.manage', company_id));
create policy remove on public.purchase_invoice_lines for delete to authenticated using (private.authorize('purchase.invoice.manage', company_id));

create policy read on public.supplier_returns for select to authenticated using (private.authorize('purchase.return.read', company_id) or private.authorize('purchase.return.manage', company_id));
grant insert (company_id, vendor_id, po_id, grn_id, warehouse_id, kind, reason, expected_resolution, expected_replacement_date, transporter_id, lr_no, claim_amount, notes) on public.supplier_returns to authenticated;
grant update (po_id, grn_id, warehouse_id, reason, expected_resolution, expected_replacement_date, transporter_id, lr_no, claim_amount, notes) on public.supplier_returns to authenticated;
create policy add on public.supplier_returns for insert to authenticated with check (private.authorize('purchase.return.manage', company_id));
create policy change on public.supplier_returns for update to authenticated using (private.authorize('purchase.return.manage', company_id)) with check (private.authorize('purchase.return.manage', company_id));
grant select, delete on public.supplier_return_lines to authenticated;
grant insert (company_id, return_id, grn_line_id, item_id, description, qty, from_bucket, location_id, batch_no) on public.supplier_return_lines to authenticated;
grant update (item_id, description, qty, from_bucket, location_id, batch_no) on public.supplier_return_lines to authenticated;
create policy read on public.supplier_return_lines for select to authenticated using (private.authorize('purchase.return.read', company_id) or private.authorize('purchase.return.manage', company_id));
create policy add on public.supplier_return_lines for insert to authenticated with check (private.authorize('purchase.return.manage', company_id));
create policy change on public.supplier_return_lines for update to authenticated using (private.authorize('purchase.return.manage', company_id)) with check (private.authorize('purchase.return.manage', company_id));
create policy remove on public.supplier_return_lines for delete to authenticated using (private.authorize('purchase.return.manage', company_id));

-- ------------------------------------------------------------ three-way matching: order against receipt against invoice
-- Quantity that may be invoiced for an order line: received and passed inspection (goods still waiting for inspection are not counted).
create function private.po_line_billable(p_line uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case l.qc_status when 'not_required' then l.qty_received when 'pending' then 0 when 'rejected' then 0 else l.qty_accepted end), 0)
  from public.grn_lines l join public.grns g on g.id = l.grn_id where l.po_line_id = p_line and g.status = 'posted'
$$;
revoke execute on function private.po_line_billable(uuid) from public, anon, authenticated;

create function public.pur_invoice_match(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare i public.purchase_invoices; l record; ptol numeric; qtol numeric; po_price numeric; billable numeric; before numeric; res text; bad int := 0; sub numeric; tax numeric; nxt text; hdr_gap numeric;
begin
  select * into i from public.purchase_invoices where id = p_id for update;
  if i.id is null or not private.authorize('purchase.invoice.manage', i.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if i.status not in ('received', 'matched', 'mismatch', 'held') then raise exception 'This invoice cannot be matched now.'; end if;
  if not exists (select 1 from public.purchase_invoice_lines where invoice_id = i.id) then raise exception 'Enter the invoice lines first.'; end if;
  select invoice_price_tolerance, invoice_qty_tolerance into ptol, qtol from public.app_settings;
  for l in select * from public.purchase_invoice_lines where invoice_id = i.id loop
    if l.po_line_id is null then res := 'not_on_order';
    else
      select round(unit_price * (1 - discount_percent / 100), 2) into po_price from public.purchase_order_lines where id = l.po_line_id;
      billable := private.po_line_billable(l.po_line_id);
      select coalesce(sum(x.qty), 0) into before from public.purchase_invoice_lines x join public.purchase_invoices pi on pi.id = x.invoice_id
        where x.po_line_id = l.po_line_id and x.invoice_id <> i.id and pi.status not in ('cancelled');
      res := case when billable = 0 then 'no_receipt'
                  when before + l.qty > billable * (1 + coalesce(qtol, 0) / 100) then 'qty_exceeds_received'
                  when po_price > 0 and abs(l.unit_price - po_price) > po_price * coalesce(ptol, 0) / 100 then 'price_variance'
                  else 'ok' end;
    end if;
    update public.purchase_invoice_lines set match_result = res where id = l.id;
    if res <> 'ok' then bad := bad + 1; end if;
  end loop;
  select coalesce(sum(qty * unit_price), 0), coalesce(sum(qty * unit_price * tax_percent / 100), 0) into sub, tax from public.purchase_invoice_lines where invoice_id = i.id;
  hdr_gap := abs(i.total_amount - (sub + tax));
  if hdr_gap > greatest(1, i.total_amount * coalesce(ptol, 0) / 100) then bad := bad + 1; end if;
  nxt := case when bad = 0 then 'matched' else 'mismatch' end;
  update public.purchase_invoices set status = nxt where id = i.id;
  perform private.pur_log(i.company_id, 'invoice', i.id, case when bad = 0 then 'Three-way match passed' else 'Three-way match found ' || bad || ' difference(s)' end);
  return nxt;
end $$;

-- Release to Finance. A mismatch needs a reason and an approver (the same right that approves purchase orders).
create function public.pur_invoice_release(p_id uuid, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare i public.purchase_invoices;
begin
  select * into i from public.purchase_invoices where id = p_id for update;
  if i.id is null or not private.authorize('purchase.invoice.manage', i.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if i.status = 'matched' then
    update public.purchase_invoices set status = 'approved', released_at = now(), released_by = auth.uid() where id = i.id;
  elsif i.status = 'mismatch' then
    if btrim(coalesce(p_reason, '')) = '' then raise exception 'The invoice does not match. Give the reason it is accepted.'; end if;
    if not private.authorize('purchase.po.approve', i.company_id) then raise exception 'Only an approver can release an invoice that does not match.' using errcode = '42501'; end if;
    update public.purchase_invoices set status = 'approved', released_at = now(), released_by = auth.uid(), override_reason = p_reason where id = i.id;
  else raise exception 'Match the invoice first.'; end if;
  perform private.pur_log(i.company_id, 'invoice', i.id, 'Released to Finance', p_reason);
end $$;

create function public.pur_invoice_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare i public.purchase_invoices;
begin
  select * into i from public.purchase_invoices where id = p_id for update;
  if i.id is null or not private.authorize('purchase.invoice.manage', i.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if btrim(coalesce(p_note, '')) = '' and p_status in ('held', 'cancelled') then raise exception 'Say why.'; end if;
  if p_status = 'held' and i.status in ('received', 'matched', 'mismatch') then
    update public.purchase_invoices set status = 'held', hold_reason = p_note where id = i.id;
  elsif p_status = 'received' and i.status = 'held' then
    update public.purchase_invoices set status = 'received', hold_reason = '' where id = i.id;
  elsif p_status = 'cancelled' and i.status in ('received', 'matched', 'mismatch', 'held') then
    update public.purchase_invoices set status = 'cancelled' where id = i.id;
  else raise exception 'An invoice cannot move from % to %.', i.status, p_status; end if;
  perform private.pur_log(i.company_id, 'invoice', i.id, 'Invoice ' || p_status, p_note);
end $$;

-- Draft invoice lines from what has been received and not yet invoiced (prices as ordered, for the clerk to correct to the supplier's invoice).
create function public.pur_invoice_from_po(p_po uuid, p_invoice_no text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.purchase_orders; nid uuid;
begin
  select * into o from public.purchase_orders where id = p_po;
  if o.id is null or not private.authorize('purchase.invoice.manage', o.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  insert into public.purchase_invoices (company_id, vendor_id, po_id, invoice_no, currency_id, exchange_rate, created_by) values (o.company_id, o.vendor_id, o.id, p_invoice_no, o.currency_id, o.exchange_rate, auth.uid()) returning id into nid;
  insert into public.purchase_invoice_lines (company_id, invoice_id, po_line_id, description, qty, unit_price, tax_percent)
  select l.company_id, nid, l.id, coalesce(nullif(l.description, ''), (select name from public.items where id = l.item_id)), x.open, round(l.unit_price * (1 - l.discount_percent / 100), 2), l.tax_percent
  from public.purchase_order_lines l,
    lateral (select private.po_line_billable(l.id) - coalesce((select sum(il.qty) from public.purchase_invoice_lines il join public.purchase_invoices pi on pi.id = il.invoice_id where il.po_line_id = l.id and pi.status <> 'cancelled' and pi.id <> nid), 0) as open) x
  where l.po_id = o.id and x.open > 0;
  perform private.pur_log(o.company_id, 'invoice', nid, 'Invoice entered against ' || o.code);
  return nid;
end $$;

-- ------------------------------------------------------------ supplier returns and claims
create function public.pur_return_from_grn(p_grn uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.grns; nid uuid;
begin
  select * into g from public.grns where id = p_grn;
  if g.id is null or not (private.authorize('purchase.return.manage', g.company_id) or private.authorize('purchase.receive', g.company_id)) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if not exists (select 1 from public.grn_lines where grn_id = g.id and qty_rejected > 0) then raise exception 'Nothing was rejected on this receipt.'; end if;
  insert into public.supplier_returns (company_id, vendor_id, po_id, grn_id, warehouse_id, kind, reason, created_by)
  values (g.company_id, g.vendor_id, g.po_id, g.id, g.warehouse_id, 'return', coalesce((select min(rejection_reason) from public.grn_inspections i join public.grn_lines l on l.id = i.grn_line_id where l.grn_id = g.id and i.qty_rejected > 0), 'Quality below specification'), auth.uid()) returning id into nid;
  insert into public.supplier_return_lines (company_id, return_id, grn_line_id, item_id, description, qty, from_bucket, location_id, batch_no)
  select l.company_id, nid, l.id, l.item_id, l.description, l.qty_rejected, 'rejected', l.location_id, l.batch_no from public.grn_lines l where l.grn_id = g.id and l.qty_rejected > 0;
  perform private.pur_log(g.company_id, 'supplier_return', nid, 'Return raised from ' || g.code);
  return nid;
end $$;

-- Goods leave: the stock is taken out of the ledger. A claim (money only) has no goods.
create function public.pur_return_send(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.supplier_returns; l record;
begin
  select * into r from public.supplier_returns where id = p_id for update;
  if r.id is null or not (private.authorize('purchase.return.manage', r.company_id) or private.authorize('purchase.receive', r.company_id)) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft can be sent.'; end if;
  if r.kind = 'return' then
    if not exists (select 1 from public.supplier_return_lines where return_id = r.id) then raise exception 'Add the goods being returned.'; end if;
    for l in select * from public.supplier_return_lines where return_id = r.id loop
      if l.item_id is not null then
        perform private.inv_post(r.company_id, l.item_id, r.warehouse_id, l.location_id, l.from_bucket, -l.qty, l.batch_no, 'supplier_return', 'supplier_return', r.id, current_date, r.reason);
      end if;
    end loop;
  else
    if coalesce(r.claim_amount, 0) <= 0 then raise exception 'Enter the amount claimed.'; end if;
  end if;
  update public.supplier_returns set status = 'sent', sent_at = now() where id = r.id;
  perform private.pur_log(r.company_id, 'supplier_return', r.id, case when r.kind = 'return' then 'Goods sent back to the supplier' else 'Claim sent to the supplier' end, r.reason);
end $$;

-- Resolved by a replacement receipt, a credit note or a refund.
create function public.pur_return_resolve(p_id uuid, p_resolution text, p_credit_note_no text default '', p_credit_amount numeric default null, p_replacement_grn uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.supplier_returns;
begin
  select * into r from public.supplier_returns where id = p_id for update;
  if r.id is null or not private.authorize('purchase.return.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'sent' then raise exception 'Only a return that has been sent can be resolved.'; end if;
  if p_resolution = 'replacement' then
    if p_replacement_grn is null or not exists (select 1 from public.grns g where g.id = p_replacement_grn and g.vendor_id = r.vendor_id and g.status = 'posted') then raise exception 'Choose the posted goods receipt of the replacement.'; end if;
  elsif p_resolution in ('credit_note', 'refund') then
    if coalesce(p_credit_amount, 0) <= 0 or (p_resolution = 'credit_note' and btrim(coalesce(p_credit_note_no, '')) = '') then raise exception 'Enter the credit note number and the amount.'; end if;
  else raise exception 'Choose replacement, credit note or refund.'; end if;
  update public.supplier_returns set status = 'resolved', resolved_at = now(), expected_resolution = p_resolution, credit_note_no = coalesce(p_credit_note_no, ''), credit_amount = p_credit_amount, replacement_grn_id = p_replacement_grn where id = r.id;
  perform private.pur_log(r.company_id, 'supplier_return', r.id, 'Resolved by ' || replace(p_resolution, '_', ' '));
end $$;

create function public.pur_return_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.supplier_returns;
begin
  select * into r from public.supplier_returns where id = p_id for update;
  if r.id is null or not private.authorize('purchase.return.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if p_status = 'closed' and r.status = 'resolved' then update public.supplier_returns set status = 'closed' where id = r.id;
  elsif p_status = 'cancelled' and r.status = 'draft' then
    if btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
    update public.supplier_returns set status = 'cancelled' where id = r.id;
  else raise exception 'A return cannot move from % to %.', r.status, p_status; end if;
  perform private.pur_log(r.company_id, 'supplier_return', r.id, 'Return ' || p_status, p_note);
end $$;

-- Rejected goods that are scrapped instead of returned: written off the rejected bucket, with an approver.
create function public.pur_scrap_rejected(p_item uuid, p_warehouse uuid, p_qty numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  select company_id into cid from public.warehouses where id = p_warehouse;
  if cid is null or not private.authorize('inventory.approve', cid) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if coalesce(p_qty, 0) <= 0 or btrim(coalesce(p_reason, '')) = '' then raise exception 'Enter the quantity and the reason.'; end if;
  perform private.inv_post(cid, p_item, p_warehouse, null, 'rejected', -p_qty, '', 'rejected_disposal', 'scrap', gen_random_uuid(), current_date, p_reason);
  perform private.pur_log(cid, 'stock_document', p_item, 'Rejected goods scrapped: ' || p_qty, p_reason);
end $$;

revoke execute on function public.pur_invoice_match(uuid), public.pur_invoice_release(uuid, text), public.pur_invoice_set_status(uuid, text, text), public.pur_invoice_from_po(uuid, text),
  public.pur_return_from_grn(uuid), public.pur_return_send(uuid), public.pur_return_resolve(uuid, text, text, numeric, uuid), public.pur_return_set_status(uuid, text, text), public.pur_scrap_rejected(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.pur_invoice_match(uuid), public.pur_invoice_release(uuid, text), public.pur_invoice_set_status(uuid, text, text), public.pur_invoice_from_po(uuid, text),
  public.pur_return_from_grn(uuid), public.pur_return_send(uuid), public.pur_return_resolve(uuid, text, text, numeric, uuid), public.pur_return_set_status(uuid, text, text), public.pur_scrap_rejected(uuid, uuid, numeric, text) to authenticated;
commit;
