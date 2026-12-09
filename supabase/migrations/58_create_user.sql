-- Adding a user from the app (Users & access → Add user). Only an administrator may call it.
-- Everything happens together: if any part fails, no account is left behind.
create function public.create_user(p_email text, p_password text, p_name text, p_role uuid, p_company uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_role text;
  v_user uuid := gen_random_uuid();
begin
  if not private.is_system_admin() then
    raise exception 'Only an administrator can add users.' using errcode = '42501';
  end if;
  if v_name = '' then raise exception 'Enter the name.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Use a password of at least 8 characters.'; end if;
  select name into v_role from public.roles where id = p_role;
  if v_role is null then raise exception 'Choose a role.'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'Choose a company.'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'A user with this email already exists.';
  end if;

  -- The empty text values matter: sign-in fails if these are left null.
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('display_name', v_name), now(), now(),
    '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    gen_random_uuid(), v_user, v_user::text,
    jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true),
    'email', null, now(), now()
  );

  -- The profile was made by the trigger on auth.users.
  insert into public.user_role_assignments (user_id, role_id, company_id, granted_by) values (v_user, p_role, p_company, auth.uid());
  if v_role = 'Administrator' then
    insert into public.system_admins (user_id) values (v_user);
  end if;
  return v_user;
end $$;

revoke execute on function public.create_user(text, text, text, uuid, uuid) from public, anon;
grant execute on function public.create_user(text, text, text, uuid, uuid) to authenticated;
