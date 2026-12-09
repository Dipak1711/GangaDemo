-- Creates the five sign-in accounts with their roles. Run in the Supabase SQL Editor after run_part3.sql.
-- 1. Type a password (8 or more characters) for each account in the list below.
-- 2. Run. Accounts that already exist keep their password; running again is safe.
-- Do not save or commit this file with real passwords in it.
do $$
declare
  v_company_name text := 'Ganga Agro Machinery Pvt. Ltd.'; -- used only if there is no company yet
  p record;
  v_user uuid;
begin
  if not exists (select 1 from public.roles where name = 'Administrator') then
    raise exception 'Run run_part3.sql first.';
  end if;
  if not exists (select 1 from public.companies) then
    insert into public.companies (code, name) values ('', v_company_name);
  end if;

  for p in
    select * from (values
      ('admin@gangaagro.example',    '', 'Administrator'),
      ('sales@gangaagro.example',    '', 'Sales Manager'),
      ('accounts@gangaagro.example', '', 'Accountant'),
      ('store@gangaagro.example',    '', 'Store Keeper'),
      ('director@gangaagro.example', '', 'Director')
    ) as t (email, password, role_name)
  loop
    select id into v_user from auth.users where email = p.email;

    if v_user is null then
      if length(p.password) < 8 then
        raise exception 'Type a password of 8 or more characters for %.', p.email;
      end if;
      v_user := gen_random_uuid();
      -- The empty text values matter: sign-in fails if these are left null.
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new
      ) values (
        '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', p.email,
        extensions.crypt(p.password, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', jsonb_build_object('display_name', p.role_name), now(), now(),
        '', '', '', ''
      );
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (
        gen_random_uuid(), v_user, v_user::text,
        jsonb_build_object('sub', v_user::text, 'email', p.email, 'email_verified', true),
        'email', now(), now(), now()
      );
    end if;

    -- The role, in every company.
    insert into public.user_role_assignments (user_id, role_id, company_id)
    select v_user, r.id, c.id
    from public.roles r cross join public.companies c
    where r.name = p.role_name and not exists (
      select 1 from public.user_role_assignments a
      where a.user_id = v_user and a.role_id = r.id and a.company_id = c.id and a.revoked_at is null);

    if p.role_name = 'Administrator' then
      insert into public.system_admins (user_id) values (v_user) on conflict do nothing;
    end if;
  end loop;
end $$;

select u.email, r.name as role, c.name as company
from public.user_role_assignments a
join public.user_profiles u on u.id = a.user_id
join public.roles r on r.id = a.role_id
join public.companies c on c.id = a.company_id
where a.revoked_at is null
order by 1;
