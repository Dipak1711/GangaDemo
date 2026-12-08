# Ganga ERP — Module 1: Platform Foundation Design

**Status:** Draft for review. No code or database migrations have been written.
**Replaces:** `DATABASE_DESIGN.md`, which covered only the existing screens.

Contents: 1 Repository · 2 Architecture · 3 Folders · 4 Database · 5 Security · 6 Milestones · 7 Decisions · 8 Risks

---

## 1. Repository assessment

### 1.1 What exists

| Item | Finding |
|---|---|
| Stack | React 19, TypeScript 6 (strict), Vite 8, Tailwind 4, React Router 7, `pdf-lib` |
| Configuration | `@/` path alias; dev port 5291; `vercel.json` rewrites all routes to `index.html` |
| Supabase | None: no `supabase/` folder, client library, `.env` file or migrations |
| Data | One object in `localStorage`; uploaded files in IndexedDB |
| Screens | Dashboard, company profile, branches, departments, designations, users, roles, drop-down lists, activity log, settings |
| Tests and lint | None configured |
| Tools on this computer | Supabase CLI and Docker were not found on the command path |

### 1.2 Reuse, adapt, replace

| Action | Code |
|---|---|
| **Reuse** | UI components and layout, address fields, PDF/Excel export and document merging, validation rules, code formats |
| **Adapt** | Profile, branch, department and designation pages; document manager screens; `Crud.tsx` (needs server-side search and pagination); navigation config |
| **Replace** | `DataContext`, `AuthContext`, `lib/storage.ts`, `lib/fileStore.ts`, browser seed data, Backup & Data page |

### 1.3 Architectural problems

1. The whole database is loaded in memory and read synchronously. With a server, every page needs loading, error and conflict handling. **This is the largest piece of work.**
2. Permissions are checked only in the browser, and anyone can edit the stored data.
3. Passwords are stored as plain text, and the login page is pre-filled with the administrator password.
4. The activity log keeps only 400 entries and can be altered.
5. A designation holds a person's name as text. There are no employee records.
6. Departments belong to a branch, with no sub-departments, teams or history.
7. Deleting can permanently remove history; removing a director also removes their documents.
8. `printHTML` in `lib/utils.ts` appears unused and writes raw HTML. It should be removed.

### 1.4 Missing dependencies (proposed, not installed)

| Package | Purpose |
|---|---|
| `@supabase/supabase-js` | Database, sign-in, storage |
| `supabase` (CLI, development) | Migrations, local stack, type generation |
| `@tanstack/react-query` | Server data loading and caching |
| `zod` | Validation shared by forms and server functions |
| `vitest`, Testing Library | Application tests |
| pgTAP (database extension) | Tests for constraints and Row Level Security |
| ESLint | Code checks, including module boundaries |

---

## 2. Proposed architecture

```
Browser (React + Vite)
  │  signed-in user's token, publishable key only
  ├─► Supabase Auth ........ sign-in, recovery, sessions
  ├─► PostgreSQL ........... reads and simple writes, filtered by RLS
  │     └─ database functions: multi-step actions in one transaction
  ├─► Edge Functions ....... actions needing the secret key or an outside service
  └─► Storage (private) .... files, protected by storage policies

PostgreSQL scheduler (pg_cron) ─► Edge Functions (reminders, escalations, email)
```

This is a modular monolith: one application and one database, divided into modules. No other infrastructure is proposed for Module 1.

### Where logic runs

| Kind of work | Runs in | Examples |
|---|---|---|
| Display and form hints | Browser | Hiding buttons, early field checks. Never the only check. |
| Reading and simple saving | Table access with RLS and constraints | Lists, editing a branch |
| Several changes that must succeed together | PostgreSQL function | Employee transfer, role grant, approval action |
| Secret key or outside service | TypeScript Edge Function | Invite or deactivate user, send email, issue download link |

Database functions are written in SQL (PL/pgSQL), not TypeScript. They are used because the browser library cannot run a transaction across several requests.

