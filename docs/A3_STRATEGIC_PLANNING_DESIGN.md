# Department A, stage A3: Strategic Planning, technical design

**Status:** Built, run on the live project and verified by the user.

Contents: 1 Scope · 2 Statuses and flow · 3 Tables · 4 Relationships · 5 Rules in the database · 6 Functions · 7 Permissions and RLS · 8 Pages · 9 Build order · 10 A2 verification · 11 Decisions needed

---

## 1. Scope

Vision, mission and core values (versioned) · strategic plans of 1 to 5 years with objectives · annual plans with initiatives and milestones · approval history. Goals, KPIs and formal targets belong to A4 and show **Not connected** until then.

Every table holds `company_id`. Data is never mixed between companies.

## 2. Statuses and flow

`draft → submitted → approved` or `rejected`. An approved record that is replaced becomes `superseded`. Any record can end as `archived`. Nothing is deleted once submitted.

| From | To | Done by | Needs |
|---|---|---|---|
| (new) | draft | create | `strategy.manage` |
| draft | submitted | submit | `strategy.manage`; complete content |
| submitted | approved or rejected | decide | `strategy.approve`; a comment when rejecting |
| approved | new draft revision | revise | `strategy.manage` |
| approved | superseded | automatic, when its revision is approved | |
| draft, rejected, superseded, approved | archived | archive | `strategy.manage`; a comment |

**Rules of the design**
- One **approved** version per company for the vision, and one approved revision per plan.
- One open working copy (draft or submitted) at a time for each.
- Approved text is never edited. Progress is recorded separately (section 3, `mgmt_progress_notes`).
- Rejected work can be reopened by creating a revision from the last approved one, or archived.

## 3. Tables (files 60 to 68, numbering continues from 53)

All tables also have `created_at/by`, `updated_at/by`, `row_version`, the audit trigger and RLS.

**107 `mgmt_vision_versions`**
`id`, `company_id`, `version_no` (set by the database per company), `vision`, `mission`, `status`, `based_on_id` (the version it was copied from), `submitted_at/by`, `decided_at/by`, `decision_comment`.

**108 `mgmt_vision_values`** (core values, one row each)
`id`, `company_id`, `version_id`, `sort_order`, `title`, `description`. Preserved per version.

**109 `mgmt_strategic_plans`**
`id`, `company_id`, `plan_group_id` (the same for every revision of one plan), `revision_no`, `code` (SP-0001, shared by revisions), `title`, `summary`, `start_year` (financial year starting April of that year), `duration_years` (1 to 5), `status`, `submitted_at/by`, `decided_at/by`, `decision_comment`.
The end year is `start_year + duration_years - 1`.

**110 `mgmt_plan_objectives`**
`id`, `company_id`, `plan_id`, `sort_order`, `title`, `description`, `expected_outcome`, `department_id`, `responsible_employee_id`, `target_date`, `progress_status` (not_started, on_track, at_risk, delayed, completed, cancelled).

**111 `mgmt_annual_plans`**
`id`, `company_id`, `plan_id`, `financial_year` (start year), `summary`. One per plan and year.

**112 `mgmt_initiatives`**
`id`, `company_id`, `annual_plan_id`, `objective_id` (optional), `title`, `description`, `department_id`, `owner_employee_id`, `start_date`, `end_date`, `progress_status`.

**113 `mgmt_milestones`**
`id`, `company_id`, `initiative_id`, `title`, `due_date`, `progress_status`, `completed_on`.

**114 `mgmt_progress_notes`** (append-only)
`id`, `company_id`, `entity_type` (objective, initiative, milestone), `entity_id`, `status`, `note`, `created_by`, `created_at`.

**115 `mgmt_approval_events`** (append-only; the history of who did what)
`id`, `company_id`, `entity_type` (vision_version, strategic_plan), `entity_id`, `action` (created, submitted, approved, rejected, revised, archived), `actor_id`, `comment`, `created_at`.
Its `entity_type` and `entity_id` match the columns planned for the future workflow engine, so that engine can write the same events.

## 4. Relationships

```
companies ─┬─ mgmt_vision_versions ── mgmt_vision_values
           └─ mgmt_strategic_plans ─┬─ mgmt_plan_objectives ── (department, employee)
                                    └─ mgmt_annual_plans ── mgmt_initiatives ── mgmt_milestones
                                                               └─ objective (optional, same plan)
mgmt_progress_notes → objective / initiative / milestone      mgmt_approval_events → vision version / plan
```

Every child points to its parent with `(id, company_id)` composite foreign keys, so a row cannot belong to another company's parent. Departments and employees come from the Foundation (`departments`, `employees`) with the same company check.

## 5. Rules enforced by the database

1. **Frozen once submitted.** Triggers refuse any change to a version, plan, objective, annual plan, initiative, milestone or value whose plan or version is not a draft. Inserts and deletes of children are refused unless the parent is a draft. (Draft rows may be removed while drafting; they are not history.)
2. **Status columns are not writable by clients.** Clients receive column-level update rights on content only. `status`, `submitted_*`, `decided_*` change only inside the functions in section 6.
3. **Plan length** 1 to 5 years; a financial year must lie inside the plan's years.
4. **Dates:** `end_date >= start_date`; an initiative's dates lie inside its financial year (1 April to 31 March); a milestone's due date lies inside its initiative's dates; an objective's target date lies inside the plan's years.
5. **One approved, one open copy** by partial unique indexes.
6. **Submit checks:** a vision needs a vision, a mission and at least one core value; a plan needs at least one objective and one annual plan.
7. `company_id`, `plan_id`, `version_id`, `code` and `plan_group_id` cannot be changed (`private.keep_fixed`).
8. Progress status and notes change only through `mgmt_add_progress`, which also writes the note.

