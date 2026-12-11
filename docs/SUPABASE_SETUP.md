# Supabase setup

## 1. Create the project

1. Sign up at supabase.com and choose **New project**.
2. Region: **Mumbai**. Set a strong database password and keep it safe.


## 2. Create the table

Open **SQL Editor**, paste the whole file and select **Run**. Run it once.

| Your project | File to run |
| --- | --- |
| New, with no tables | `supabase/run_all.sql` (all 52 files) |
| Already has files `01` to `22` | `supabase/run_part2.sql` (files `23` to `52`) |

Each file runs as one transaction: if there is an error, nothing is changed. Share the message.

The same SQL is in `supabase/migrations`, one file per table, in number order.

## 3. Sign-in settings

In **Authentication** settings, turn **off** "Allow new users to sign up".

For "Forgot password?" to work, add the app's address under **URL Configuration**. Supabase's built-in email sender is heavily limited, so set up your own SMTP before real use.

## 4. First administrator

1. **Authentication → Users → Add user**: enter your email and a password, and mark the email as confirmed.
2. In **SQL Editor**, run this with your email:

```sql
insert into public.system_admins (user_id)
select id from auth.users where email = 'you@example.com';
```

Create users only after the tables exist, so each one gets a profile.

## 5. Connect the app

Copy `.env.example` to `.env.local` and fill in the two values from the project's API settings:

```env
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
VITE_SUPABASE_LOGIN=true
```

Then restart `npm run dev`. With `VITE_SUPABASE_LOGIN=false` the app runs as the old browser demo.

Never put the **service role (secret) key** or the database password in this file, in the code or in a chat.

## 6. First use

Sign in as the administrator, then in this order:

1. **Companies**: add the company. Departments A–K are created for it.
2. **Branches**, then link departments to each branch.
3. **Designations**.
4. **Employees**, then **Assign post** for each.
5. **Users & access**: give each user a role in a company and link their employee record.
6. **Workflows**: add the approval steps.

## 7. Roles and adding users from the app

In **SQL Editor**, run these once, in order:

1. `supabase/run_part3.sql` (files `53` to `57`: Management tables and the five roles).
2. `supabase/migrations/58_create_user.sql` (lets an administrator add users from the app).
3. `supabase/create_users.sql`, after typing the passwords in the editor (the first five accounts).
4. `supabase/migrations/59_access_pages.sql` (the Access control page list).
5. `supabase/run_part4.sql` (files `60` to `68`: Strategic Planning). Run once.
6. `supabase/run_part5.sql` (69 to 71: Goals), `run_part6.sql` (72 to 75: Performance), `run_part7.sql` to `run_part9.sql` (76 to 82: Meetings, Policies, Risks and Issues), `run_part10.sql` (83 and 84: Budgets), `run_part11.sql` (85 and 86: Dashboard and Reports), `run_part12.sql` (87 and 88: records inside records). Run each once, in order.
7. Department B (Sales): `supabase/run_p1_b_01.sql` (permissions, verticals, lists, customer columns), then `supabase/run_p1_b_02.sql` (customer accounts and the duplicate check), then `supabase/run_p1_b_03.sql` (leads, enquiries, product lines, activities and the status and convert functions), then `run_p1_b_04.sql` (quotations), `run_p1_b_05.sql` (sales orders), `run_p1_b_06.sql` (territories, dealers, tenders), `run_p1_b_07.sql` (campaigns and customer service cases), `run_p1_b_08.sql` (sales summary and target feeding). Run each once, in order. Department D (purchase, supply chain and warehouse): `supabase/run_p1_d_01.sql` to `supabase/run_p1_d_08.sql`, once each, in order (they need Department C's migrations 90 to 105 first). Details in `docs/DEPARTMENT_D_DESIGN.md`.
8. Department G (HR & Administration), after files `89` to `105`: `supabase/run_p2_g_01.sql` (HR permissions, the HR Manager and HR Executive roles, pages, document types, employee profiles and contacts), `run_p2_g_02.sql` (recruitment and hiring), `run_p2_g_03.sql` (onboarding and exit), `run_p2_g_04.sql` (shifts and attendance), `run_p2_g_05.sql` (leave, holidays, overtime and approvals), `run_p2_g_06.sql` (salary structures and payroll inputs), `run_p2_g_07.sql` (training, skills and appraisals), `run_p2_g_08.sql` (helpdesk, the HR summary and the A, B and C links). Run each once, in order. The tables are listed in `docs/G_TABLE_REGISTER.md`.

Later accounts are added in the app: **Users & access → Add user**.