**Module rule:** a module changes only its own tables. Another module asks it through a function.

---

## 3. Proposed folder structure

```
supabase/
  config.toml
  migrations/            one file per change, never edited after release
  functions/
    _shared/             authentication, permission check, errors, validation
    invite-user/  set-user-status/  document-download/  send-email/
  tests/                 pgTAP: constraints and RLS
  seed.sql               test data only
src/
  app/                   router, providers, layout
  shared/
    ui/                  existing components
    lib/                 formatting, codes, export
    supabase/            client, generated database types
  modules/
    organization/        companies, branches, departments, teams, designations
    employees/
    access/              sign-in, users, roles, permissions
    masters/
    workflow/
    tasks/               tasks and notifications
    documents/
    insights/            audit, search, dashboard
```

Each module holds `pages/`, `components/`, `api.ts` (its only database access), `schema.ts` and `index.ts` (what other modules may use). Files move when their module is worked on, not all at once.

---

## 4. Database design

### 4.1 Conventions

- UUID primary keys. Business codes (CO01, BR01, employee ID) are separate, unique and issued by the database.
- `created_at`, `created_by`, `updated_at`, `updated_by` and `row_version` on editable tables. A save with an old `row_version` is refused.
- Company-owned tables carry `company_id`. Foreign keys include it, so records cannot cross companies.
- Records are archived (`archived_at`), not deleted.
- History uses `effective_from` and `effective_to`.
- Times are stored with time zone and shown in India time.
- Every foreign key and every column used by a security rule is indexed.

### 4.2 Organisation and employees (F0)

| Table | Main columns | Key rules |
|---|---|---|
| `companies` | code, name, brand, sector, company type, taglines, website, currency, address | code unique |
| `company_owners` | company, code, name, designation, share, profit, loss | percentages 0–100, totals not above 100 |
| `company_contacts`, `company_social_links` | company, details | |
| `branches` | company, code, name, status, phone, address | code unique per company |
| `branch_contacts` | branch, name, mobile, email | |
| `departments` | company, parent department, code, name | tree for sub-departments; no cycles |
| `branch_departments` | branch, department | which departments work at a branch |
| `teams` | company, department, branch (optional), name | |
| `designations` | company, name, level | a list of titles, without people |
| `employees` | company, code, name, work contact, joined on, status, user (optional) | one user per employee per company |
| `employee_private` | employee, personal contact, birth date, address | separate permission |
| `employee_assignments` | employee, branch, department, team, designation, from, to, primary, reason | primary assignments cannot overlap; a transfer closes one and opens another |
| `reporting_lines` | employee, manager, from, to | no self-reporting or loops |

A–K departments are inserted as ordinary data that administrators can edit.

### 4.3 Users and permissions (F1)

| Table | Main columns | Key rules |
|---|---|---|
| `profiles` | id (the Auth user), name, status, active company | no password column |
| `system_admins` | user | not writable from the application |
| `permissions` | key (such as `employee.view`), module, action | fixed list, changed by migration |
| `roles` | name, description, built-in flag | |
| `role_permissions` | role, permission, **scope** | |
| `user_roles` | user, role, company, from, to, granted by, revoked by, revoked at | revoked, never deleted |

A user can open a company only while holding an active role in it. Employees and users are separate: either can exist without the other.

### 4.4 Master data (F2)

| Group | Tables |
|---|---|
| Parties | `customers`, `customer_contacts`, `customer_addresses`, `vendors`, `vendor_contacts`, `vendor_bank_accounts`, `transporters` |
| Items | `items` (type: product, raw material, packing material, consumable), `item_categories` |
| Units | `units`, `unit_conversions` |
| Locations | `warehouses`, `storage_locations` (warehouse → rack → bin) |
| Reference | `countries`, `states`, `currencies`, `tax_codes` (with effective dates), `dropdown_items` |

