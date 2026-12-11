# Department G (HR & Administration): tables, functions and migrations

Naming: migrations are `p2_g_NN_*.sql` (Person 2, Department G) and tables are `p2_g_NN_name`. The run files `supabase/run_p2_g_01.sql` to `run_p2_g_08.sql` wrap each migration in one transaction. Run them once, in order, after files 01–105 and Department B (`p1_b_01` to `p1_b_08`).

Tests run on the local scratch database only:
- `supabase/tests/hr_g_flows.sql`: 66 workflow and visibility checks.
- `supabase/tests/hr_g_forms.sql`: 14 checks that each screen's save is accepted by the grants and row rules.

## Tables

| Table | Purpose | Related to | Key relationships | Migration |
|---|---|---|---|---|
| p2_g_01_employee_profiles | Employment type, HR status (active, inactive, resigned, terminated), probation, confirmation, notice period, work location | G1 | 1:1 `employees` (PK employee_id) | p2_g_01 |
| p2_g_02_employee_contacts | Emergency contacts (private) | G1 | `employees` | p2_g_01 |
| p2_g_03_manpower_requests | Requests for staff (MPR-), with approval | G2; any department head | `departments`, `designations`, `branches` | p2_g_02 |
| p2_g_04_job_openings | Vacancies (JOB-); filled count kept by hiring | G2 | request, `departments`, `designations`, `branches` | p2_g_02 |
| p2_g_05_candidates | Applicants (CAN-), stages, offer; one email per company | G2 | opening; `employees` once hired | p2_g_02 |
| p2_g_06_interviews | Rounds, interviewer, rating, recommendation | G2 | candidate; interviewer is an `employees` row | p2_g_02 |
| p2_g_07_checklist_items | Onboarding and exit checklist items; owner department A–K | G3; H (assets), I (IT), E (finance) | `employees`; separation | p2_g_03 |
| p2_g_08_separations | Resignation, termination, retirement, contract end, absconding (SEP-) | G3 | `employees` | p2_g_03 |
| p2_g_09_shifts | Shift master: times, break, grace, weekly offs, overtime allowed, company default | G5; C | — | p2_g_04 |
| p2_g_10_shift_assignments | Shift for an employee or a whole department (with sub-departments), dated; change requests | G5; C | shift, `employees` or `departments` | p2_g_04 |
| p2_g_11_attendance | One row per employee per day: status, in/out, late, early and extra minutes, source | G4 | `employees`, shift | p2_g_04 |
| p2_g_12_attendance_corrections | Employee requests to correct a day, with approval | G4 | `employees` | p2_g_04 |
| p2_g_13_leave_types | CL, SL, EL, LWP and others: quota, paid, carry forward, half day | G6 | — | p2_g_05 |
| p2_g_14_leave_balances | Opening, allotted and adjustment per employee, type and year | G6 | `employees`, leave type | p2_g_05 |
| p2_g_15_leave_applications | Leave requests; working days worked out; approval writes attendance | G6 | `employees`, leave type | p2_g_05 |
| p2_g_16_holidays | Holiday list, all branches or one branch | G6, G12 | `branches` | p2_g_05 |
| p2_g_17_overtime | Overtime claims (rate 1×, 1.5×, 2×), with approval | G7 | `employees` | p2_g_05 |
| p2_g_18_salary_structures | Basic, payment mode, bank, PAN, UAN, ESIC; dated, a new one ends the old one | G8 (confidential) | `employees` | p2_g_06 |
| p2_g_19_salary_components | Earnings and deductions: fixed or % of basic | G8 | structure | p2_g_06 |
| p2_g_20_payroll_runs | One per month: draft, submitted, approved, sent to Finance | G8, E | — | p2_g_06 |
| p2_g_21_payroll_lines | Monthly inputs per employee: days, leave, overtime, gross, adjustments, net | G8, E | run, `employees`, `documents` (payslip) | p2_g_06 |
| p2_g_22_training_programs | Programmes (TRN-); employees' own entries are proposals | G9; C | `departments` | p2_g_07 |
| p2_g_23_training_participants | Who attends; completion adds a verified skill | G9 | programme, `employees`, `documents` (certificate) | p2_g_07 |
| p2_g_24_employee_skills | Skills, qualifications, certifications, licences; HR verifies | G9; C | `employees`, programme, `documents` | p2_g_07 |
| p2_g_25_appraisal_cycles | Review periods | G10 | — | p2_g_07 |
| p2_g_26_appraisals | Goals, self review, manager review, final rating, approval | G10 (confidential) | cycle, `employees` (employee and reviewer) | p2_g_07 |
| p2_g_27_hr_requests | HR helpdesk requests (HRQ-), confidential flag, assignee | G13 | `employees` | p2_g_08 |
| p2_g_28_hr_request_notes | Conversation and status history; internal notes for handlers | G13 | request | p2_g_08 |

## Reused, not duplicated

