-- Department D (p1_d_01_purchase_foundation.sql). Run once.
begin;
-- Department D (Person 1), D0: Purchase, Supply Chain and Warehouse foundation.
-- Reuses: vendors, vendor_contacts, vendor_addresses, items, units, warehouses, storage_locations, documents, dropdown_items,
--         app_settings, roles/permissions, private.authorize / approvers / notify / next_code / touch / keep_fixed / audit.
-- Adds: permissions and a Purchase Officer role, four settings, one history table for all of Department D, supplier bank accounts
--       (restricted), a vendor-to-item catalogue, and reorder settings per item.

insert into public.permissions (key, description) values
  ('purchase.requisition.read', 'View purchase requisitions'),
  ('purchase.requisition.manage', 'Raise and edit purchase requisitions'),
  ('purchase.requisition.approve', 'Approve or reject purchase requisitions'),
  ('purchase.rfq.read', 'View RFQs, vendor quotations and comparisons (commercial prices)'),
  ('purchase.rfq.manage', 'Send RFQs, enter vendor quotations, select the vendor'),
  ('purchase.po.read', 'View purchase orders and negotiated prices'),
  ('purchase.po.manage', 'Create, amend and progress purchase orders'),
  ('purchase.po.approve', 'Approve or reject purchase orders above the approval limit'),
  ('purchase.grn.read', 'View goods receipts, inspections and inward shipments (no prices)'),
  ('purchase.receive', 'Receive goods, record inward shipments, supplier returns of rejected goods'),
  ('purchase.invoice.read', 'View supplier invoices and the three-way matching'),
  ('purchase.invoice.manage', 'Record supplier invoices and send matched ones to Finance'),
  ('purchase.return.read', 'View supplier returns and claims'),
  ('purchase.return.manage', 'Raise supplier returns, claims and replacements'),
  ('purchase.report.read', 'View procurement reports, vendor performance and analytics'),
  ('vendor.bank.read', 'View supplier bank details (confidential)'),
  ('vendor.bank.manage', 'Enter and change supplier bank details'),
  ('inventory.read', 'View stock, the stock ledger, reservations and alerts (no values)'),
  ('inventory.manage', 'Issue, return, transfer, reserve and count stock'),
  ('inventory.approve', 'Approve stock adjustments and audit results'),
  ('inventory.valuation.read', 'View stock valuation and purchase costs (confidential)')
on conflict (key) do nothing;