Duplicates are blocked on normalised GSTIN, PAN and item code. Vendor bank details have their own permission.

### 4.5 Workflow (F3)

| Table | Purpose |
|---|---|
| `workflows`, `workflow_versions` | Definition; a published version is never edited |
| `workflow_steps` | Order, parallel group, rule (any one or all), due time, escalation |
| `workflow_step_approvers` | Role, user, reporting manager or department head |
| `workflow_instances` | One running approval for one record, tied to its version |
| `approval_requests` | Who must act, and by when |
| `approval_actions` | Approve, reject, return, reassign, with comment. Append-only. |

Actions carry a unique request key, so a double click cannot approve twice.

### 4.6 Tasks, notifications and documents (F4, F5)

| Table | Purpose |
|---|---|
| `tasks`, `task_comments` | Assignee, priority, due date, status |
| `notifications` | Recipient, event, link, `read_at` |
| `email_outbox` | Queued email, attempts, result; no duplicates |
| `documents` | Company, department, category, number, owner, confidentiality, expiry date |
| `document_versions` | Storage path, file name, type, size, uploader. Never overwritten. |
| `company_documents`, `employee_documents`, `branch_documents`, … | Link a document to a record; later modules add their own |

### 4.7 Audit and search (F6)

- `audit_log`: who, when, company, table, record, action, old and new values. Written by database triggers; nobody can change or delete it. Secrets are never recorded.
- Sign-in events come from Supabase Auth logs, copied where the application must show them.
- Search and dashboard views run with the viewer's own permissions, so RLS applies.

### 4.8 Main relationships

```
company ─┬─ branch ─── branch_department ─── department ─── sub-department
         ├─ department ─── team
         ├─ designation
         └─ employee ─┬─ assignment (branch, department, team, designation)
                      ├─ reporting line ─── manager (employee)
                      └─ user (optional)
user ─── user_role (company) ─── role ─── role_permission (scope) ─── permission
record ─── document link ─── document ─── versions
record ─── workflow instance ─── approval requests ─── actions
```

---

## 5. Security and permission strategy

### 5.1 Permissions

A grant is **permission + scope**, given through a role, within a company.

- **Actions:** view, create, edit, archive, approve, reject, export, manage.
- **Several roles** add together. Anything not granted is refused.

| Scope | A record matches when |
|---|---|
| own | the user created it, or it is their own employee record |
| assigned | it is assigned to the user |
| team | it belongs to a team of the user |
| department | it belongs to the user's department or its sub-departments |
| branch | it belongs to the user's branch |
| company | it belongs to the company |

Team, department and branch come from the employee's current assignment. A user with no employee record can use only own, assigned and company. Not every scope applies to every record type.

### 5.2 Row Level Security

- RLS is enabled in the same migration that creates a table. No policy means no access.
- One function, `authorize(permission, company, branch, department, team, owner, assignee)`, serves every policy. It is also used by database and Edge Functions.
- Security functions live in a schema the API does not expose, with a fixed search path.
- A disabled user is refused on every request, even with an unexpired token.
- Sensitive fields sit in separate tables, because RLS protects rows, not columns.
- Views use the viewer's permissions (`security_invoker`).

### 5.3 Preventing self-granting

- No browser writes to `user_roles`, `role_permissions` or `system_admins`.
- Grants go through one function that checks that the actor is not the target and holds everything being granted.
- A System Administrator is exempt from the second check, not the first.
- The last active System Administrator cannot be removed or disabled.

### 5.4 Sign-in and files

- Email and password; no public sign-up; users are invited.
- Password recovery by email. Needs a company email (SMTP) service.
- Multi-factor sign-in required for System Administrators.
- The secret key exists only in Edge Function settings.
- Private storage bucket. Download links are issued after a permission check, expire quickly and are logged.
- File type and size are checked on the server.

### 5.5 Tests required

For every table: signed-out user, disabled user, user of another company, each scope, and an attempt to grant oneself a role.

---

## 6. Implementation milestones

