# Department B, Stage B0: Sales foundation, CRM, customers, leads, enquiries and follow-ups

**Status:** Approved. B0a (`p1_b_01`) and B0b (`p1_b_02`) are built and run on the live project. Decisions: verticals are sub-departments of B; a customer can be handled by several verticals with an optional primary; the company-creation seeding is a separate trigger; statuses as proposed; branch `person-1`; migration files named `p1_b_NN`.

## 0. What I found in the repository

- **Customers already exist** in Supabase: `customers` (code CUS-, name, category, GSTIN, PAN, email, phone, country, state, city, address, status), `customer_contacts` (name, designation, email, phone), `customer_addresses`. They are **shared by all companies** (no `company_id`) and readable and writable with `master.read` and `master.manage` held anywhere. Duplicates are already blocked on name plus city and on GSTIN.
- **Leads, enquiries, follow-ups, quotations and sales orders do not exist in Supabase.** `src/erp/sales.tsx` (not routed any more) describes them for the old browser-storage model and points at tables (`leads`, `enquiries`, `follow_ups`, `quotations`, `sales_orders`, `company_users`) that were never created. It is a reference for fields only.
- **Departments are a tree** (`departments.parent_id`). The standard department B, "Sales & Marketing", is created for every company. `private.my_departments()` already includes sub-departments, so a department-scoped role on a parent covers its children.
- **Permissions**: one check, `private.authorize(permission, company, branch, department, owner)`, with scopes company, branch, department and own. Roles and `role_permissions` hold the grants. A and the page list (`app_pages`, `page_permissions`) follow the same system.
- **Shared services to reuse**: `employees` and `employee_assignments`, `branches`, `countries`, `states`, `currencies`, `items` (products), `units`, `documents` and `document_versions` (entity types already include `customer`), `tasks`, `notifications`, `audit_log` (`private.audit`), `private.next_code`, the `touch`, `keep_fixed` and column-grant patterns, and `mgmt_data_sources`, which already lists `sales.order_value` and `sales.enquiry_count` for Management goals.
- **Git:** the working branch is `main`. The rules say never work on main. I need the Department B branch name (I believe `person-1`) before any implementation.

## 1. Six verticals: reuse `departments`

The six verticals become **six sub-departments of department B** in each company (International Sales, Domestic Sales, Dealer and Distributor Sales, Government and Institutional Sales, Tender and Project Sales, Central Sales Operations).

- No new table. Managers, employees (through `employee_assignments`), permissions and scopes work as they do today.
- A role with department scope on B sees all six; a role with department scope on one vertical sees only that vertical. This is already how `private.my_departments()` works.
- Goals, budgets and targets from A already point at `departments`, so each vertical can have its own targets with no extra link.
- Seeding: a small idempotent migration adds the six rows under B for each existing company. A new company would need the same rows; the company-creation trigger is not changed (see section 8).

## 2. Navigation (two levels, tabs inside pages)

```
Sales & Marketing                      (parent, collapsible, remembers its state)
  Sales Dashboard                      one page; tabs: My work, Team, Verticals
  CRM & Customers                      tabs: Customers | Leads | Enquiries | Follow-ups
  Sales Operations                     later stage (quotations, orders), not in B0
  Sales Channels                       later stage (dealers, tenders, export), not in B0
  Marketing                            later stage
  Customer Service                     later stage
  Reports & Analytics                  later stage; B0 adds funnel and follow-up reports as tabs
```

- B0 shows only **Sales Dashboard** and **CRM & Customers**. Later entries appear when their stage is built; no empty pages.
- Entries are hidden when the user has no permission (same `show` rule as Management). Tabs inside a page are hidden the same way.
- Same tab bar component and same sidebar behaviour as Management (`SectionTabs`).

## 3. Screens and functions