insert into public.roles (name, description)
select 'Purchase Officer', 'Raises requisitions, runs RFQs and purchase orders, follows up with suppliers'
where not exists (select 1 from public.roles where name = 'Purchase Officer');

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.key, 'company'::public.access_scope
from public.roles r
join (values
  -- Administrator: everything in Department D
  ('Administrator', 'purchase.requisition.read'), ('Administrator', 'purchase.requisition.manage'), ('Administrator', 'purchase.requisition.approve'),
  ('Administrator', 'purchase.rfq.read'), ('Administrator', 'purchase.rfq.manage'), ('Administrator', 'purchase.po.read'), ('Administrator', 'purchase.po.manage'), ('Administrator', 'purchase.po.approve'),
  ('Administrator', 'purchase.grn.read'), ('Administrator', 'purchase.receive'), ('Administrator', 'purchase.invoice.read'), ('Administrator', 'purchase.invoice.manage'),
  ('Administrator', 'purchase.return.read'), ('Administrator', 'purchase.return.manage'), ('Administrator', 'purchase.report.read'), ('Administrator', 'vendor.bank.read'), ('Administrator', 'vendor.bank.manage'),
  ('Administrator', 'inventory.read'), ('Administrator', 'inventory.manage'), ('Administrator', 'inventory.approve'), ('Administrator', 'inventory.valuation.read'),
  ('Administrator', 'vendors.read'), ('Administrator', 'vendors.manage'), ('Administrator', 'items.read'), ('Administrator', 'units.read'), ('Administrator', 'warehouses.read'), ('Administrator', 'warehouses.manage'),
  -- Director: read everything, approve
  ('Director', 'purchase.requisition.read'), ('Director', 'purchase.requisition.approve'), ('Director', 'purchase.rfq.read'), ('Director', 'purchase.po.read'), ('Director', 'purchase.po.approve'),
  ('Director', 'purchase.grn.read'), ('Director', 'purchase.invoice.read'), ('Director', 'purchase.return.read'), ('Director', 'purchase.report.read'),
  ('Director', 'inventory.read'), ('Director', 'inventory.approve'), ('Director', 'inventory.valuation.read'), ('Director', 'vendors.read'), ('Director', 'items.read'), ('Director', 'units.read'),
  -- Purchase Officer
  ('Purchase Officer', 'purchase.requisition.read'), ('Purchase Officer', 'purchase.requisition.manage'), ('Purchase Officer', 'purchase.rfq.read'), ('Purchase Officer', 'purchase.rfq.manage'),
  ('Purchase Officer', 'purchase.po.read'), ('Purchase Officer', 'purchase.po.manage'), ('Purchase Officer', 'purchase.grn.read'), ('Purchase Officer', 'purchase.invoice.read'),
  ('Purchase Officer', 'purchase.return.read'), ('Purchase Officer', 'purchase.return.manage'), ('Purchase Officer', 'purchase.report.read'),
  ('Purchase Officer', 'inventory.read'), ('Purchase Officer', 'vendors.read'), ('Purchase Officer', 'vendors.manage'), ('Purchase Officer', 'items.read'), ('Purchase Officer', 'units.read'),
  ('Purchase Officer', 'document.read'), ('Purchase Officer', 'document.upload'),
  -- Store Keeper
  ('Store Keeper', 'purchase.requisition.read'), ('Store Keeper', 'purchase.requisition.manage'), ('Store Keeper', 'purchase.grn.read'), ('Store Keeper', 'purchase.receive'),
  ('Store Keeper', 'purchase.return.read'), ('Store Keeper', 'inventory.read'), ('Store Keeper', 'inventory.manage'), ('Store Keeper', 'quality.read'),
  ('Store Keeper', 'vendors.read'), ('Store Keeper', 'items.read'), ('Store Keeper', 'units.read'), ('Store Keeper', 'warehouses.read'), ('Store Keeper', 'warehouses.manage'),
  -- Accountant
  ('Accountant', 'purchase.po.read'), ('Accountant', 'purchase.grn.read'), ('Accountant', 'purchase.invoice.read'), ('Accountant', 'purchase.invoice.manage'), ('Accountant', 'purchase.return.read'),
  ('Accountant', 'purchase.report.read'), ('Accountant', 'vendor.bank.read'), ('Accountant', 'vendor.bank.manage'), ('Accountant', 'inventory.read'), ('Accountant', 'inventory.valuation.read'),
  ('Accountant', 'vendors.read'), ('Accountant', 'items.read'), ('Accountant', 'units.read'),
  -- Production Manager: asks for material, issues it
  ('Production Manager', 'purchase.requisition.read'), ('Production Manager', 'purchase.requisition.manage'), ('Production Manager', 'inventory.read'), ('Production Manager', 'inventory.manage'),
  ('Production Manager', 'purchase.grn.read'), ('Production Manager', 'vendors.read'),
  -- QC Inspector: incoming inspection works on goods receipts
  ('QC Inspector', 'purchase.grn.read'), ('QC Inspector', 'inventory.read'), ('QC Inspector', 'vendors.read'),
  -- Sales Manager: availability of material for orders
  ('Sales Manager', 'inventory.read'), ('Sales Manager', 'purchase.requisition.read'), ('Sales Manager', 'purchase.requisition.manage')
) as g (role_name, key) on g.role_name = r.name
on conflict (role_id, permission_key) do nothing;

