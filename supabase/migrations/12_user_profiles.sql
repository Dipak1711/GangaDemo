-- Table: user_profiles

create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  email text not null default '',
  status text not null default 'active' check (status in ('active', 'disabled')),
  active_company_id uuid references public.companies (id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.user_profiles for each row execute function private.touch();

create trigger add_profile after insert on auth.users for each row execute function private.add_profile();

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;

grant select on public.user_profiles to authenticated;

grant update (display_name, active_company_id) on public.user_profiles to authenticated;

create policy read on public.user_profiles for select to authenticated using (id = auth.uid() or private.is_system_admin());

create policy change on public.user_profiles for update to authenticated
  using (id = auth.uid() and private.is_active_user())
  with check (id = auth.uid() and (active_company_id is null or private.is_member(active_company_id)));

create function public.set_user_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_system_admin() or p_user = auth.uid() then
    raise exception 'You are not allowed to change this account.' using errcode = '42501';
  end if;
  update public.user_profiles set status = p_status where id = p_user;
end $$;

revoke execute on function public.set_user_status(uuid, text) from public, anon;

grant execute on function public.set_user_status(uuid, text) to authenticated;

create trigger audit after insert or update or delete on public.user_profiles for each row execute function private.audit();
