# Department A: completion plan and designs for A4 to A10, A1, and the company pages

**Status:** Approved. A1 to A10 and the company pages are built, tested on a local database and run on the live project (files 59 to 86, `supabase/run_part3.sql` to `run_part11.sql`). The old browser-storage app is removed from the running site. A2 and A3 were verified by the user. Remaining: Playwright end-to-end test (on request) and the optional Edge Functions.

Contents: 1 What exists today · 2 A2 and A3 verification · 3 Rules shared by every stage · 4 A4 · 5 A5 · 6 A6 · 7 A7 · 8 A8 · 9 A9 · 10 A1 · 11 A10 · 12 Company pages and legacy code · 13 Build order · 14 Decisions needed

---

## 1. What exists today (checked in the repository and, read-only, in the live database)

| Area | Code | Live database | Verified by a person |
|---|---|---|---|
| Foundation (companies, branches, departments, employees, roles, permissions, documents, tasks, workflows, notifications) | Generic list and form screens | Tables and policies in place | Partly (earlier sessions) |
| Login, roles, Add user, Access control grid | Built | Applied | Login and Add user used |
| A2 Organisation, Responsibilities, Announcements | Built | Applied (files 53 to 57) | **No** |
| A3 Strategic Planning | Built | **Applied** (`run_part4.sql`, run once, confirmed by you) | **No** |
| A4 to A10, A1 | Nothing | Nothing | |
| Company Profile, Branches, Departments, Designations, Drop-down lists | Old browser-storage pages exist; the Supabase app uses plainer generic screens | Tables exist | |

Live row counts when checked (read-only): 1 company, 11 departments, 19 drop-down items, **0 branches, 0 employees, 0 designations, 0 announcements, 0 responsibilities, 0 vision versions, 0 plans**. So no screen of A2 or A3 has been used on the live database yet.

Nothing in A is called complete because a build passes.

## 2. A2 and A3 verification

### What I can and cannot do
I cannot see or click your browser. I have not run a browser test against the live project, because the test would write records into it. What I have done: the SQL of A2 and A3 was exercised on a local database (permissions, frozen records, revision copy, company isolation, approver rule). That is evidence about the database, not about the screens.

### A3 SQL: safe execution procedure (already followed once)
1. File set `60` to `68`, combined in `supabase/run_part4.sql`, one transaction: any failure rolls back everything.
2. Tested locally first, then run once against the live project after your confirmation. Do not run it again: it would stop with a duplicate-permission error and change nothing.
3. A script to undo it (drop the nine tables, seven functions, three permissions, two pages) can be written on request. Not written yet because nothing depends on A3 data.

### One checklist for you (about 15 minutes)
Do this in order. It also creates the first records the rest of A needs.

1. **Foundation first.** Sign in as `admin@`. Add one **Branch** and link it to a department. Add two **Employees** (one with a login user if the form allows it), post both to that branch and department. A2 cannot be checked without these.
2. **A2 Organisation.** Counts match the Branches, Departments and Employees pages. Open a department, set head and purpose, Save, reload. Employees posted there appear with their reporting manager.
3. **A2 Responsibilities.** Add, edit and archive one. A To date before the From date is refused.
4. **A2 Announcements.** Save a draft, publish it, confirm it shows ANN-0001 and is locked. Sign in as `director@`: the notification arrives. Try a circular for one department.
5. **A2 Access.** On Access control, set Management to Hidden for Store Keeper. Sign in as `store@`: the Management section is gone. Restore it.
6. **A3 Vision.** As `admin@`: Management, Vision and mission, New version, fill vision, mission, one value, Submit. Try Approve as `admin@`: it must be refused. Sign in as `director@`: Approve. Check the Versions table and history.
7. **A3 Plan.** As `admin@`: Strategic plans, New plan (3 years), add one objective, one year, one initiative, one milestone. Submit. Approve as `director@`. Add progress to the objective and the milestone. Revise: revision 2 appears as a draft with the same items.
8. **A3 Access.** Hide Strategic planning for Sales Manager: that role loses the menu items.

