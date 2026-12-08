-- Table: user_role_assignments

-- Roles are revoked, never deleted, so the history stays.
create table public.user_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.user_profiles (id),
  role_id uuid not null references public.roles (id),
  company_id uuid not null references public.companies (id),
  valid_from date not null default current_date,
  valid_to date,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_by uuid,
  revoked_at timestamptz,
  check (valid_to is null or valid_to >= valid_from)
);

create unique index one_live_role on public.user_role_assignments (user_id, role_id, company_id) where revoked_at is null;

create index on public.user_role_assignments (user_id, company_id);

alter table public.user_role_assignments enable row level security;
revoke all on public.user_role_assignments from anon, authenticated;

grant select on public.user_role_assignments to authenticated;

create policy read on public.user_role_assignments for select to authenticated
  using (user_id = auth.uid() or private.authorize('role.assign', company_id));

-- Nobody can grant themselves anything, or grant more than they hold.
create function public.grant_role(p_user uuid, p_role uuid, p_company uuid, p_valid_to date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_user = auth.uid() then
    raise exception 'You cannot change your own roles.' using errcode = '42501';
  end if;
  if not private.is_system_admin() and (
    not private.authorize('role.assign', p_company)
    or exists (
      select 1 from public.role_permissions wanted
      where wanted.role_id = p_role and not exists (
        select 1
        from public.user_role_assignments ura
        join public.role_permissions held on held.role_id = ura.role_id
        where ura.user_id = auth.uid() and ura.company_id = p_company and ura.revoked_at is null
          and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)
          and held.permission_key = wanted.permission_key
          and (held.scope = 'company' or held.scope = wanted.scope)
      )
    )
  ) then
    raise exception 'You are not allowed to grant this role.' using errcode = '42501';
  end if;

  insert into public.user_role_assignments (user_id, role_id, company_id, valid_to, granted_by)
  values (p_user, p_role, p_company, p_valid_to, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.revoke_role(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.user_role_assignments;
begin
  select * into v from public.user_role_assignments where id = p_assignment and revoked_at is null;
  if v.id is null or v.user_id = auth.uid() or not private.authorize('role.assign', v.company_id) then
    raise exception 'You are not allowed to remove this role.' using errcode = '42501';
  end if;
  update public.user_role_assignments set revoked_at = now(), revoked_by = auth.uid() where id = p_assignment;
end $$;

revoke execute on function public.grant_role(uuid, uuid, uuid, date) from public, anon;

revoke execute on function public.revoke_role(uuid) from public, anon;

grant execute on function public.grant_role(uuid, uuid, uuid, date) to authenticated;

grant execute on function public.revoke_role(uuid) to authenticated;

create trigger audit after insert or update or delete on public.user_role_assignments for each row execute function private.audit();