**Customers** (list and detail with tabs: Profile, Contacts, Addresses, Sales assignment, Timeline, Documents)
- List: search by name, code, phone, GSTIN; filters for type, vertical, owner, status, country.
- Profile: name, type (company or individual), classification, GSTIN, PAN, email, phone, country, state, city, address, status (active, inactive, blocked, archived).
- Contacts: several people per customer with role, mobile, WhatsApp, email, one marked primary.
- Addresses: several labelled addresses (existing table).
- Sales assignment: which vertical handles the customer for this company, and the account owner. A customer can be handled by more than one vertical.
- Duplicate check: while typing a new customer, matching existing ones (name, phone, email, GSTIN) are shown before saving. The database still refuses exact duplicates.
- Timeline: the customer's follow-ups, interactions, leads and enquiries in date order.
- Documents: the existing document manager with entity `customer`.
- Customers are archived, never deleted.

**Leads** (list and detail)
- Fields: lead name, type (company or individual), contact person, phone, email, country, state, city, source, vertical, owner, interested products (lines from `items` with a free-text note), estimated value and currency, status (new, contacted, qualified, converted, lost), reason when lost, notes.
- Actions: change status, reassign, **Convert**: choose an existing customer (match shown) or create one from the lead, and optionally create an enquiry in the same step. The lead keeps links to the customer and enquiry and becomes converted.
- History: every status change and reassignment appears on the lead's timeline.

**Enquiries** (list and detail)
- Fields: code (EN-0001), customer (required), source lead if any, received date, source, vertical, owner, requested products and quantities (lines from `items`), requirements text, expected response date, status (new, in review, quoted, won, lost, closed), reason when lost.
- `quoted` and `won` are set by the quotation and order stage later; in B0 the first three and `lost` and `closed` are used.
- History as for leads.

**Follow-ups** (list and detail, plus calendar-style grouping: Overdue, Today, Next 7 days, Later, Done)
- Fields: linked customer, lead or enquiry (at least one), method (call, meeting, visit, email, WhatsApp), responsible user, due date and time, discussion notes, outcome, next action, next follow-up date, reminder lead time.
- Completing a follow-up records what happened and can create the next one in one step. A follow-up is overdue when due and still planned.
- Reminders: shown on the Sales Dashboard and as in-app notifications. Timed reminders for people who are not in the app need the scheduled Edge Function; that stays a separate later approval.

**Sales Dashboard** (tabs My work, Team, Verticals): my follow-ups due and overdue, new leads, open enquiries by status, conversion counts, enquiries by vertical. Shows only what the user's scope allows.

## 4. Roles and permissions

New permission keys, stored in the existing `permissions` table and granted through the existing `role_permissions` (nothing parallel):

| Key | Meaning |
|---|---|
| `crm.customer.read`, `crm.customer.manage` | See, add and edit customers and their contacts and addresses |
| `crm.lead.read`, `crm.lead.manage` | Leads, including convert |
| `crm.enquiry.read`, `crm.enquiry.manage` | Enquiries |
| `crm.activity.manage` | Record and complete follow-ups and interactions |
| `crm.assign` | Change vertical or owner of a record |
| `sales.dashboard.read` | Dashboard and reports |

- Scopes: company (all of B), department (a vertical or all of B, via the tree) and own (records where the user is the owner). A Sales Manager gets department scope; a salesperson gets own plus read of their vertical's customers if wanted.
- Today the five roles all have full access. B0 keeps that and grants the new keys to them the same way; narrowing by vertical is then only a role-configuration change on the existing Access control screen.
- `master.read` and `master.manage` keep working on `customers` (other departments such as Accounts need customers). Sales users reach customers through the `crm.customer.*` keys, added to the customer policies with `or`, so no one loses access.

## 5. Existing tables reused

`customers`, `customer_contacts`, `customer_addresses`, `departments` (verticals), `employees` and `employee_assignments`, `user_profiles` (owners), `companies`, `branches`, `countries`, `states`, `currencies`, `items`, `units`, `documents` and `document_versions`, `tasks` (not used for follow-ups, see below), `notifications`, `audit_log`, `dropdown_items`, `permissions`, `roles`, `role_permissions`, `app_pages`, `mgmt_data_sources`.