Tell me which step fails and what the message says. I fix, then you repeat only that step.

I will not report A2 or A3 as complete until you confirm.

## 3. Rules shared by every stage

These follow what A3 proved; each new stage reuses them rather than inventing new patterns.

**Data**
- Every table has `company_id`; children link to parents with `(id, company_id)` composite foreign keys, so rows cannot cross companies.
- Departments, employees, branches, currencies, documents and tasks are referenced, never copied. No new master data tables where an existing one fits (see 12 for the two places where a Foundation table needs an additive change).
- Codes (for example GL-0001) come from `private.next_code`, assigned by the database.
- History is kept: statuses and archived dates, never deletes of submitted or approved records. Append-only tables for events, readings and notes.

**Workflows**
- Same lifecycle as A3: draft, submitted, approved or rejected, superseded, archived. A change of status happens only inside a database function that checks the permission, the state and the company. Clients cannot write status columns (column-level grants).
- Approvals reuse `mgmt_approval_events` and the helper `private.strategy_approvers`/`private.strategy_event`, generalised to a `private.mgmt_approvers(company, permission)` form. The check list of `entity_type` in `mgmt_approval_events` is widened (additive).
- The approver differs from the submitter unless nobody else can approve.
- The Foundation workflow engine (`workflows`, `workflow_instances`, `approval_actions`) is not used by A3. For A4 to A9 I recommend keeping the same function-based approach, because it is already tested and the engine can later call the same `decide` functions. Say if you want a different split.

**Security**
- Page permissions on the Access control grid (Hidden, Read, Write) for every new page, through `app_pages` and `page_permissions`.
- Data scope (own, department, branch, company) from `role_permissions`, applied with `private.authorize(key, company, branch, department, owner)`.
- Sensitivity classes used below: **S0** every company member; **S1** internal, by role; **S2** confidential, named people only; **S3** restricted (money, people matters), own permission key.
- Row-level security on every table; drafts and unapproved records hidden from people who cannot manage or approve.

**Numbers and sources**
- Nothing is invented. A figure comes from a recorded reading, a person's entry (labelled "Entered manually"), or a connected module (labelled "Connected"). Otherwise the screen says **Not connected** or **No data**, never 0.
- A registry table `mgmt_data_sources` (below, in A5) states which modules are connected. All are "Not connected" now.

**Server-side code**
- Core rules stay in SQL functions (they run inside the database transaction, so they cannot be skipped).
- TypeScript Supabase Edge Functions are proposed only where SQL cannot do it: a daily job for reminders (review due, overdue actions) and PDF or Excel export of reports. They use secrets held in Supabase, never the repository. Both are optional and last in the order. You approve them separately.

**Tests for every stage:** a local database script (permissions, state changes, isolation, date rules, "refused" cases), `tsc` and build, and a click-through checklist like section 2. Long test runs are not used.

---

## 4. A4 Goals and Targets

**Purpose and scope.** Measurable goals for the company and for departments, each with one or more targets for a period. Links to A3 objectives so strategy and measures connect.

**Screens.** Goals (list, filters by year, department, status; detail with targets and update history); Targets board (all targets with latest actual, attainment, source); My goals (owner view).
**Journey.** Owner drafts a goal and targets, links an objective, submits. Approver approves. During the year the owner records actuals; the target shows attainment. At year end the goal is closed.

**Tables (69 to 72)**
- `mgmt_goals`: `code` (GL-0001), `title`, `description`, `level` (company, department), `department_id`, `objective_id` (A3, nullable), `owner_employee_id`, `financial_year`, `status` (draft, submitted, approved, rejected, superseded, closed, archived), approval columns as in A3.
- `mgmt_targets`: `goal_id`, `metric` (text), `unit` (text), `direction` (higher_is_better, lower_is_better), `baseline` numeric null, `target_value` numeric, `period_type` (annual, quarterly, monthly), `period_start`, `period_end`, `source_key` null (a key from `mgmt_data_sources`; null means manual).
- `mgmt_target_updates` (append-only): `target_id`, `as_of` date, `actual` numeric, `origin` (manual, connected), `note`, `created_by`. A correction is a new row; the latest `as_of` wins.
- Views are not stored: attainment is calculated in a read function.

