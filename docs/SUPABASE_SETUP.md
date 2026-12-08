# Supabase setup

## 1. Create the project

1. Sign up at supabase.com and choose **New project**.
2. Region: **Mumbai**. Set a strong database password and keep it safe.

## 2. Create the tables

Open **SQL Editor**. Paste each file from `supabase/migrations` and select **Run**, one at a time, in number order from `01_setup.sql` to `22_app_settings.sql`.

The order matters, because later tables refer to earlier ones. Run each file once. Stop at the first error and share the message.

**Shortcut:** instead of the 22 files, run `supabase/run_all.sql` once. Use one way or the other, not both.

## 3. Sign-in settings

In **Authentication** settings, turn **off** "Allow new users to sign up".

## 4. First administrator

1. **Authentication → Users → Add user**: enter your email and a password, and mark the email as confirmed.
2. In **SQL Editor**, run this with your email:

```sql
insert into public.system_admins (user_id)
select id from auth.users where email = 'you@example.com';
```

Create users only after step 2, so each one gets a profile.

## 5. Connect the app

Copy `.env.example` to `.env.local` and fill in the two values from the project's API settings.

Never put the **service role (secret) key** or the database password in this file, in the code or in a chat.