-- ------------------------------------------------------------ settings (one row for the whole ERP, changed by a System Administrator)
alter table public.app_settings add column po_approval_limit numeric(14, 2) not null default 100000 check (po_approval_limit >= 0);
alter table public.app_settings add column invoice_price_tolerance numeric(5, 2) not null default 2 check (invoice_price_tolerance between 0 and 100);
alter table public.app_settings add column invoice_qty_tolerance numeric(5, 2) not null default 2 check (invoice_qty_tolerance between 0 and 100);
alter table public.app_settings add column block_negative_stock boolean not null default false;

-- ------------------------------------------------------------ allowed values added to shared lists (the helper keeps every existing value)
select private.prod_widen_check('public.dropdown_items', 'list_key', array['requirementTypes', 'returnReasons']);
select private.prod_widen_check('public.documents', 'entity_type', array['purchase_order', 'grn', 'purchase_invoice', 'supplier_return', 'requisition', 'inward_shipment']);
insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select l.list_key, t.label, t.ord, false
from (values
  ('requirementTypes', array['Raw material', 'Components', 'Packing material', 'Stationery', 'Machinery', 'Vehicle', 'Spare parts', 'Tools', 'IT equipment', 'Consumables', 'Service', 'Other']),
  ('returnReasons', array['Damaged in transit', 'Quality below specification', 'Wrong item', 'Excess quantity', 'Late delivery', 'Price mismatch'])
) as l (list_key, labels)
cross join lateral unnest(l.labels) with ordinality as t (label, ord)
on conflict do nothing;

-- ------------------------------------------------------------ one history for every Department D record
create table public.purchase_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  entity_type text not null check (entity_type in ('requisition', 'rfq', 'quotation', 'purchase_order', 'grn', 'invoice', 'supplier_return', 'shipment', 'stock_document', 'reservation', 'vendor')),
  entity_id uuid not null,
  subject text not null check (btrim(subject) <> ''),
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index on public.purchase_events (entity_type, entity_id, created_at desc);
create trigger zz_append_only before update or delete on public.purchase_events for each row execute function private.strategy_append_only();
alter table public.purchase_events enable row level security;
revoke all on public.purchase_events from anon, authenticated;
grant select on public.purchase_events to authenticated;
-- Whoever may open the record may read its history: the permission that matches the record's kind.
create policy read on public.purchase_events for select to authenticated using (
  case entity_type
    when 'requisition' then private.authorize('purchase.requisition.read', company_id)
    when 'rfq' then private.authorize('purchase.rfq.read', company_id)
    when 'quotation' then private.authorize('purchase.rfq.read', company_id)
    when 'purchase_order' then private.authorize('purchase.po.read', company_id)
    when 'grn' then private.authorize('purchase.grn.read', company_id)
    when 'shipment' then private.authorize('purchase.grn.read', company_id)
    when 'invoice' then private.authorize('purchase.invoice.read', company_id)
    when 'supplier_return' then private.authorize('purchase.return.read', company_id)
    when 'stock_document' then private.authorize('inventory.read', company_id)
    when 'reservation' then private.authorize('inventory.read', company_id)
    else private.has_anywhere('vendors.read') end);
create function private.pur_log(p_company uuid, p_type text, p_id uuid, p_subject text, p_notes text default '') returns void
language sql security definer set search_path = '' as $$
  insert into public.purchase_events (company_id, entity_type, entity_id, subject, notes) values (p_company, p_type, p_id, p_subject, coalesce(p_notes, ''))
$$;
revoke execute on function private.pur_log(uuid, text, uuid, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ supplier bank details (confidential, own permission)
create table public.vendor_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  account_name text not null check (btrim(account_name) <> ''),
  bank_name text not null check (btrim(bank_name) <> ''),
  account_no text not null check (btrim(account_no) <> ''),
  ifsc text not null default '',
  branch text not null default '',
  is_primary boolean not null default false,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);