Changes to existing tables (columns and a constraint, no new master):
- `customers`: add `party_type` ('company' or 'individual', default 'company'). `category` already exists and is used for the classification; its choices come from `dropdown_items`.
- `customer_contacts`: add `whatsapp` and `is_primary` (one primary per customer).
- `dropdown_items`: widen the `list_key` check to add `customerTypes`, `leadSources`, `lostReasons`, `contactMethods`. Simple choices stay as rows in the existing table instead of new tables.
- `mgmt_data_sources`: add rows for counts the CRM can feed (leads converted, follow-ups done); marked connected only when the figures are really supplied.

## 6. New tables (five) and why each is needed

| Table | Purpose | Why no existing table works |
|---|---|---|
| `customer_accounts` | One row per company, customer and vertical: owner, status, start date | `customers` is shared by all companies, so a company's vertical and owner cannot sit on it. This is a real relationship, not a master. |
| `leads` | Prospects not yet customers | Putting prospects in `customers` would pollute the shared master and its duplicate rules and lose lead status and conversion. |
| `enquiries` | A customer's request with its own code, dates, owner and status | A distinct transaction with its own lifecycle. |
| `crm_item_lines` | Products and quantities for a lead or an enquiry (one of the two, enforced by a check) | `items` is the product master; this is the many-to-many with quantity. One table serves both instead of two near-identical ones. |
| `crm_activities` | Follow-ups, interactions and timeline entries (call, meeting, note, status change) for a customer, lead or enquiry | `tasks` has no customer link, no method, outcome or next action and is a personal to-do list; `audit_log` is a technical log for auditors. One table gives the timeline and follow-up history; status changes write a system entry here. |

Proposed columns (all with `company_id`, `created_at/by`, `updated_at/by`, `row_version`, composite `(id, company_id)` key as in A):

- `customer_accounts`: `customer_id`, `vertical_id` (department), `owner_user_id`, `status` (prospect, active, dormant, closed), `started_on`. Unique on company, customer, vertical.
- `leads`: `code` (LD-0001, per company), `party_type`, `name`, `contact_name`, `phone`, `email`, `country_id`, `state_id`, `city`, `source` (dropdown value), `vertical_id`, `owner_user_id`, `est_value`, `currency_id`, `status`, `lost_reason`, `customer_id` and `enquiry_id` (set on conversion), `notes`.
- `enquiries`: `code` (EN-0001), `customer_id`, `lead_id`, `vertical_id`, `owner_user_id`, `source`, `received_on`, `respond_by`, `requirements`, `status`, `lost_reason`.
- `crm_item_lines`: `lead_id` or `enquiry_id`, `item_id`, `description`, `quantity`, `unit_id`.
- `crm_activities`: `customer_id`, `lead_id`, `enquiry_id` (at least one), `kind`, `subject`, `notes`, `outcome`, `due_at`, `done_at`, `status` (planned, done, cancelled), `assigned_user_id`, `next_action`, `remind_before_minutes`, `system_entry` boolean.

Relationships: leads and enquiries and activities belong to a company; `vertical_id` is a composite foreign key to `departments (id, company_id)`; owners reference `user_profiles`; enquiries may point at a lead; a converted lead points at the customer and enquiry it produced.

## 7. SQL functions and security rules

Reused: `private.authorize`, `private.my_departments`, `private.touch`, `private.keep_fixed`, `private.audit`, `private.next_code`, the A tree and guard patterns.

New functions (kept to the minimum):
1. `crm_lead_convert(p_lead, p_customer, p_create_enquiry)`: security definer; checks `crm.lead.manage`, that the lead is not already converted; reuses or creates the customer, creates the account row and optional enquiry, copies product lines, writes a status activity.
2. `crm_set_status(p_type, p_id, p_status, p_reason)`: one function for lead and enquiry status; checks permission and allowed transitions; requires a reason for lost; writes the status activity. Status columns are not writable by clients (column grants), as in A.
3. `crm_find_similar_customers(p_name, p_phone, p_email, p_gstin)`: read-only helper for the duplicate warning; returns only fields the caller may see.
4. One code trigger for LD- and EN- using the existing `next_code`.

