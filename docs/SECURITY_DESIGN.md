# Ganga ERP: Security and access control design

**Status:** The Pages grid (sections 4.1, 4.2 and 6) is built in `supabase/migrations/59_access_pages.sql` and the Access control screen, using the recommended choice for each decision in section 8. The sensitive-fields part (4.3) is not built; it waits until the modules that hold that data exist. `my_access()` was not needed: the screens work out levels from the permissions the user already loads.

Contents: 1 Direction · 2 What exists today · 3 Gaps · 4 Proposed design · 5 What would change · 6 Screens · 7 Timing · 8 Decisions needed · 9 Risks

---

## 1. Direction

Follow the ForgeFlow (Everest) model, without copying its whole architecture:

1. Each user has a role within a company.
2. An administrator grid: roles as rows, ERP pages as columns, each cell **Hidden, Read or Write**.
3. Enforced by the database (Supabase and PostgreSQL row-level security), not only by hiding things on screen.
4. Keep Ganga's companies and the scopes **own, department, branch, company**.
5. Later, protect sensitive fields: prices, rates, costs, margins, customer and vendor details, private employee information.
6. Extend the existing roles and permissions. No second permission system.
7. Keep React, Vite, TypeScript, Tailwind and Supabase.
8. Login and user provisioning stay on the roadmap but do not interrupt module-by-module development.

## 2. What exists today

Checked in the SQL files.

| Part | What it does |
|---|---|
| `roles` | Administrator, Sales Manager, Accountant, Store Keeper, Director |
| `permissions` | A list of keys such as `employee.read` |
| `role_permissions` | Which role holds which key, with a scope (own, department, branch, company) |
| `user_role_assignments` | A user's role in a company; revoked, never deleted |
| `system_admins` | Administrators, who can do everything. Filled only from SQL or `create_user` |
| `private.authorize(key, company, branch, department, owner)` | The one check used by policies |
| `private.is_member(company)` | Holds any current role in the company |
| Audit | Changes to roles and permissions are logged |

**Keys now protect these tables**

| Key | Tables |
|---|---|
| `company.read`, `company.update` | companies, owners, contacts, social links |
| `branch.read`, `branch.create`, `branch.update` | branches, branch contacts |
| `department.manage`, `designation.manage` | departments, branch departments, designations |
| `employee.read`, `.create`, `.update` | employees, employee assignments |
| `employee_private.read`, `.update` | employee private details (already a separate table) |
| `master.read`, `master.manage` | customers, vendors, items, categories, units, conversions, tax codes, countries, states, currencies, transporters (any company), warehouses and storage locations |
| `document.read`, `.upload`, `.confidential` | documents and versions |
| `task.read`, `task.create` | tasks and comments |
| `workflow.manage` | workflows, steps, approval actions |
| `management.read`, `management.manage` | Management tables (files 53 to 56) |
| `role.assign` | Giving and removing roles |
| `audit.read` | Activity history |

For now all five roles hold every key except `role.assign`, which only the Administrator holds.

## 3. Gaps

1. **No page-by-page view.** The Roles screen lists key names. All masters share one key, so Customers cannot differ from Units.
2. **No Hidden, Read, Write language.** Keys are separate and nothing maps them to levels.
3. **No field-level protection.** Employee private details are separate, but there are no prices, rates or margins in the database yet.
4. **A user can hold more than one live role in a company.** The database only forbids the same role twice.

## 4. Proposed design

### 4.1 Page levels on top of the existing keys

Add a small registry. `role_permissions` stays the single source of truth.

- `app_pages`: one row per page (key, module, title, order). These are the grid's columns.
- `page_permissions`: which existing keys a page needs. Each row says "level **read** needs key X" or "level **write** needs key Y".
- **Hidden** = the role holds none of the page's keys. **Read** = the read keys. **Write** = the read keys and the write keys.
- A function `set_role_page_access(role, page, level, scope)`, administrators only, adds or removes the matching `role_permissions` rows in one step.
- A function `my_access()` returns the signed-in user's levels, for the menu and routes.

So the grid edits what the database already enforces. Nothing can be Hidden in the grid but open in the database.

**Granularity.** Where several pages share one key today (the masters), each page gets its own keys, for example `customers.read` and `customers.manage`. The migration copies every existing grant to the new keys, then switches that table's policies. This is done **table by table, each with approval**.

**Scopes.** The grid cell also carries a scope. It is shown only for pages whose data has a branch, department or owner. The default is company.

**Safe default.** A new page is Hidden for every role except the Administrator until someone sets it.

### 4.2 Roles

- The Administrator row is fixed: full access, cannot be edited, and nobody can remove their own administrator rights.
- One live role per user per company, enforced by the database. This needs a unique index and is the only existing rule this section changes.

### 4.3 Sensitivity levels and field-level protection