**Fields and rules.** Goal needs title, year, owner. Target needs metric, unit, target value, a period inside the year. Period start before end. A goal is submitted only with at least one target. Approved goals are frozen; changes are a revision (copy of the goal and targets). Manual actuals only for targets with no connected source. Targets whose `source_key` points to a module that is not connected show **Not connected** and accept no manual actual.

**Attainment.** `actual / target` for higher-is-better; for lower-is-better the reverse, shown with the direction. No actuals: "No data".

**Permissions.** `goals.read` (S1), `goals.manage`, `goals.approve`; grid pages "Goals and targets" and "Goal approval". Scope: a department head with department scope manages that department's goals; company goals need company scope.

**Workflows.** Submit, approve or reject, revise, close, archive, add update; all as functions (`mgmt_goal_submit` and so on, or a generic version of the A3 functions).

**Dependencies.** None blocking. Connected actuals later come from B (sales), D, E, F and others through `mgmt_data_sources`.
**Integration.** Reads A3 objectives; departments and employees from Foundation. A3's "Goals and targets: Not connected" line becomes a real list.
**Tests.** Attainment calculation both directions; no-data case; frozen after approval; revision copy; scope (department head sees only theirs); refusal of manual actual on a connected source.

---

## 5. A5 Department Performance Monitoring

**Purpose and scope.** Regular, comparable view of how each department is doing against its indicators, with periodic reviews written by the department head and acknowledged by management.

**Screens.** Department performance (one row per department, indicators with latest reading and trend, review status); Department detail (indicator list, reading history, reviews); Reviews (create, submit, acknowledge).
**Journey.** Management defines indicators for a department (optionally tied to an A4 target). Readings are entered monthly or arrive from a connected source. At period end the head writes a review; management acknowledges it.

**Tables (73 to 77)**
- `mgmt_data_sources`: `key` (for example `sales.orders_value`), `module`, `label`, `unit`, `connected` boolean default false. Platform-maintained; read-only for clients. Every source is not connected until its module exists.
- `mgmt_perf_indicators`: `code`, `department_id`, `name`, `unit`, `frequency` (monthly, quarterly), `direction`, `target_id` (A4, nullable), `source_key` (nullable), `active`, `archived_at`.
- `mgmt_perf_readings` (append-only): `indicator_id`, `period_start`, `period_end`, `value`, `origin` (manual, connected), `note`, `created_by`. One current reading per indicator and period (the latest row).
- `mgmt_perf_reviews`: `code`, `department_id`, `period_start`, `period_end`, `summary`, `issues`, `actions`, `status` (draft, submitted, acknowledged, returned), `submitted_by`, `acknowledged_by`, `acknowledged_at`, comment.

**Rules.** Reading period matches the indicator's frequency and cannot lie in the future. Connected indicators accept no manual reading. A review period cannot overlap another review of the same department. Submitted reviews are frozen; "returned" lets the head edit again, with the history kept in events.

**Permissions.** `perf.read` (S1: department scope sees own department; company scope sees all), `perf.manage` (define indicators), `perf.enter` (enter readings, write reviews), `perf.acknowledge`. Grid pages "Department performance" and "Performance review acknowledgement".

**Workflows.** Review: draft, submitted, acknowledged or returned. Notification to the acknowledger on submit.

**Dependencies.** Real values depend on B, D, E, F, J, C, G, H, I, K as they are built. Until then indicators are manual or "Not connected".
**Integration.** A4 targets; Foundation departments and employees; notifications.
**Tests.** Manual reading rules; connected indicator refuses manual input; overlap refusal; department scope; returned flow.

---

