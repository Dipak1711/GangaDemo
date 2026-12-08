# Supabase setup

## 1. Create the project

1. Sign up at supabase.com and choose **New project**.
2. Region: **Mumbai**. Set a strong database password and keep it safe.

## 2. Create the tables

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

1. `supabase/run_part3.sql` (files `100` to `104`: Management tables and the five roles).
2. `supabase/migrations/105_create_user.sql` (lets an administrator add users from the app).
3. `supabase/create_users.sql`, after typing the passwords in the editor (the first five accounts).

Later accounts are added in the app: **Users & access → Add user**.
