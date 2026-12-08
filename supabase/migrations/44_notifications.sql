-- Table: notifications (written by the database, read by their owner)
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  company_id uuid references public.companies (id),
  title text not null,
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, read_at);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy read on public.notifications for select to authenticated using (user_id = auth.uid() and private.is_active_user());
create policy change on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