| Level | Meaning |
|---|---|
| S0 Internal | General company information for authorised staff |
| S1 Business confidential | Internal information limited by department and role |
| S2 Sensitive | Commercial, financial, operational or personal information needing a specific permission |
| S3 Highly restricted | Payroll, bank details, legal disputes, credentials |

**Field groups.** Each sensitive field belongs to one group. A role either sees a group or does not.

- `field_groups` (key, title, level) and `role_field_access` (role, group, visible). The Administrator always sees everything.

**How a group is enforced, by kind of data**

| Kind | Mechanism |
|---|---|
| S3 details (bank, payroll, credentials) | Kept in their **own table** with their own policy, as `employee_private` is today |
| S2 values inside a business row (price, rate, cost, margin) | The table is not read directly. The app reads a **view** that returns nothing for a hidden group. Changes go through functions that refuse a hidden group. This is the ForgeFlow method. |
| Documents | The existing `document.confidential` flag stays |

The screen then **removes** the column or field. It is not blurred. Search and filters work on the view, so a hidden value cannot be found by typing it.

**Initial groups** (from the A to K register; each field is assessed again when its module is designed)

| Group | Level | Examples | Departments |
|---|---|---|---|
| `prices_rates` | S2 | Quotation prices, discounts, purchase rates, export pricing | B, D, J |
| `costs_margins` | S2 | BOM cost, production costing, margins, stock valuation, maintenance cost | B, C, D, H |
| `party_details` | S2 | Customer and vendor contacts | B, D, J |
| `financial_records` | S2 | Statements, balances, tax filings, budgets | A, E, K |
| `bank_details` | S3 | Company, vendor and employee bank accounts | D, E, G |
| `payroll` | S3 | Salaries, appraisals, disciplinary records | E, G |
| `employee_private` | S3 | Already exists as `employee_private.read` | G |
| `legal_confidential` | S3 | Contracts, disputes, notices | F |
| `credentials` | S3 | Passwords and API keys. **Never stored in app tables.** | I |

### 4.4 Three registers

Each new module adds its entries **before** it is built.

1. **Page permission register:** the rows of `app_pages` and `page_permissions`.
2. **Sensitive field register:** the field groups, plus a list of which table and column belongs to which group.
3. **Data scope register:** for each page, whether own, department, branch or company data is meaningful.

### 4.5 Enforcement layers

| Layer | Job |
|---|---|
| React | Hides pages, menu items and fields the user cannot use |
| Row-level security | Decides which rows a user can read or change |
| Views and functions | Withhold sensitive fields and guard sensitive actions |
| Audit log | Records every change to roles, permissions and grants |

## 5. What would change

**New**

- Tables: `app_pages`, `page_permissions`, `field_groups`, `role_field_access`.
- Functions: `my_access()`, `set_role_page_access()`, `set_role_field_access()`, `private.can_see(group)`.
- Views: added module by module, when sensitive data exists.

**Changed, only after approval of each**

- Policies on the master tables, from `master.*` to per-page keys.
- A unique index on live roles per user and company.
- Policies on documents, tasks, workflows and management tables only if their pages need finer keys.

**Unchanged**

- The four scopes, `private.authorize`, `private.is_member`, the audit trigger, the current table structure and the existing keys (they stay valid).

## 6. Screens

- **Admin → Access control, tab "Pages":** roles as rows, pages grouped by module as columns, scrolling sideways with the role names fixed. Each cell is a Hidden, Read or Write select. The Administrator row is locked.
- **Tab "Sensitive information":** roles as rows, field groups as columns, each cell Hidden or Visible.
- **Users & access:** choose one role per company.
- Sidebar and routes follow `my_access()`.

## 7. Timing

- **Now:** this design only. All five roles keep full access (the Administrator also manages users). Login and Add user exist.
- **After approval:** build the Pages grid with the per-page keys, in the Foundation stage, before any real data is entered.
- **Per module:** add its pages and sensitive fields to the registers during its design. Field groups are switched on when that module's data exists.
- **Before production:** the full security pass, including password reset, disabled-account handling and a check of every policy.

## 8. Decisions needed

1. Approve the four sensitivity levels S0 to S3.
2. Per-page keys (finer, recommended) or one key per module (simpler, coarser)?
3. Enforce one role per user per company in the database?
4. Use views and functions for S2 fields, and separate tables for S3 (the ForgeFlow method)?
5. Grid layout: roles as rows and pages as columns, as above?
6. New pages Hidden by default for everyone except the Administrator?
7. When to build the grid: at the end of the Foundation work, or after Department A?

## 9. Risks

- Moving a table to new keys wrongly could lock people out. Mitigation: copy grants first, switch one table at a time, and keep the Administrator override.
- Every list, export and search must read the view for a protected table. One that reads the table directly would leak. Mitigation: clients lose direct access to protected tables.
- Many pages make a wide grid. Mitigation: group by module and allow setting a whole module at once.
- ForgeFlow has one company and one role per user. Per-company roles and scopes add complexity that its design does not cover.
