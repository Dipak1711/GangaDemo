-- Department D (p1_d_08_pages_receiving_lookup.sql). Run once.
begin;
-- Department D (Person 1): the Access control pages for Department D, and one lookup for the receiving screen.
-- Reuses app_pages / page_permissions (same registration as Departments A and B). Adds no tables.

-- Orders that can be received against, without prices (the store keeper has no right to see order prices).
create function public.pur_receivable_orders(p_company uuid)
returns table (po_id uuid, code text, vendor_id uuid, delivery_date date, status text, pending_lines bigint)
language sql stable security definer set search_path = '' as $$
  select o.id, o.code, o.vendor_id, o.delivery_date, o.status,
    (select count(*) from public.purchase_order_lines l where l.po_id = o.id and l.qty - private.po_line_received(l.id) > 0)
  from public.purchase_orders o
  where o.company_id = p_company and o.status in ('approved', 'issued', 'partially_received') and private.authorize('purchase.receive', p_company)
  order by o.delivery_date nulls last, o.code
$$;
revoke execute on function public.pur_receivable_orders(uuid) from public, anon;
grant execute on function public.pur_receivable_orders(uuid) to authenticated;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('purchase-dashboard', 'Purchase and Warehouse', 'Purchase dashboard', 200, null),
  ('purchase-vendors', 'Purchase and Warehouse', 'Vendors and performance', 201, 'vendors.read'),
  ('purchase-requisitions', 'Purchase and Warehouse', 'Requisitions and planning', 202, 'purchase.requisition.read'),
  ('purchase-rfq', 'Purchase and Warehouse', 'RFQ and quotations', 203, 'purchase.rfq.read'),
  ('purchase-orders', 'Purchase and Warehouse', 'Purchase orders and approvals', 204, 'purchase.po.read'),
  ('purchase-receiving', 'Purchase and Warehouse', 'Receiving and quality', 205, 'purchase.grn.read'),
  ('purchase-invoices', 'Purchase and Warehouse', 'Invoices and returns', 206, 'purchase.invoice.read'),
  ('inventory-stock', 'Purchase and Warehouse', 'Inventory and warehouses', 210, 'inventory.read'),
  ('inventory-operations', 'Purchase and Warehouse', 'Stock operations', 211, 'inventory.read'),
  ('purchase-reports', 'Purchase and Warehouse', 'Procurement reports', 212, 'purchase.report.read')
on conflict (key) do nothing;
insert into public.page_permissions (page_key, permission_key) values
  ('purchase-vendors', 'vendors.read'), ('purchase-vendors', 'vendors.manage'), ('purchase-vendors', 'vendor.bank.read'), ('purchase-vendors', 'vendor.bank.manage'),
  ('purchase-requisitions', 'purchase.requisition.read'), ('purchase-requisitions', 'purchase.requisition.manage'), ('purchase-requisitions', 'purchase.requisition.approve'),
  ('purchase-rfq', 'purchase.rfq.read'), ('purchase-rfq', 'purchase.rfq.manage'),
  ('purchase-orders', 'purchase.po.read'), ('purchase-orders', 'purchase.po.manage'), ('purchase-orders', 'purchase.po.approve'),
  ('purchase-receiving', 'purchase.grn.read'), ('purchase-receiving', 'purchase.receive'), ('purchase-receiving', 'quality.manage'),
  ('purchase-invoices', 'purchase.invoice.read'), ('purchase-invoices', 'purchase.invoice.manage'), ('purchase-invoices', 'purchase.return.read'), ('purchase-invoices', 'purchase.return.manage'),
  ('inventory-stock', 'inventory.read'), ('inventory-stock', 'inventory.valuation.read'),
  ('inventory-operations', 'inventory.read'), ('inventory-operations', 'inventory.manage'), ('inventory-operations', 'inventory.approve'),
  ('purchase-reports', 'purchase.report.read')
on conflict do nothing;
commit;