Row security (same shape as A): read when the user holds the read key for the record's company, vertical (department scope) or owner (own scope); add and change need the manage key; delete is refused (archive or status instead). Child rows (lines, activities) follow their parent. `customers`, `customer_contacts`, `customer_addresses` policies get an added `or authorize(crm.customer.*)` clause rather than new policies.

## 8. Sensitive fields

| Field | Class | Rule |
|---|---|---|
| Customer phone, email, contact persons | Restricted | `crm.customer.read` or `master.read`; not shown to roles without them; exports are audited |
| GSTIN, PAN | Restricted | Same; never shown in lists to own-scope users who do not own the customer |
| Lead and enquiry value, estimates | Commercial | Visible to owner, vertical managers and `sales.dashboard.read` |
| Negotiated prices, discounts, terms | **Confidential** | Not in B0; will live in quotations (B1) with their own approval and permission |
| Credit limits, outstanding balances, invoices | Owned by E | Not copied; shown read-only from E when it exists |
| Contracts and customer agreements | Owned by F | Linked through `documents`, not copied |
| Follow-up notes | Internal | Owner, assigned user, vertical managers |

## 9. Integration points (nothing duplicated)

- **C Products:** lines point at `items`; drawings and production availability are read from C when it exists.
- **D Stock:** availability is read from D later; no stock numbers stored in B.
- **E Finance:** customer invoices, payments and balances are read by `customer_id`; B stores none of them.
- **F Legal:** agreements are `documents` with entity `customer`; F owns the contract records.
- **J Business extensions:** export and after-sales use the same customers, leads, enquiries and activities, with their own verticals as departments.
- **A Management:** Sales counts feed `mgmt_data_sources` for goals and reports; verticals are already `departments`, so vertical targets work with no link table.

## 10. Recommended sequence

1. **B0a** Permissions, verticals seeded under department B, dropdown keys, customer column additions (small migration, idempotent).
2. **B0b** Customers with contacts, addresses, assignment, duplicate check, documents (screens reuse the A form and table patterns).
3. **B0c** Leads with product lines and the convert function.
4. **B0d** Enquiries with product lines and status function.
5. **B0e** Follow-ups and timeline, overdue grouping.
6. **B0f** Sales Dashboard and the first reports; menu entries for the Sales & Marketing group.
7. After each: type check, build, one save and one reload of each record type read-only checked against Supabase; no fake data in production (I will ask you to enter the first records, or ask before creating any named test record).

Migration numbers continue after the A files (89 onwards). **Person 2 must confirm they are not using the same numbers**; if they are, we agree a range now.

## 11. Conflicts and risks with existing functionality

1. `src/erp/sales.tsx` is stale: it names tables that do not exist. It stays untouched until its replacement is built, then it is removed.
2. `customers` has no company, so "my company's customers" is defined only through `customer_accounts`. A customer with no account row is visible to `master.read` holders but not in a vertical's list until assigned. The first screen needs an "unassigned" filter.
3. Existing customers rows: type defaults to company; none have owners or verticals until assigned.
4. The customers read policy is broad (`master.read` anywhere). Adding the CRM keys does not narrow it; narrowing sensitive fields for sales-only roles later may need a view or column-level rule. I recommend deciding this before client handover, not now.
5. A new company does not get the six verticals automatically unless the company-creation trigger is extended (a change to an existing function). I suggest a small separate migration for that, with your approval.
6. The database standard (reuse, no duplicate masters) is met: five new tables, no new master, no new permission system.
7. Branch: not on `main` (see section 0). Name needed.

## 12. Decisions needed from you

1. Verticals as sub-departments of B: agreed?
2. One customer handled by several verticals (row per vertical) or exactly one primary vertical?
3. Should the company-creation trigger be extended to seed the six verticals (changes an existing function)?
4. Lead statuses (new, contacted, qualified, converted, lost) and enquiry statuses (new, in review, quoted, won, lost, closed): correct, or other names?
5. Branch name for Department B work, and the migration number range for Person 2.
