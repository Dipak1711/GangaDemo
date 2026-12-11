-- Dashboard personal calendar reminders + personal note (migration 104). Run once, in order, after run_part26.
begin;

-- ===== 104_person2_personal_reminders_personal_notes.sql =====
-- Main Menu → Dashboard: a personal task / reminder calendar and a personal note.
-- Both belong to one signed-in user and nobody else can read or change them (not even admins).
-- Purely additive: two new tables, no existing table is changed.

-- Table: personal_reminders (calendar tasks, meetings, delivery reminders)
create table if not exists public.personal_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  kind text not null default 'task' check (kind in ('task', 'meeting', 'delivery', 'reminder')),
  due_date date not null,
  due_time time,
  note text not null default '' check (length(note) <= 2000),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);
create index if not exists personal_reminders_user_due on public.personal_reminders (user_id, due_date);

drop trigger if exists touch on public.personal_reminders;
create trigger touch before insert or update on public.personal_reminders for each row execute function private.touch();

alter table public.personal_reminders enable row level security;
revoke all on public.personal_reminders from anon, authenticated;
grant select, delete on public.personal_reminders to authenticated;
-- user_id is never sent: it defaults to the signed-in user and cannot be changed.
grant insert (title, kind, due_date, due_time, note, done_at) on public.personal_reminders to authenticated;
grant update (title, kind, due_date, due_time, note, done_at) on public.personal_reminders to authenticated;

drop policy if exists own_read on public.personal_reminders;
drop policy if exists own_add on public.personal_reminders;
drop policy if exists own_change on public.personal_reminders;
drop policy if exists own_remove on public.personal_reminders;
create policy own_read on public.personal_reminders for select to authenticated using (user_id = auth.uid() and private.is_active_user());
create policy own_add on public.personal_reminders for insert to authenticated with check (user_id = auth.uid() and private.is_active_user());
create policy own_change on public.personal_reminders for update to authenticated using (user_id = auth.uid() and private.is_active_user()) with check (user_id = auth.uid());
create policy own_remove on public.personal_reminders for delete to authenticated using (user_id = auth.uid() and private.is_active_user());

-- Table: personal_notes (one highlighted note per user)
create table if not exists public.personal_notes (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  body text not null default '' check (length(body) <= 5000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

drop trigger if exists touch on public.personal_notes;
create trigger touch before insert or update on public.personal_notes for each row execute function private.touch();

alter table public.personal_notes enable row level security;
revoke all on public.personal_notes from anon, authenticated;
grant select on public.personal_notes to authenticated;
grant insert (body) on public.personal_notes to authenticated;
grant update (body) on public.personal_notes to authenticated;

drop policy if exists own_read on public.personal_notes;
drop policy if exists own_add on public.personal_notes;
drop policy if exists own_change on public.personal_notes;
create policy own_read on public.personal_notes for select to authenticated using (user_id = auth.uid() and private.is_active_user());
create policy own_add on public.personal_notes for insert to authenticated with check (user_id = auth.uid() and private.is_active_user());
create policy own_change on public.personal_notes for update to authenticated using (user_id = auth.uid() and private.is_active_user()) with check (user_id = auth.uid());

commit;