| Existing table or service | Used for |
|---|---|
| employees, employee_private, employee_assignments | The one employee master: identity, private details, post, department, designation, reporting manager, history. HR screens use the same records and forms. |
| companies, branches, departments, designations | Organisation masters. Departments A–K are the department tree used for scope and for the B and C team views. |
| documents (+ dropdown_items, section `hr`) | Employee and candidate documents (entity types `employee` and `hr_candidate`), expiry dates, payslips and certificates. 15 HR document types are added to the shared list. |
| mgmt_policies, mgmt_policy_versions, mgmt_policy_acknowledgements | HR policies and the handbook: written and approved in the Management policy register; acknowledged from the HR page. |
| mgmt_announcements | HR notices and circulars. |
| notifications (`private.notify`) | Every approval, assignment and reminder. |
| roles, permissions, role_permissions, user_role_assignments, app_pages | Two roles (HR Manager, HR Executive), 20 `hr.*` permissions and the HR pages in Access control. |
| user_profiles (existing exit trigger) | Completing an exit switches off the leaver's login. |
| mgmt_goals, mgmt_targets, mgmt_target_updates, mgmt_data_sources | HR measures feeding Department A targets. |

## Functions

| Function | What it does |
|---|---|
| p2_g_hire | Turns a selected candidate into an employee, post and profile, after a duplicate check on email and phone. Starts onboarding. |
| p2_g_checklist_start | Adds the standard onboarding (12 items) or exit (8 items) checklist. |
| p2_g_separation_set | Accepts, rejects, withdraws or completes an exit. Completing needs the checklist done and the last day reached. It then closes the post and shift and marks the employee as left. |
| p2_g_attendance_save, p2_g_attendance_month | Daily register (late, early and extra minutes from the shift) and the monthly totals. |
| p2_g_decide | One approve, reject or cancel step for leave, corrections, overtime, shift changes and manpower requests. The approver is the reporting manager or the approve permission, never the requester. |
| p2_g_leave_available, p2_g_leave_allot, p2_g_holidays_announce | Balance left, yearly allotment with carry forward, and holiday notifications. |
| p2_g_payroll_prepare, p2_g_payroll_set | Builds the month's inputs from attendance, leave and overtime. Submit, approve (by someone other than the preparer), reject, and send to Finance. |
| p2_g_appraisal_start, p2_g_appraisal_step | Opens a cycle for current employees (the reviewer is the reporting manager). Self submit, manager submit, approve, return. |
| p2_g_document_reminders | Notifies employees whose documents expire within N days. |
| p2_g_hr_summary | Dashboard figures (counts only, no personal details), for HR, the dashboard and management readers. |
| p2_g_sync_targets | Adds HR readings to approved Department A targets. |
| p2_g_sales_team, p2_g_production_workforce | Department B and C team views from HR data. |

## Protection

| Data | Who can see it |
|---|---|
| Salary, bank details, PAN, UAN and payroll lines | `hr.payroll.*` holders and the employee. An employee sees their own line, and the month it belongs to, only after the payroll is approved. A manager does not see them. Salary and payroll tables have no audit copy, so values are not duplicated into the activity history. |
| Appraisals | `hr.appraisal.read` holders, the employee and the reviewer. Each person can write only their own part (a trigger guard). Approval must be by someone other than the employee and the reviewer. |
| Emergency contacts and identity documents | `employee_private.*` holders and the employee (contacts). Documents follow the existing document visibility rules. |
| Helpdesk requests | Only the requester and the people handling them, confidential ones included. Internal notes are hidden from the requester. |
| Approvals, codes and status changes | Done only through the functions above. Direct status edits are refused. |

## Integrations

**Done (live in this branch):**
- **A (Management):**
  - HR measures (headcount, attendance rate, training hours, exits) are connected data sources, with `p2_g_sync_targets`.
  - `p2_g_hr_summary` is readable with `management.read` / `dashboard.read`.
  - HR policies use the Management policy register; notices use its announcements.
- **B (Sales):** the sales team view (department B tree, with designation, reporting manager, branch, contact and employment type) on HR → Employees → Teams, for Sales to assign leads and accounts to real employees.
- **C (Production):** a Workforce tab in Production Operations showing crew, shift, today's attendance and verified skills for the department C tree. Training proposals and the skill matrix feed crew planning.

**Must wait for the other module (recorded points, no fake links):**
- **D (Stores):** issue of uniforms, safety items and tools at joining, and their return at exit. These are checklist items until D has an issue/return document.
- **E (Finance):** the approved payroll month is handed over as an export, and the run is marked "sent to Finance". When E exists, it should read `p2_g_20_payroll_runs` (status `sent_to_finance`) and `p2_g_21_payroll_lines` for accounting entries, statutory deductions and payment. The final-settlement note on an exit and the finance checklist item are its exit points.
- **F (Legal):** offer letters and employment contracts are kept as documents now. Contract review and disputes should link to the separation and candidate records later.
- **H (Assets):** handing over and recovering assets are checklist items with owner H. H will mark them when its asset register exists.
- **I (IT):** creating and removing email, ERP and system access are checklist items with owner I. ERP login switch-off is already automatic on exit.
- **K (Compliance):** statutory registers (PF, ESI, Shops Act, POSH committee) and compliance training. Programmes with category `compliance` and the documents with expiry are the points K should read.
