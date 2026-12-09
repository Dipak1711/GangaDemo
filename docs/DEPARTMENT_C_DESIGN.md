# Department C: Engineering, Design & Production — design for review

**Status:** Proposed. Nothing is built. No code, migration or database object has been changed. Implementation starts only after the decisions in section 10 are answered.

Contents: 1 What was inspected · 2 Starting point · 3 Module structure and navigation · 4 Data design (reused and new) · 5 Changes to shared tables · 6 Workflows and rules · 7 Permissions and sensitive data · 8 Integration with other departments · 9 Build order and verification · 10 Decisions needed

---

## 1. What was inspected

Read from `origin/main` (not the local `person-2` branch, which is behind): `docs/` (security design, Department A plan, foundation design), migrations 01 to 88, `src/erp/*`, `src/modules/management/*`, `Ganga_ERP_Requirements_Document.md`.

| Area | What exists | Consequence for C |
|---|---|---|
| Stack | React 19, TypeScript, Vite, Tailwind 4, Supabase | Same stack, no new libraries |
| Departments | Department C already exists as a standard row (`private.add_standard_departments`) | Reference it, do not create it |
| Shared masters | `items` (types: product, raw_material, packing_material, consumable; tracking none/batch/serial), `item_categories`, `units`, `unit_conversions`, `warehouses`, `storage_locations`, `customers`, `employees`, `departments`, `branches` | All reused, nothing copied |
| Platform services | `documents` + `document_versions` (confidential flag, access events), `tasks`, `notifications` (`private.notify`), `audit_log` (`private.audit`), codes (`private.next_code`), workflows engine | Reused |
| Approvals | A3 to A10 use one pattern: status changes only inside SQL functions, `mgmt_approval_events` history, `private.mgmt_approvers`, approver differs from submitter, frozen after approval, revision = copy | C follows the same pattern |
| Security | `roles`, `permissions`, `role_permissions` (scope own/department/branch/company), `private.authorize`, `app_pages` + `page_permissions` (Hidden/Read/Write grid), RLS on every table, sensitive-field design (`costs_margins` S2 is already earmarked for C and H) | C registers its pages and keys; costs are protected |
| Navigation | `Sidebar` (collapsible groups) plus `SectionTabs` (tabs per entry), module code in `src/modules/<area>/<topic>/{pages.tsx,service.ts,rules.ts,types.ts}` | C copies this layout |
| Gaps in the database | **No** BOM, production, stock/inventory or sales-order tables. Sales (B) screens still use browser storage (`src/erp/local.ts`) | See section 8: C must not wait for them, and must not fake them |
| Old requirements | Old site had "Final Design" (placeholder), "Bill of Material" (finished product, component, qty), "Work Order / Job Work", "Production Entry", "Production Report". Regular Production menu only | C is a much larger scope than the old site; the old screens are the minimum |

---

## 2. Starting point

- `person-2` is **16 commits behind** `origin/main` and can fast-forward with no conflict (the merge base is the current `person-2` head). Main holds migrations 53 to 88 and the new sidebar and module layout. C depends on several of them (`mgmt_approval_events`, `private.mgmt_approvers`, `app_pages`, `page_permissions`, `set_role_page_access`).
- Your notes say the development Supabase project has 01 to 52 applied. C needs **53 to 88 applied too**. This must be confirmed before any C migration is run.

---

## 3. Module structure and navigation

One sidebar group, **Engineering & Production**, using the navigation in the brief: seven entries, each opening a tab strip.

| Sidebar entry | Tabs | Page keys |
|---|---|---|
| Engineering & Products | Product Management · Product Specifications | `eng-products`, `eng-specs` |
| Drawings & Design | Drawings · Revisions & Approvals | `eng-drawings`, `eng-approval` |
| Bill of Materials | BOM Management · BOM Revisions | `bom`, `bom-revisions` |
| Production Planning | Production Schedule · Production Orders | `prod-schedule`, `prod-orders` |
| Production Operations | Job Cards · Material Consumption · Work-in-Progress | `job-cards`, `material-issue`, `wip` |
| Quality Control | Inspections · Rejections & Rework | `quality`, `rework` |
| Finished Goods & Costing | Production Completion · Cost Summaries | `finished-goods`, `costing` |

