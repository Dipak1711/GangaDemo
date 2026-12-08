# Ganga ERP — Database Design and Permission Rules

**Status:** Replaced by `MODULE_1_FOUNDATION_DESIGN.md`. Kept as a record of what was first approved.
**Scope:** The screens that exist today, plus company access control. Approvals, tasks, notifications and department modules come later.
**Stack:** React + TypeScript, Supabase (PostgreSQL, Auth, Storage, Row Level Security, Edge Functions).

## 1. Who can see what

Access is decided by two things:

1. **Company assignment:** which companies a user can open, set on a new **Access Control** page.
2. **Role in that company:** what the user can do there.

A user can have a different role in each company. A company that is not assigned to a user is invisible to them, including its branches, documents and activity.

A **System Administrator** flag sits above this. Those users manage everything shared by all companies: users, roles, drop-down lists, company assignments and settings. They can also add and delete companies.

### Permissions in a role

Each permission is `none`, `view` or `edit`.

| Permission | Covers |
|---|---|
| `dashboard` | Dashboard of the company |
| `company` | Profile, branches, departments, designations and their ordinary documents |
| `identity_documents` | Aadhaar, PAN and other documents marked as identity papers |
| `activity` | Activity log and recycle bin of the company |

`identity_documents` is new. Today anyone who can open My Profile can also download ID papers.

### Starting roles

| Role | dashboard | company | identity_documents | activity |
|---|---|---|---|---|
| Company Administrator | edit | edit | edit | edit |
| Director | edit | edit | view | view |
| Sales Manager | view | view | none | none |
| Accountant | view | view | none | none |
| Store Keeper | view | none | none | none |

## 2. Tables

Every table has `id` (uuid), `created_at`, `created_by`, `updated_at` and `updated_by` unless noted. Records that can be restored also have `deleted_at` and `deleted_by`.

Every company-owned table carries `company_id`, so one rule protects it. Foreign keys include `company_id`, so a record can never point into another company.

### Users and access

| Table | Main columns | Rules |
|---|---|---|
| `profiles` | `id` (same as Supabase Auth user), `name`, `email`, `status`, `is_system_admin`, `active_company_id` | No password column. Supabase Auth holds passwords. |
| `roles` | `name`, `description` | `name` unique |
| `role_permissions` | `role_id`, `permission`, `level` | Unique per role and permission |
| `user_company_access` | `user_id`, `company_id`, `role_id` | Unique per user and company |

### Organisation

| Table | Main columns | Rules |
|---|---|---|
| `companies` | `code`, `name`, `brand`, `sector`, `company_type`, `taglines` (list), `website`, `currency`, address fields | `code` unique (CO01, CO02) |
| `company_owners` | `company_id`, `code`, `salutation`, `name`, `designation`, `mobile`, `email`, `share_pct`, `profit_pct`, `loss_pct` | Percentages 0–100; totals not above 100 |
| `company_contacts` | `company_id`, `department`, `label`, `email`, `mobile`, `whatsapp`, `sort_order` | The first is the main contact |
| `company_social_links` | `company_id`, `platform`, `url` | |
| `branches` | `company_id`, `code`, `name`, `description`, `status`, `telephone`, `fax`, address fields | `code` unique within a company |
| `branch_contacts` | `company_id`, `branch_id`, `name`, `mobile`, `whatsapp`, `email` | |
| `departments` | `company_id`, `branch_id`, `name` | `name` unique within a branch |
| `designations` | `company_id`, `department_id`, `salutation`, `name`, `person_name`, `contact`, `employee_id` (optional) | The branch comes from the department |
| `employees` | `company_id`, `code`, `name`, `status`, `user_id` (optional) | Table only for now, no screen. Keeps employees separate from logins. |

The app today repeats some values (owner name, GSTIN, PAN, main email and mobile) on the company record. The database stores each once, in its own table.

### Documents

