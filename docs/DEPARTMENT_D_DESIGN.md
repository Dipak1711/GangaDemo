# Department D: Purchase, Supply Chain and Warehouse

Person 1. Migrations `supabase/migrations/p1_d_NN_*.sql` (run files `supabase/run_p1_d_NN.sql`). All nine are live. Screens are in `src/modules/purchase/`.

## Migrations, what each reuses and what it adds

| Migration | Reuses | Adds (and why) |
|---|---|---|
| p1_d_01 foundation | permissions, roles, app_settings, dropdown_items, documents (allowed lists widened with Person 2's `prod_widen_check`), vendors, items, warehouses | 21 permissions and the *Purchase Officer* role; 4 settings (`po_approval_limit`, `invoice_price_tolerance`, `invoice_qty_tolerance`, `block_negative_stock`); `purchase_events` (one append-only history for every D record, instead of a log table per record kind); `vendor_bank_accounts` (confidential, own permission); `vendor_items` (what each vendor supplies); `item_stock_settings` (reorder levels) |
| p1_d_02 requisitions, RFQ | items, units, currencies, vendors, departments, branches, prod_orders (C), sales_orders (B) | `purchase_requisitions` + lines, `rfqs` + lines, `vendor_quotations` + lines (one row per invited vendor; no separate vendor-list table); functions to submit, decide, send, receive, compare and award |
| p1_d_03 purchase orders | the above, `app_settings.po_approval_limit`, `private.approvers` | `purchase_orders` + lines; create from awarded quotation or directly from a requisition; approval above the limit; amendment with reason |
| p1_d_04 inventory | items, units, warehouses, storage_locations, prod_* (C), sales_orders (B) | `stock_ledger` (append-only, the only place stock changes), `stock_ledger_values` (cost, behind the valuation right), `stock_reservations`, `stock_documents` + lines (issue, return, transfer, adjustment and audit are one kind of document); balance view and stock functions; hooks on Department C's material moves and finished-goods receipts |
| p1_d_05 receipts, quality, logistics | purchase orders, the ledger, transporters, `quality.*` permissions (C) | `grns` + lines, `grn_inspections`, `inward_shipments`; posting a receipt, incoming inspection, quarantine release or rejection |
| p1_d_06 invoices, returns | orders, receipts, vendors, currencies, tolerances | `purchase_invoices` + lines (three-way match), `supplier_returns` + lines (returns, claims, replacements) |
| p1_d_07 planning, reports | all of the above | functions only: planning, requisitions from production and sales orders, dashboard counts, vendor performance, spend, movement summary, feeding Department A targets; 3 new data-source rows |
| p1_d_08 pages | `app_pages`, `page_permissions` | the Access control pages and one lookup for the receiving screen |
| p1_d_09 unit conversion | `unit_conversions`, `items.unit_id` | two helper functions; receipts, inspection, order progress, invoice matching and planning convert between the order unit and the item's own unit |

New tables: 25. No existing table was renamed, restructured or emptied. Existing objects changed in a purely additive way:
`app_settings` (4 columns), the allowed values of `documents.entity_type` and `dropdown_items.list_key` (values added, none removed), 4 `mgmt_data_sources` rows marked connected, and **two triggers on Department C tables** (`prod_material_movements`, `prod_outputs`) that write their stock to the ledger. Person 2 should know about those two triggers.

## Rules the database enforces

- Stock changes only through `private.inv_post`; the ledger is append-only; balances are a view over the ledger, so they cannot drift. Corrections are reversing entries (adjustment, audit, return).
- Three stock buckets: available, quarantine (received, waiting for inspection) and rejected. Receipts go to quarantine unless inspection is not required; inspection releases or rejects.
- Statuses change only through functions; content freezes after submission; the approver cannot be the submitter unless nobody else may approve.
- Purchase orders above `po_approval_limit` need approval; amendments reopen with a reason; over-receipt beyond the quantity tolerance is refused.
- Invoices: duplicate supplier invoice numbers are refused; lines are matched to the order and to goods that were received and passed inspection; a mismatch needs a reason and an approver to release.
- Production issues respect Department C's 5 percent over-issue rule.
- `block_negative_stock` is **off** so that Department C's shop floor is not stopped by empty stock records. Turn it on once opening stock is entered; the stock alerts page lists negative balances meanwhile.

## Security

Row security on every table. Confidential: vendor quotations and negotiated prices (`purchase.rfq.read`, `purchase.po.read`), supplier bank details (`vendor.bank.*`), invoices (`purchase.invoice.*`), stock cost and valuation (`inventory.valuation.read`, a separate table), vendor performance (`purchase.report.read`). The store keeper receives goods against an order without seeing its prices (`pur_po_open_lines`, `pur_receivable_orders`). Roles: Administrator all; Director reads and approves; Purchase Officer; Store Keeper; Accountant; Production Manager (requests and issues); QC Inspector (inspects); Sales Manager (availability).

## Integrations

- **B Sales:** `inv_order_availability` and the Availability page check a sales order against free stock; `pur_requisition_from_sales_order` raises a requisition for the shortfall (requisition keeps `sales_order_id`); reservations can be held for a sales order.
- **C Production:** material requirement of released orders feeds planning; `inv_reserve_for_order` reserves material; `pur_requisition_from_order` raises a requisition for the shortage; issues and returns post through Material issue (recorded in `prod_material_movements` for C) or directly from C's own screens (hook); finished goods received by C enter the ledger; incoming goods and quality are D's.
- **E Finance (prepared):** `purchase_orders`, `grns`, `purchase_invoices` (status `approved` = released for accounting and payment, `finance_ref` for E's reference), `supplier_returns` (credit notes), `stock_ledger_values` and `inv_valuation`. Finance owns the accounting entries and payments; D never posts them.
- **A Management:** `purchase_sync_targets` feeds `stores.stock_value`, `purchase.po_value`, `purchase.on_time_delivery`, `inventory.below_min_items` into approved goals of department D (or company-wide).
- **F, G, H, I, J (kept in mind):** documents of every record type (order, receipt, invoice, return, shipment, vendor); warranty and tender references are text fields elsewhere; assets and maintenance can read vendors, orders and receipts; no copies are kept.

## Demo data

`supabase/demo/05_purchase_warehouse.sql` (needs demo 01). `demo/clear_all.sql` removes every demo set.

## Units

Stock is held in the item's own unit. Requisitions, quotations, orders and receipts may use another unit that has a conversion under Master data, Unit conversions (a conversion saved either way round works). A line in a unit that cannot be converted is refused when it is saved. Stock documents (issue, return, transfer, adjustment, audit) use the item's own unit.

## Not done or needs attention

- Items still open are listed with their plans in `docs/DEPARTMENT_D_DEFERRED.md`.
- Stock cost is a weighted average of receipts at a cost; there is no FIFO layer or landed-cost allocation of freight.
- Batch is recorded and reported, but availability checks are per item, warehouse and stock bucket, not per batch.
- Serial-number tracking of purchased items is not built (finished goods are tracked by Department C).
- Not browser-tested: the screens type-check and build, and the database functions were tested on a local copy and the live tables read back.
