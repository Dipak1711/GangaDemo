# Management: records inside records (design for approval)

**Status:** Approved with the defaults (4 levels). Built and tested on a local database (files 87 and 88, `supabase/run_part12.sql`). **Run on the live project and checked read-only (columns and triggers present).** Screens are done for strategy, goals, budget categories and meeting agenda; departments already had `parent_id` and a tree check in the database, with no screen change yet.

## 1. What it is

Some Management records can sit under another record of the same kind. A record gets one optional parent. A record with no parent is a top-level item. This is the standard tree layout (one `parent_id` column), so each item is stored once and the tree is built from the links.

## 2. Where it fits

| Area | Table | Tree | Notes |
|---|---|---|---|
| A2 Organisation | `departments` | Department, sub-department | Already the place people expect it. |
| A3 Strategy | `mgmt_plan_objectives` | Objective, sub-objective | Parent must be in the same plan. |
| A3 Strategy | `mgmt_initiatives` | Programme, project | Parent must be in the same plan. |
| A4 Goals | `mgmt_goals` | Company goal, department goal, team goal | A child's level cannot be higher than its parent's. |
| A6 Budgets | `mgmt_budget_categories` | Category, sub-category | Budget lines can only point at a category with no children. |
| A7 Meetings | `mgmt_agenda_items` | Item 3, then 3.1 and 3.2 | Parent must be on the same meeting. |

Not nested: risks, issues, policies, decisions and reports. They already link to each other (issue to risk, action to decision), and a tree adds nothing there.

## 3. Database rules (same style as A3)

- One new column per table: `parent_id uuid`, with a composite foreign key `(parent_id, company_id)` so a parent from another company is impossible.
- A database trigger rejects: a parent in a different company, plan, year or meeting (per table above); a record that is its own parent or a loop (A under B under A); depth deeper than 4 levels.
- A parent cannot be archived while it has active children.
- The approval rules stay as they are. A child belongs to the same plan, goal or budget revision as its parent, so it is frozen with it after submit and copied with it in a revision (the copy keeps the tree shape).
- Roll-ups (progress of a parent from its children, budget totals per category branch) are calculated when read, by a view or function. Nothing derived is stored, so nothing can go out of step.
- Existing rows keep `parent_id = null`, so they remain valid with no data change.
- Column grants and row security follow the existing tables. `parent_id` is writable only where the other content columns are (draft only).

## 4. Screens

- Lists for these areas get an indented tree view with expand and collapse, and a flat view toggle (the current list).
- Each row gets "Add sub-item", which opens the normal form with the parent pre-filled.
- A parent chosen in a form is a drop-down limited to valid parents (same plan, not itself, not its own descendants, depth limit).
- Detail pages show the path (Plan > Objective > Sub-objective) and the children with their status.
- No grey explanatory lines, keeping the current page look.

## 5. Order of work

1. SQL files 87 to 89 (columns, guard trigger, roll-up functions), tested on the local database, then run live after your go-ahead.
2. Service and screen changes, one area at a time: Strategy, then Goals, then Budgets, Agenda, Departments.
3. Type check and build after each area.

## 6. Reuse report

- **Reused tables:** the six existing tables; no new table. `departments.parent_id` and `private.check_department_tree` already existed.
- **Reused logic:** `private.authorize`, the composite company foreign keys, the existing guard and touch triggers, `private.audit`, the A3 approval and revision functions.
- **New:** one column per table, one shared trigger function `private.tree_guard`, plus `goal_tree_guard`, `category_tree_guard`, `budget_line_leaf`, `category_parent_free`. `mgmt_revise` and `mgmt_goal_revise` are replaced with the same body plus the parent copy.
- **Duplicate risk:** none found.
- **Roll-up:** progress statuses are not numbers, so no average is stored. Screens show the tree only; budget totals per branch can be added from the lines when you want them.

## 7. Questions answered by default

1. Is a depth limit of 4 levels right?
2. Should a parent's progress be the average of its children, or stay entered by hand? The design above uses the calculated average and shows the manual value only for items without children.
3. Departments are a company-profile table, not a Management one. Include them?