| Table | Main columns | Rules |
|---|---|---|
| `documents` | `company_id`, one optional link (`owner_id`, `branch_id` or `department_id`), `category` (`registration` or `general`), `type`, `number`, `is_identity` | At most one link; no link means a company document |
| `document_versions` | `company_id`, `document_id`, `version_no`, `number`, `file_path`, `file_name`, `mime`, `size`, `uploaded_at`, `uploaded_by` | Never updated or overwritten. The highest version is current. |

A registration such as GSTIN can have a number and no file yet.

### Shared by all companies

| Table | Main columns | Rules |
|---|---|---|
| `dropdown_items` | `list_key`, `label`, `active`, `sort_order`, `is_identity` | `label` unique within a list. `is_identity` applies to document types. |
| `app_settings` | `financial_year_start` | One row |
| `activity_log` | `at`, `user_id`, `company_id` (optional), `action`, `entity`, `record_id`, `detail` | Written by the database. Nobody can edit or delete it. |

## 3. Row Level Security rules

Row Level Security is switched on for every table. With no matching rule, access is refused. A signed-out visitor or a disabled user gets nothing.

One database function, `has_access(company_id, permission, level)`, answers every company check. It returns true for a System Administrator, or when the user's role in that company grants at least that level.

| Data | Read | Add or change |
|---|---|---|
| Company, owners, contacts, links, branches, departments, designations, employees | `company: view` | `company: edit` |
| Adding or deleting a company | — | System Administrator |
| Ordinary documents | `company: view` | `company: edit` |
| Identity documents | `identity_documents: view` | `identity_documents: edit` |
| Activity and recycle bin of a company | `activity: view` | Restore: `activity: edit` |
| Own profile | The user | Only the active company, and only an assigned one |
| Other profiles, roles, company assignments | System Administrator | System Administrator |
| Drop-down lists and settings | Any signed-in user | System Administrator |
| Permanent deletion | — | System Administrator |

Users can always read their own assignments and role permissions, so the app knows which pages to show.

## 4. File storage

- One **private** bucket named `documents`. No public links.
- Path: `company_id/document_id/version_id`.
- Storage rules apply the same checks as the document record, including identity documents.
- View and download use short-lived signed links.
- Allowed: PDF, JPG, PNG, DOC, DOCX, up to 5 MB, as today.

## 5. Sign-in and server functions

- Users sign in with **email and password**. The app uses usernames today.
- There is no public sign-up. A System Administrator invites users.
- Creating, disabling and inviting users runs in an Edge Function, because it needs the secret service key. That key never reaches the browser.
- The first System Administrator is set up once in the Supabase dashboard.

## 6. Other conventions

- Database changes are made only through migration files kept in this repository.
- Times are stored with time zone and shown in India time.
- Codes such as CO01 and BR01 are issued by the database, so two users cannot get the same one.
- If two people edit one record, the second save is refused and asks them to reload.
- Deleting moves a record to the recycle bin. A branch or department in use cannot be deleted, as today.

## 7. What changes in the app

| Area | Change |
|---|---|
| Sign-in | Email instead of username |
| New page | Access Control: assign companies and a role to each user |
| Roles & Permissions | New permission list from section 1 |
| Company switcher | Shows assigned companies only |
| Dashboard | The user and role counts show to System Administrators only |
| Download profile | Leaves out documents the user may not see |
| Backup & Data | Browser import and reset are removed; backups are handled in Supabase |

## 8. Decisions to confirm

| # | Question | Proposed |
|---|---|---|
| 1 | Can a user have a different role in each company? | Yes |
| 2 | Who can add or delete companies? | System Administrator only |
| 3 | Who manages users, roles, drop-down lists and settings? | System Administrator only. The Director role loses its present view of Admin and Settings. |
| 4 | Add the separate `identity_documents` permission? | Yes |
| 5 | Sign in with email instead of username? | Yes |
| 6 | Create the `employees` table now, without a screen? | Yes |

**To check outside the code:** the company's rules for storing Aadhaar copies, and what backups the chosen Supabase plan includes.