No separate dashboard entry: summary cards sit on Production Schedule and Cost Summaries, and C feeds Department A's dashboard through data sources (S5). Approval actions appear on BOM Revisions and Revisions & Approvals.

Pages follow the existing pattern: a list with filters and a detail panel (`?id=`), history panel for approvals, actions shown only when the user's permission and the record's status allow them.

Code: `src/modules/production/{specs,drawings,bom,planning,shopfloor,quality,costing,dashboard}/`. Routes and sidebar entries are added to `ErpApp.tsx` in the same style as the Management group.

---

## 4. Data design

### 4.1 Existing tables that are reused (no change)

`items`, `item_categories`, `units`, `unit_conversions`, `warehouses`, `storage_locations`, `customers`, `employees`, `departments`, `branches`, `documents`, `document_versions`, `document_access_events`, `tasks`, `notifications`, `audit_log`, `roles`, `permissions`, `role_permissions`, `app_pages`, `page_permissions`, `mgmt_approval_events`, `mgmt_data_sources`, and the functions `private.authorize`, `private.next_code`, `private.audit`, `private.touch`, `private.keep_fixed`, `private.notify`, `private.mgmt_approvers`, `private.strategy_event`, `private.strategy_append_only`.

**Not reused on purpose:** `dropdown_items` (its `list_key` is restricted by a check constraint to three lists, so C uses check constraints and small lookup columns instead); the Foundation workflow engine (A's plan keeps function-based approval for the same reason as A3).

### 4.2 New tables (18, all with `company_id`, composite `(id, company_id)` foreign keys, RLS, audit trigger)

**Engineering**

| Table | Purpose | Key columns |
|---|---|---|
| `eng_product_configs` | Configurations of a product (variant name, attributes, status). Product master itself is `items` | `item_id`, `name`, `attributes` (jsonb), `status` |
| `eng_specifications` | One revision of a product specification | `code`, `group_id` (all revisions), `revision_no`, `item_id` → items, `title`, `description`, `status`, approval columns |
| `eng_spec_parameters` | Parameter rows of a specification | `spec_id`, `parameter`, `value`, `unit`, `min_value`, `max_value`, `inspect` (used by QC) |
| `eng_drawings` | The drawing as a thing (number, title, type) | `code`, `title`, `drawing_type` (assembly, part, layout, schematic), `item_id` null, `spec_id` null |
| `eng_drawing_revisions` | One revision of a drawing | `drawing_id`, `revision_label`, `document_id` → documents (the file), `change_reason`, `status`, approval columns |

**Bill of materials**

| Table | Purpose | Key columns |
|---|---|---|
| `bom_headers` | One revision of a BOM for a product | `code`, `group_id`, `revision_no`, `item_id` (product made), `base_qty`, `unit_id`, `drawing_revision_id` null, `status`, `effective_from`, approval columns |
| `bom_lines` | Components | `bom_id`, `line_no`, `component_item_id`, `qty`, `unit_id`, `scrap_percent`, `note` |
| `bom_operations` | Process steps of the BOM (used to create job cards and labour cost) | `bom_id`, `seq`, `name`, `workstation` (text), `standard_minutes` |

A multi-level BOM needs no extra table: a component that is itself a product with its own approved BOM is exploded by a read function, with a loop check.

**Production**

| Table | Purpose | Key columns |
|---|---|---|
| `prod_capacity` | Available minutes per workstation per day, **entered manually** until H supplies machine availability. Used by the capacity view | `workstation` (text), `minutes_per_day`, `effective_from` |
| `prod_plans` | A planning period grouping orders | `code`, `title`, `period_start`, `period_end`, `status` (draft, approved, closed) |
| `prod_orders` | The production order | `code`, `plan_id` null, `item_id`, `bom_id` (approved revision), `qty`, `unit_id`, `branch_id`, `warehouse_id` (finished goods), `planned_start/end`, `priority`, `customer_id` null, `sales_ref` text null, `status` (draft, released, in_progress, completed, closed, cancelled) |
| `prod_order_components` | Snapshot of required materials, copied from the BOM when the order is released, so later BOM revisions never change a running order | `order_id`, `item_id`, `required_qty`, `unit_id` |
| `prod_job_cards` | One operation of one order | `order_id`, `seq`, `operation`, `kind` (normal, rework), `assigned_to` → employees, `planned/actual start/end`, `qty_in`, `qty_good`, `qty_rejected`, `status` |
| `prod_material_movements` | **Append-only** ledger of material issue, return and scrap against an order | `order_id`, `job_card_id` null, `item_id`, `qty`, `unit_id`, `kind` (issue, return, scrap), `warehouse_id`, `moved_at`, `note` |

**Quality**

| Table | Purpose | Key columns |
|---|---|---|
| `prod_inspections` | An inspection of a job card or the order | `order_id`, `job_card_id` null, `stage` (in-process, final), `qty_checked`, `qty_accepted`, `qty_rejected`, `result`, `inspected_by`, `inspected_at` |
| `prod_rejections` | Reason and disposition of rejected quantity | `inspection_id`, `qty`, `reason`, `disposition` (rework, scrap, accept with deviation), `rework_job_card_id` null, corrective action: `cause`, `action`, `action_owner` → employees, `action_due`, `action_status` |

**Finished goods and costing**

| Table | Purpose | Key columns |
|---|---|---|
| `prod_outputs` | **Append-only** receipt of finished goods | `order_id`, `qty_good`, `batch_no`/`serial_no` (when the item tracks them), `warehouse_id`, `received_at` |
| `prod_cost_rates` | Rates **entered manually** (material rate per item, labour rate per minute, overhead percent), with effective date. S2, own policy | `kind`, `item_id` null, `rate`, `effective_from` |
| `prod_order_costs` | Costing snapshot written when an order is closed (material, labour, overhead, total, per unit). S2, own policy | `order_id`, amounts, `calculated_at` |

Why this many: each is a distinct business entity or a history that cannot be derived from another table. Planning is deliberately **not** a separate table of lines: an order is the plan line. WIP is not a table: it is calculated (issued minus consumed, plus job cards in progress).

Codes (`SPC-`, `DRG-`, `BOM-`, `PLN-`, `PO-`, `JC-`, `INS-`) come from `private.next_code`.

---

## 5. Changes to shared tables (all additive, each needs your approval)

| # | Change | Why | Effect on others |
|---|---|---|---|
| S1 | Widen `documents.entity_type` check to add `drawing_revision` and `item` (technical documents of a product) | Drawing files use the existing document store, versions and confidentiality instead of a second file system | None for existing rows |
| S2 | Widen `mgmt_approval_events` `entity_type` check (add `eng_spec`, `drawing_revision`, `bom`, `prod_plan`) and extend `private.mgmt_event_visible` | One approval history for the whole ERP, as A's plan intends | `mgmt_event_visible` is replaced; its existing branches are kept |
| S3 | Add `semi_finished` to the `item_type` checks on `items` and `item_categories` | A BOM needs sub-assemblies as items. Today the four types have no place for them | Item screens gain one choice. Person 1 uses `items` too, so this needs coordination |
| S4 | Insert `app_pages` / `page_permissions` / `permissions` rows for C | Pages appear in the Access control grid | None |
| S5 | Insert `mgmt_data_sources` rows (`production.output_qty`, `production.orders_open`, `production.rejection_rate`) | Lets A4/A5 targets read C's figures. Marked connected only when C is delivered | None |

No existing table is dropped, renamed or has a column removed. No existing migration file is edited.

---

## 6. Workflows and rules

### Revisioned records (specification, drawing revision, BOM)
`draft → submitted → approved | rejected → superseded → archived`, exactly as A3.
- Status changes only through SQL functions (`eng_spec_submit/decide/revise`, `eng_drawing_*`, `bom_*`); clients have no write access to status columns.
- The approver differs from the submitter unless nobody else holds approval.
- Approved records are frozen. A change is a **revision**: a copy (lines, parameters, operations included) with `revision_no + 1`. Approving a revision supersedes the previous approved one.
- A BOM can be submitted only with at least one component and a positive base quantity. A component cannot be the product itself, and the explosion must have no loop.
- A drawing revision needs an attached document before it can be submitted.
- Rejection needs a reason. Every step writes an approval event and sends a notification.

### Production order
`draft → released → in_progress → completed → closed` (or `cancelled` before any movement).
- Only an **approved** BOM can be chosen; release copies the exploded BOM (scaled by quantity, plus scrap) into `prod_order_components` and creates job cards from `bom_operations`.
- Issuing material is refused above the required quantity plus tolerance, unless a permitted user overrides with a reason.
- Job cards: start, record good and rejected quantity, complete. Quantities cannot exceed the previous operation's good quantity.
- Inspection rejection with disposition `rework` creates a **rework job card**; `scrap` records a scrap movement.
- Completion needs all job cards done. Close writes the costing snapshot and freezes the order.
- Finished goods receipt (`prod_outputs`) cannot exceed good quantity.

### Planning views (read functions, no extra tables)
- **Material requirement:** exploded BOMs of open orders against on-hand stock. Stock is Not connected until D, so it shows required quantity only.
- **Capacity:** standard minutes of open job cards per workstation against `prod_capacity`.

### Final quality approval
An order can be completed only when its `final` inspection is accepted by a user with `quality.manage` who is not the operator who produced the quantity. Finished goods receipt requires it.

### Numbers and sources
Nothing is invented. Stock effects, sales-order links and asset links that depend on other departments show **Not connected** until those exist (section 8).

---

## 7. Permissions and sensitive information

### New permission keys
`eng.read`, `eng.manage`, `eng.approve` · `bom.read`, `bom.manage`, `bom.approve` · `prod.read`, `prod.manage`, `prod.shopfloor` (update job cards and record issue/output) · `quality.read`, `quality.manage` · `costing.read`, `costing.manage`.
Each page in section 3 is registered in `app_pages` so the Access control grid works. Safe default: **Hidden for every role except Administrator** until set.

### Scope
Production orders, job cards and movements are scoped by **branch** (and department where relevant) through `private.authorize`. Engineering records are company scope.

### Sensitivity (from the security design)
| Data | Level | Protection |
|---|---|---|
| Drawings and specifications | S2 | Stored as `confidential` documents; need `document.confidential` and `eng.read` |
| BOM contents | S1 | `bom.read` |
| Rates, BOM cost, production cost, margins (`costs_margins`) | S2 | Separate tables `prod_cost_rates`, `prod_order_costs` with `costing.read`; cost columns are **removed** from screens, exports and searches for users without it. No cost in `bom_*` or `prod_*` tables |
| Rejection and quality records | S1 | `quality.read` |
| Credentials | n/a | None stored |

Enforcement at three levels: React hides pages and fields; RLS and column-level grants decide rows and status writes; SQL functions guard every state change. No service-role key is used anywhere in the browser.

### Roles
The five existing roles (Administrator, Sales Manager, Accountant, Store Keeper, Director) do not include an engineer, production manager or inspector. See decision D7.

---

## 8. Integration with other departments

| Needs | From | State today | How C handles it |
|---|---|---|---|
| Stock balances, stock ledger, GRN | D Purchase, Supply Chain & Warehouse | No tables | C records issue, return, scrap and output in its own append-only tables with warehouse and item. Stock screens say **Not connected**. When D builds its ledger, it reads these movements, or C posts through an agreed function |
| Sales orders | B Sales & CRM | Browser-storage demo only | `sales_ref` text and nullable `customer_id`. A real foreign key is added when B's sales orders are in the database |
| Machines and workstations | H Assets & Maintenance | Not built | `workstation` is text on `bom_operations` and job cards; converted to an asset reference when H exists |
| Employees and workforce | G | Employees exist; HR data not built | Job cards use `employees` directly |
| Production costing to Finance | E | Not built | `prod_order_costs` is the handover; E reads it |
| Labour rates, payroll | G, E | Not built | Labour rate entered in `prod_cost_rates` |
| Purchase rates | D | Not built | Material rate entered in `prod_cost_rates` |
| Targets and department performance | A4, A5 | Built; `mgmt_data_sources` ready | C adds its sources (S5) |
| Compliance (factory, pollution) | K, F | Not built | Out of scope for C |

---

## 9. Build order and verification

Each slice is finished, checked and shown to you before the next one starts.

| Slice | Contents | Migrations (about) |
|---|---|---|
| C0 | Sync with main, S4 permissions and pages, sidebar group, empty pages | 1 |
| C1 | Specifications, drawings, approvals (S1, S2) | 3 |
| C2 | BOM, operations, approval, explosion function (S3) | 3 |
| C3 | Production plans and orders, release | 3 |
| C4 | Job cards, material issue, WIP | 2 |
| C5 | Inspections, rejection, rework | 2 |
| C6 | Finished goods, costing, dashboard, reports, data sources (S5) | 3 |

Migrations are small, numbered after the highest number in use, and each is documented in the header comment. They are not rerun blindly.

**Checks per slice** (kept simple, as agreed): `tsc -b`, `vite build`, then on the development database: save a record and read it back, edit it and confirm it persists, try the refusals (frozen record, wrong status, over-issue, approver equals submitter, hidden permission) and confirm a user without the permission cannot see or change it.

---

## 10. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| D1 | **Done 2026-12-09:** `person-2` fast-forwarded to `origin/main` (111dafa). Was: fast-forward `person-2` to `origin/main` now (16 commits, no conflicts, brings migrations 53–88 and the new sidebar), staying on `person-2` only? | **Yes.** C cannot be built on the old layout |
| D2 | **Decided 2026-12-09:** 53–88 verified on the dev project (read-only check); C keeps **90–119**, not to be changed without need. Person 1 works separately; configuration or integration conflicts are resolved at integration time without altering existing work. Was: are migrations 53–88 applied on the development Supabase project, and which migration numbers may C use (Person 1 must not use the same)? | Confirm 53–88; reserve **90–119** for C and tell Person 1 |
| D3 | S3: add `semi_finished` to the item types? | **Yes.** BOMs need sub-assemblies. Tell Person 1 |
| D4 | S2: reuse `mgmt_approval_events` for C's approvals (widen its check list)? | **Yes.** One history, as A's plan says |
| D5 | S1: store drawing files in the existing documents tables? | **Yes.** Reuses versions, confidentiality and access log |
| D6 | Until D's stock ledger exists, keep issue and output only inside C (stock shown as Not connected)? | **Yes.** No invented stock figures |
| D7 | Add roles **Production Manager**, **Design Engineer**, **QC Inspector** (data rows, not code), or reuse the five existing roles? | **Add the three.** Otherwise nobody can hold engineering rights except Administrator and Director |
| D8 | Costing from manually entered rates (labelled "Entered manually") until D/E/G supply real rates? | **Yes** |
| D9 | Build in the seven slices of section 9, with your review after each? | **Yes** |
| D10 | Link production orders to sales orders by text reference until B's sales orders are in the database? | **Yes** |

Existing tables reused: section 4.1. New tables: 18, section 4.2. Changes to shared tables: S1 to S5, section 5.