create unique index on public.vendor_bank_accounts (vendor_id) where is_primary and status = 'active';
create index on public.vendor_bank_accounts (vendor_id);
create trigger touch before insert or update on public.vendor_bank_accounts for each row execute function private.touch();
create trigger keep_fixed before update on public.vendor_bank_accounts for each row execute function private.keep_fixed('vendor_id');
alter table public.vendor_bank_accounts enable row level security;
revoke all on public.vendor_bank_accounts from anon, authenticated;
grant select, insert, update on public.vendor_bank_accounts to authenticated;
create policy read on public.vendor_bank_accounts for select to authenticated using (private.has_anywhere('vendor.bank.read') or private.has_anywhere('vendor.bank.manage'));
create policy add on public.vendor_bank_accounts for insert to authenticated with check (private.has_anywhere('vendor.bank.manage'));
create policy change on public.vendor_bank_accounts for update to authenticated using (private.has_anywhere('vendor.bank.manage')) with check (private.has_anywhere('vendor.bank.manage'));
create trigger audit after insert or update or delete on public.vendor_bank_accounts for each row execute function private.audit();

-- ------------------------------------------------------------ what each supplier can supply (catalogue; prices come from quotations and orders, not stored here)
create table public.vendor_items (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  item_id uuid not null references public.items (id),
  vendor_item_code text not null default '',
  lead_time_days int check (lead_time_days is null or lead_time_days >= 0),
  min_order_qty numeric(14, 3) check (min_order_qty is null or min_order_qty > 0),
  is_preferred boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (vendor_id, item_id)
);
create index on public.vendor_items (item_id);
create trigger touch before insert or update on public.vendor_items for each row execute function private.touch();
create trigger keep_fixed before update on public.vendor_items for each row execute function private.keep_fixed('vendor_id', 'item_id');
alter table public.vendor_items enable row level security;
revoke all on public.vendor_items from anon, authenticated;
grant select, insert, update, delete on public.vendor_items to authenticated;
create policy read on public.vendor_items for select to authenticated using (private.has_anywhere('vendors.read'));
create policy add on public.vendor_items for insert to authenticated with check (private.has_anywhere('vendors.manage'));
create policy change on public.vendor_items for update to authenticated using (private.has_anywhere('vendors.manage')) with check (private.has_anywhere('vendors.manage'));
create policy remove on public.vendor_items for delete to authenticated using (private.has_anywhere('vendors.manage'));
create trigger audit after insert or update or delete on public.vendor_items for each row execute function private.audit();

-- ------------------------------------------------------------ reorder levels per item (and per warehouse when a warehouse is given)
create table public.item_stock_settings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  item_id uuid not null references public.items (id),
  warehouse_id uuid,
  min_qty numeric(14, 3) not null default 0 check (min_qty >= 0),
  reorder_qty numeric(14, 3) not null default 0 check (reorder_qty >= 0),
  max_qty numeric(14, 3) check (max_qty is null or max_qty >= 0),
  lead_time_days int check (lead_time_days is null or lead_time_days >= 0),
  preferred_vendor_id uuid references public.vendors (id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (max_qty is null or max_qty >= min_qty),
  foreign key (warehouse_id) references public.warehouses (id)
);
create unique index on public.item_stock_settings (company_id, item_id, coalesce(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid));
create trigger touch before insert or update on public.item_stock_settings for each row execute function private.touch();
create trigger keep_fixed before update on public.item_stock_settings for each row execute function private.keep_fixed('company_id', 'item_id', 'warehouse_id');
alter table public.item_stock_settings enable row level security;
revoke all on public.item_stock_settings from anon, authenticated;
grant select, insert, update, delete on public.item_stock_settings to authenticated;
create policy read on public.item_stock_settings for select to authenticated using (private.authorize('inventory.read', company_id));
create policy add on public.item_stock_settings for insert to authenticated with check (private.authorize('inventory.manage', company_id));
create policy change on public.item_stock_settings for update to authenticated using (private.authorize('inventory.manage', company_id)) with check (private.authorize('inventory.manage', company_id));
create policy remove on public.item_stock_settings for delete to authenticated using (private.authorize('inventory.manage', company_id));
create trigger audit after insert or update or delete on public.item_stock_settings for each row execute function private.audit();
commit;
