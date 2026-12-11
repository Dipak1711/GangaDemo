# Department D: items deliberately left for later

Reference list, to pick up after the build of all departments. Each entry says what exists now, what is missing, and a suggested way to do it. Unit conversion, which was on this list, is done (`p1_d_09`).

## 1. E-mail of RFQs and a vendor portal (not configured)

- **Now:** "Send to vendors" on an RFQ only changes its status to sent. Nothing is e-mailed. A purchase officer contacts the vendors outside the system and types the prices from their reply into the quotation.
- **Missing:** an e-mail service and a way for vendors to answer.
- **Suggested:** (a) a Supabase Edge Function that sends the RFQ as an e-mail with a PDF, through the company's mail service; (b) optionally a vendor portal or a one-time link where the vendor enters prices, which would need vendor login and its own row-security rules.
- **Needs a decision on:** which mail service, whose address it sends from, and whether vendors may log in. Not started; needs approval before any outside service is connected.

## 2. Stock cost: FIFO and landed cost

- **Now:** stock is valued at the weighted average cost of everything received at a cost (`inv_valuation`). Issues are not costed against particular receipts.
- **Missing:** FIFO (oldest cost issued first) and landed cost (freight, duty and handling added to the item cost).
- **Suggested:** add a cost per issue to `stock_ledger_values` (it is already a separate, restricted table) and a landed-cost document that spreads freight over the lines of a receipt. Agree the costing method with Finance (Department E) first, because they own the accounting.

## 3. Availability and issue per batch

- **Now:** batch numbers are recorded on receipts, issues and transfers and shown in bin and batch detail. Stock checks, reservations and issues work per item, warehouse and stock bucket, not per batch.
- **Missing:** reserving or issuing from a named batch; refusing an issue from an empty batch; expiry dates.
- **Suggested:** for items whose tracking is "batch", require a batch on every movement and check the balance per batch in `private.inv_post`. Department C's material moves carry no batch today, so their issues would need a batch choice or a first-in-first-out rule.

## 4. Serial-number tracking of purchased items

- **Now:** Department C tracks serial numbers of finished goods. Purchased items (machines, tools, vehicles) have no serial register.
- **Missing:** which serial came on which receipt, and where it went.
- **Suggested:** for items whose tracking is "serial", one serial per unit on the receipt line, and a small serial register (item, serial, receipt, current location and status) that issues and returns update. Likely shared with Assets and Maintenance (Department I).

## 5. Allowed-value lists replaced by Department B's migrations

- **Now:** `p1_b_06` and `p1_b_07` replace the allowed values of `documents.entity_type` and `dropdown_items.list_key` with fixed lists. Person 2's values survive only because Person 2 added repair steps (migrations 98, 99, 103) that run after mine. The live database is correct.
- **Risk:** on a new database, running Department B's migrations after Person 2's would drop their values.
- **Suggested:** rewrite those two statements in `p1_b_06` and `p1_b_07` to add values without removing others (using `private.prod_widen_check`, as Department D does), or keep the order fixed in the setup document. Changing applied migrations needs approval.

## Also noted

- Stock documents use the item's own unit; there is no per-line unit on issues and transfers.
- `block_negative_stock` is off so that Department C is not stopped by missing opening stock; switch it on after opening stock is entered.
- The screens type-check and build but have not been clicked through in a browser.