## 6. A6 Budget and Business Planning

**Purpose and scope.** Yearly budgets by department and a business plan view that ties budget requests to A3 initiatives. Actual spending comes from Accounts later and shows **Not connected** until then.

**Screens.** Budget cycles (one per financial year); Budgets (per department: lines by category and month, totals, status); Business plan (initiatives with their budget requests); Revisions and comparison.
**Journey.** Finance opens a cycle. Each department head drafts a budget (lines, optionally linked to an initiative), submits. Management approves or returns. An approved budget changes only by revision.

**Tables (78 to 83)**
- `mgmt_budget_cycles`: `financial_year`, `status` (open, closed), `opens_on`, `closes_on`.
- `mgmt_budgets`: `code` (BG-0001), `cycle_id`, `department_id`, `plan_group_id`, `revision_no`, `currency_id` (existing currencies master), `status` (as A3), approval columns.
- `mgmt_budget_lines`: `budget_id`, `category_id`, `initiative_id` (A3, nullable), `period_month` (1 to 12 in the financial year), `amount` numeric(18,2) ≥ 0, `note`.
- `mgmt_budget_categories`: per company list (code, name, active). A new table, because the Foundation drop-down list has a fixed set of three lists (see 12); I avoid changing that table for this.
- Totals are calculated by function, never stored as a second copy.

**Rules.** One non-archived budget per department and cycle (revisions share a group). Amounts cannot be negative. Lines only while the cycle is open and the budget is a draft. Approval requires at least one line. Initiative must belong to an approved plan of the same company. Actual and variance columns say **Not connected**.

**Permissions.** Class **S3**: `budget.read`, `budget.manage`, `budget.approve`. Scope: department heads with department scope see and edit only their department; company scope sees all. Page "Budget and business planning" and "Budget approval"; because money is restricted, the page can be hidden per role and nothing about amounts is exposed through other pages (A1 and A10 call functions that respect the same keys).

**Workflows.** Submit, approve, reject or return, revise, archive; cycle open and close.

