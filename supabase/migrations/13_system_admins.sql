-- Table: system_admins

-- Filled only from the Supabase SQL editor, never from the application.
create table public.system_admins (
  user_id uuid primary key references public.user_profiles (id)
);

alter table public.system_admins enable row level security;
revoke all on public.system_admins from anon, authenticated;

grant select on public.system_admins to authenticated;

create policy read on public.system_admins for select to authenticated using (user_id = auth.uid() or private.is_system_admin());

create trigger audit after insert or update or delete on public.system_admins for each row execute function private.audit();