Your order is kept, with three adjustments:

1. Milestone 2 includes basic sign-in, the permission core and audit triggers. Every later table then has real rules and history from its first day.
2. Basic document upload moves to just after milestone 4. Otherwise the existing upload feature stops working for most of the project.
3. Supabase work stays on a separate branch until it can replace the demo.

| # | Milestone | Done when |
|---|---|---|
| 1 | Repository and architecture: folders, tools, tests | Existing app builds and works unchanged |
| 2 | Supabase foundation, sign-in, permission core, audit | Security tests pass on an empty database |
| 3 | Organisation structure | Companies, branches, departments, teams, designations work from Supabase |
| 4 | Employee management | Transfers and reporting history are kept |
| 4a | Basic documents | Existing uploads work in private storage |
| 5 | Users and authentication | Invite, link to employee, deactivate, recover password |
| 6 | Roles, permissions and RLS | All scopes tested; access page works |
| 7 | Shared master data | Duplicate protection tested |
| 8 | Workflow and approvals | Sequential, parallel, return, reassign, escalation tested |
| 9 | Tasks and notifications | In-app and email delivery tested |
| 10 | Document management (full) | Confidentiality and expiry reminders tested |
| 11 | Audit, search, dashboard | Results differ correctly by user |

Each milestone is demonstrated and approved before the next begins.

---

## 7. Open business decisions

### Needed before milestones 1–3

| # | Decision | Proposed |
|---|---|---|
| 1 | Are A–K departments separate for each company? | **Confirmed:** yes, each company has its own editable copy |
| 2 | What becomes of the department names in the demo? | **Confirmed:** dropped |
| 3 | Development database | Open. An online development project needs no Docker. |
| 4 | Who owns the Supabase account, and which plan? | The developer will create it; plan and backups to confirm before real data |
| 5 | Is the current demo deployed publicly (for example on Vercel)? | If yes, keep it separate and use no real data |
| 6 | Deadline | **Confirmed:** no deadline |

### Needed before later milestones

| # | Decision | Proposed |
|---|---|---|
| 7 | Employee ID format, and one sequence or one per company | `EMP-0001` per company |
| 8 | Can one person be employed by two companies? | Yes, one employee record in each, one login |
| 9 | Can an employee hold two posts at once? | Yes, with one marked primary |
| 10 | Actual role list and who may grant each | You provide it |
| 11 | Are customers, vendors and items shared by all companies? | Yes; stock and transactions stay per company |
| 12 | Products and materials in one item list? | Yes, separated by type |
| 13 | Email service for invitations and notifications | The company's existing email provider |
| 14 | First approval process, approvers and limits | You provide a real example |
| 15 | Confidentiality levels and who sees each | Internal, restricted, confidential, identity |
| 16 | How long to keep audit records and former employees' data | Confirm with the company |
| 17 | May Aadhaar copies be stored? | Confirm with the company before real uploads |

### Already agreed

Assigned-company access, a different role per company, System Administrator control of companies and security, a separate identity-document permission, and email sign-in. This design replaces the earlier none/view/edit levels with actions and scopes.

---

## 8. Risks and recommendations

| Risk | Recommendation |
|---|---|
| Module 1 is very large | Fix a deadline; if short, finish milestones 1–6 well before starting 7 |
| A permission mistake exposes data | Write security tests with every table |
| Six scopes make rules slow or hard to follow | One shared function, indexed columns, test with large data |
| A configurable workflow engine is over-built | Build the engine first, add the designer screen after a real process has used it |
| Losing working features during the move | Move one module at a time on a branch; compare with the demo |
| Free plan limits (email, backups, pausing) | Check the current plan terms before real use |
| Real personal data in development | Use made-up data only |
| One developer holds all knowledge | Keep migrations, decisions and this document in the repository |

`Ganga_ERP_Requirements_Document.md` describes the client's old system. Only its opening was read for this design; its field lists should be reviewed before master data (milestone 7).