**Dependencies.** Accounts (F) for actuals and variance; Not connected until then.
**Integration.** A3 initiatives and annual plans; Foundation currencies, departments; documents for supporting files.
**Tests.** Scope isolation (department A cannot see B's budget); negative amounts refused; frozen after submit; revision copy; total calculation; closed cycle refuses edits.

---

## 7. A7 Meetings and Decisions

**Purpose and scope.** Management meetings with agenda, attendance, minutes, decisions, and follow-up actions tracked to completion.

**Screens.** Meetings (calendar-style list, filters by status and department); Meeting detail (agenda, attendees, minutes, decisions, actions); Decisions (all decisions with owner and status); Actions (open follow-ups).
**Journey.** Organiser schedules a meeting, invites people (notification), adds agenda. After it, records attendance and minutes, submits minutes for approval, records decisions. Each decision may create follow-up actions assigned to employees; they appear in Tasks.

**Tables (84 to 89)**
- `mgmt_meetings`: `code` (MTG-0001), `title`, `kind`, `starts_at`, `ends_at`, `location`, `department_id` (null = company-wide), `confidential` boolean, `status` (scheduled, held, cancelled), `minutes`, `minutes_status` (none, draft, submitted, approved), approval columns for the minutes.
- `mgmt_meeting_attendees`: `meeting_id`, `employee_id`, `role` (chair, secretary, required, optional), `attended` boolean null.
- `mgmt_agenda_items`: `meeting_id`, `sort_order`, `title`, `owner_employee_id`, `minutes_text`.
- `mgmt_decisions`: `code` (DEC-0001), `meeting_id`, `agenda_item_id` null, `text`, `owner_employee_id`, `due_date` null, `status` (open, done, dropped), `closed_on`.
- `mgmt_decision_actions`: `decision_id`, `task_id` (existing Foundation task, created by a function), so actions reuse Tasks and nothing is duplicated.

**Rules.** End after start. Confidential meetings are visible only to attendees and holders of `meeting.manage`. Approved minutes are frozen; corrections are an addendum row in events. A decision needs a meeting that is held. Actions need an assignee who has access to the company (the existing task rule). Overdue is calculated from `due_date`, not stored.

**Permissions.** `meeting.read` (S1; confidential meetings S2 through attendee check), `meeting.manage`, `meeting.approve_minutes`. Pages "Meetings" and "Decisions and actions".

**Workflows.** Meeting: scheduled, held or cancelled. Minutes: draft, submitted, approved (same approver rule). Decision: open, done, dropped.

**Dependencies.** None.
**Integration.** Foundation employees, tasks, notifications and documents (attachments through the documents link, see 12 for the one allowed change).
**Tests.** Confidential visibility (non-attendee sees nothing); minutes frozen; task created and visible in Tasks; overdue calculation; invitation notification.

---

## 8. A8 Policies and SOPs

**Purpose and scope.** Controlled company policies and standard operating procedures with versions, approval, publication to an audience and proof that people have read them.

**Screens.** Library (published items by category, with search); Item detail (current version, history, acknowledgement status); Editor (draft, submit); Acknowledgements (who has and has not acknowledged); Review due list.
**Journey.** Owner drafts a new item or a new version, attaches the controlled document, submits. Approver approves; the version is published to its audience with a notification. Each person acknowledges. Items due for review appear in the review list.

**Tables (90 to 141)**
- `mgmt_policies`: `code` (POL-0001 or SOP-0001), `kind` (policy, sop), `title`, `category`, `owner_department_id`, `audience_department_id` (null = everyone), `review_every_months` int null, `archived_at`.
- `mgmt_policy_versions`: `policy_id`, `version_no`, `summary`, `body` text, `document_id` null (Foundation document), `effective_from`, `review_due` (derived at approval), `status` (as A3), approval columns, `change_note`.
- `mgmt_policy_acknowledgements` (append-only): `version_id`, `employee_id`, `acknowledged_at`.

**Rules.** One approved and one open version per policy. A version is submitted only with a body or a document. `effective_from` not before approval date. Approved versions are frozen; changes are a new version; the older approved one becomes superseded when the new one is approved. Acknowledgement only for the current approved version and only by someone in the audience; once only. Acknowledgement requirements re-open for every new version.

**Permissions.** `policy.read` (S0 for published items, S1 for drafts), `policy.manage`, `policy.approve`. Page "Policies and SOPs" and "Policy approval". Every employee can acknowledge without a manage permission (a narrow function, `mgmt_policy_acknowledge`).

**Workflows.** As A3; publication notifies the audience.

**Dependencies.** None. Review reminders use the daily job (optional Edge Function) or are computed when the Review list is opened.
**Integration.** Documents (controlled file, version history stays there), employees, departments, notifications.
**Tests.** Single approved version; supersede on approval; acknowledgement by audience only and only once; new version re-opens acknowledgements; draft hidden from readers.

---

## 9. A9 Risk and Issue Management

**Purpose and scope.** A register of risks with scoring and mitigation, and a log of issues with owners and resolution. Links to decisions and strategy where relevant.

**Screens.** Risk register (matrix view and list); Risk detail (score history, mitigations); Issues (list and board by status); Issue detail.
**Journey.** Anyone with permission logs a risk; the owner scores it (likelihood and impact), adds mitigations with owners and dates; reviews it on a date. An issue is logged, assigned, worked, resolved and closed; it can reference a risk and a decision.

**Tables (142 to 146)**
- `mgmt_risks`: `code` (RSK-0001), `title`, `description`, `category` (text from a company list), `department_id`, `owner_employee_id`, `likelihood` 1 to 5, `impact` 1 to 5, `score` generated (likelihood × impact), `status` (identified, assessed, mitigating, accepted, closed), `next_review` date, `confidential` boolean, `archived_at`.
- `mgmt_risk_updates` (append-only): `risk_id`, `likelihood`, `impact`, `status`, `note`, `created_by`: the score history.
- `mgmt_risk_mitigations`: `risk_id`, `action`, `owner_employee_id`, `due_date`, `status` (planned, in_progress, done, dropped), optional `task_id`.
- `mgmt_issues`: `code` (ISS-0001), `title`, `description`, `severity` (low, medium, high, critical), `department_id`, `owner_employee_id`, `risk_id` null, `decision_id` null, `status` (open, in_progress, resolved, closed), `due_date`, `resolution`, `resolved_on`.

**Rules.** Scores between 1 and 5; every change of score writes an update row. Closing a risk needs a note. Resolving an issue needs a resolution text. Confidential risks are visible only to the owner and holders of `risk.manage`. Nothing is deleted; archive only.

**Permissions.** `risk.read` (S1; confidential S2), `risk.manage`, plus own-scope updates for owners (`own` scope on owner). Pages "Risks" and "Issues".

**Workflows.** Status transitions by function; risk closure and issue closure are the only steps with a required comment. No approval step.

**Dependencies.** None. Extra signals from other departments arrive later as manual entries.
**Integration.** A7 decisions, A3 objectives (optional link), tasks, notifications, departments, employees.
**Tests.** Score generated and history written; confidential visibility; own-scope owner update; required notes on close; links stay in the same company.

---

## 10. A1 Management Dashboard

**Purpose and scope.** One screen that summarises what A holds, using only recorded data. It creates no data of its own.

**Screens.** Dashboard (tiles in sections: Strategy, Goals and performance, Budget, Meetings and actions, Policies, Risks and issues, Announcements). Every tile opens its source page.

**Data.** No tables. One read function `mgmt_dashboard(company)` (security invoker, so the caller's row-level security and page permissions apply) returns the counts and latest values, and for each section a `connected` flag.

| Tile | Source | When data is missing |
|---|---|---|
| Vision approved, version and date | A3 | "No approved vision" |
| Plans in flight, objectives by progress | A3 | "No data" |
| Goal attainment (only targets with actuals) | A4 | "No data" |
| Departments with indicators and latest readings | A5 | "No data", "Not connected" for sources not connected |
| Budget approved by department (amounts only if `budget.read`) | A6 | hidden without permission; "Not connected" for actuals |
| Upcoming meetings, open and overdue decisions | A7 | "No data" |
| Policies awaiting acknowledgement, reviews due | A8 | "No data" |
| Open risks by score, open issues by severity | A9 | "No data" |
| Current announcements | A2 | "No data" |

**Rules.** Never show 0 for something unavailable. A tile the user may not read is not drawn at all. No external figures.

**Permissions.** Page "Management dashboard" (`dashboard.read`, S1); each tile additionally needs the permission of its source.
**Dependencies.** A2 to A9. Built after them. Departments D to K feed A5 and A4 later and the dashboard picks them up with no change.
**Tests.** Role with no budget permission sees no budget tile; empty database shows "No data", not zeros; counts equal the source pages.

---

## 11. A10 Management Reports and Analytics

**Purpose and scope.** Printable and exportable reports built from the same recorded data, plus frozen snapshots for board packs.

**Reports.** Strategy progress; Goal attainment; Department performance by period; Budget summary (actuals "Not connected"); Decisions and open actions; Policy acknowledgement status; Risk register summary; Issue ageing.

**Tables (148 to 149)**
- `mgmt_report_snapshots` (append-only): `report_key`, `title`, `params` jsonb, `data` jsonb, `generated_by`, `generated_at`. A snapshot freezes what was shown, so a later board pack matches the meeting where it was used.
- Report definitions live in code (a list of keys), not in the database.

**Behaviour.** Each report is a read function with filters (year, department, period). It runs with the caller's permissions, so a report can never show what the person could not already open. CSV export is made in the browser. PDF or Excel export is the optional Edge Function (section 3).

**Permissions.** `report.read` (S1) plus the source permissions; `report.snapshot` to freeze. Page "Management reports".
**Dependencies.** A2 to A9, A1 uses the same functions.
**Tests.** Report equals the source pages; a user without `budget.read` gets no budget report; snapshot cannot be changed or deleted; empty data prints "No data".

---

## 12. Company pages, Foundation changes and legacy code

### The company pages
The old pages (Profile, Branches, Departments, Designations, Drop-down lists, Settings, Dashboard) read and write browser storage. The Supabase tables already exist (`companies`, `company_owners`, `company_contacts`, `company_social_links`, `branches`, `branch_contacts`, `departments`, `branch_departments`, `designations`, `dropdown_items`). The Supabase app currently shows generic screens for most of them.

| Page | Plan |
|---|---|
| Company profile | **Same page, same look as the old My Profile (company cards, View / Edit, Identity, Directors, documents). No redesign.** Only its data calls change to `companies` and its owner, contact and social tables. |
| Branches | Keep the old page unchanged; data on `branches` and `branch_contacts`; link to departments through `branch_departments`. |
| Departments | Keep the old page unchanged; data on `departments` (tree) and `branch_departments`. |
| Designations | Titles only, as agreed: name and level. Person, contact, branch and department come from Employees. |
| Drop-down lists | Keep the old page unchanged. `dropdown_items` allows only three lists (documentTypes, companyTypes, salutations); the page uses those three. New lists for A (budget categories, risk categories) use their own small tables (above), so the table is not changed. |

### The existing data
The live database holds one company, 11 departments and 19 drop-down items; browser storage on each machine is demo data and is not authoritative. **I propose no import from browser storage.** If someone entered real records only in the old browser app, say so and I will add a one-time export and import.

### Two additive changes to Foundation tables (need your approval)
1. `documents.entity_type` allows company, branch, employee, customer, vendor only. Policies, SOPs and meeting papers need `policy` and `meeting` added to that list.
2. `mgmt_approval_events.entity_type` (my own A3 table) is widened for the new approved entities.
Nothing else in Foundation changes. No existing policy is rewritten.

### Removing the legacy code
Done last, after the replacement pages work. Browser-storage code found:
`src/App.tsx`, `src/pages/*` (Admin, Branches, Dashboard, Department, DropdownLists, Login, Profile, Settings), `src/store/DataContext.tsx`, `src/store/AuthContext.tsx`, `src/lib/{storage,seed,fileStore,company,branch,departments,dropdowns,locations,codeGenerator,refs,scope}.ts`, `src/components/{Crud,layout/*,common/*}`, `src/hooks/{useAccess,useCompany}.ts`, `src/erp/local.ts`, `src/erp/demo.tsx`. `src/erp/sales.tsx` stays until B is designed (it is the draft for Sales). `src/main.tsx` is then changed to the Supabase app only. Order: replace page, run the type check and build, delete the old file, build again, one commit per group so any step can be undone.

---

## 13. Build order after approval

1. Verify A2 and A3 with you (section 2). Fix what fails.
2. A4, then A5 (one design review done here; each built, tested locally, its SQL run against the live project one stage at a time after your yes).
3. A7, A8, A9, A6 (A6 last of these because it is the largest and S3).
4. A1 and A10.
5. Company pages on Supabase, then legacy removal.
6. Security and integration verification for A, with the report in the format you asked for.

Each SQL run is a transaction with a local test first and a read-only check afterwards. The optional Edge Functions come after step 6 and need their own approval.

## 14. Decisions needed

1. **A4 to A10, A1, company pages and legacy removal as designed above, in the order of section 13?** Or tell me what to change.
2. **Approval engine:** keep the function-based approvals that A3 uses (recommended) rather than the Foundation workflow engine?
3. **The two additive changes** in section 12.
4. **Browser-storage import:** none (recommended), unless real records exist only in the old app?
5. **Edge Functions** (daily reminders, PDF export): leave for the end and decide then?
6. **One live-database run per stage** after a local test and your yes (recommended), or one combined run at the end?