## 6. Functions (security definer, all in `public`, each checks its permission and the company)

| Function | Does |
|---|---|
| `mgmt_vision_draft(company)` | New draft, copied from the approved version with its values, or blank |
| `mgmt_plan_draft(...)` | Creates a plan (revision 1) |
| `mgmt_revise(entity_type, id)` | Copies an approved version or plan (with objectives, annual plans, initiatives and milestones) into a new draft |
| `mgmt_submit(entity_type, id, comment)` | Draft to submitted, after the checks in 5.6; notifies people who can approve |
| `mgmt_decide(entity_type, id, decision, comment)` | Approves or rejects; approving supersedes the previous approved one. This is the only place that approves, so the workflow engine can call it later |
| `mgmt_archive(entity_type, id, comment)` | Archives |
| `mgmt_add_progress(entity_type, id, status, note)` | Adds a progress note and updates the status |

Each function writes a row to `mgmt_approval_events` (or `mgmt_progress_notes`).

## 7. Permissions and RLS

Existing system, no new one. Three keys, all with company scope:

| Key | Allows |
|---|---|
| `strategy.read` | View approved and superseded records |
| `strategy.manage` | Create and edit drafts, submit, revise, archive, add progress |
| `strategy.approve` | Approve or reject |

- At first, `strategy.approve` is granted to every role that holds `strategy.manage`, so the same people can do both, as agreed. The two can be separated later on the Access control grid with no code change.
- **Grid pages:** "Strategic planning" (read: `strategy.read`, write: `strategy.manage`) and "Strategic plan approval" (write: `strategy.approve`).
- **Read policy** on every table: `private.authorize('strategy.read', company_id)`, and drafts, submitted and rejected rows are visible only to holders of `strategy.manage` or `strategy.approve`. Child tables read through their parent, so they follow its visibility.
- **Write policies:** `strategy.manage`, only while the parent is a draft (also checked by trigger). No delete policy except on draft children.
- **Events and progress notes:** read with `strategy.read`; nobody can insert, update or delete them directly.
- `private.audit()` on every table. `anon` has no access.

## 8. Pages (Management section of the menu)

1. **Vision and mission**
   - Shows the approved version: vision, mission, core values, version number, approved by and on.
   - **New version** opens the draft editor: vision and mission text, a values list (add, remove, reorder), then Submit. Someone who can approve sees Approve and Reject with a comment box.
   - **History:** every version with status, dates, people and comments. Any version opens read-only.
2. **Strategic plans**
   - List: code and revision, title, period (for example FY 2026-27 to 2028-29), status, objective count; filters by status and year.
   - Detail panels: Overview; Objectives (table and form, with "Goals and targets: Not connected" until A4); Annual plans (each year with its initiatives and their milestones); History.
   - Actions by status: Submit, Approve, Reject, Revise, Archive. An approved plan shows **Add progress** on each objective, initiative and milestone.
3. **Initiatives**
   - One list across all approved plans, filtered by year, department, owner and status. Add a progress note from here.

No grey description lines under headings.

## 9. Build order after approval

1. SQL files 60 to 68 and a combined script. I test them on a local database (rules, the frozen-after-approval rule, the permission split, company isolation). **You run them, after seeing the result.**
2. The `strategy` module (types, rules, service, pages), mirroring A2.
3. Menu, routes, the two grid pages.
4. Type check, build and a short checklist for you to click through.

**Done when:** every screen saves and reloads; approved records cannot be changed, only revised; history shows who and when; rules are enforced; A2 still works.

## 10. A2 stays open until you have checked it

A2 is built and builds without errors, and its SQL was tested on a local database. **It has not been manually verified.** Please check, signed in as the administrator:

1. **Organisation:** the Branches, Departments and Employees counts match their own pages, and each department lists the branches ticked on the Departments page.
2. **A department:** set the head and purpose, save, reload. Posted employees appear with their designation and reporting manager from Employees.
3. **Responsibilities:** add, edit and archive one; a "To" date before "From" is refused.
4. **Announcements:** save a draft, publish it, confirm it is locked and numbered ANN-0001, and that another user sees a notification. Try a circular for one department.
5. **Links:** Company profile, Branches and Departments links from the Organisation page open the right pages.
6. **Access:** set Management to Hidden for Store Keeper on Access control; that user loses the menu section.

I will not mark A2 complete until you tell me these pass.

## 11. Decisions needed

1. **Approver different from submitter?** Suggested: yes, except when the company has only one person with `strategy.approve`.
2. **Delete draft rows while drafting?** Suggested: yes (section 5.1). The alternative is archive only.
3. **Notify approvers when something is submitted?** Suggested: yes, with the existing notification feature.
4. **Three menu items** (Vision and mission, Strategic plans, Initiatives)? Suggested: yes.
