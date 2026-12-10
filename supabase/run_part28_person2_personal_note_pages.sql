-- Dashboard personal notes, many per user (migration 105). Run once, in order, after run_part27.
begin;

-- ===== 105_person2_personal_note_pages.sql =====
-- Main Menu → Dashboard → Personal notes: many notes per user (like a notes app), each private to its writer.
-- Additive: a new table. The single note kept in personal_notes (migration 104) is copied in once, pinned;
-- personal_notes itself is left as it is.

create table if not exists public.personal_note_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null default '' check (length(body) <= 20000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);
create index if not exists personal_note_pages_user_updated on public.personal_note_pages (user_id, updated_at desc);

drop trigger if exists touch on public.personal_note_pages;
create trigger touch before insert or update on public.personal_note_pages for each row execute function private.touch();

alter table public.personal_note_pages enable row level security;
revoke all on public.personal_note_pages from anon, authenticated;
grant select, delete on public.personal_note_pages to authenticated;
-- user_id is never sent: it defaults to the signed-in user and cannot be changed.
grant insert (body, pinned) on public.personal_note_pages to authenticated;
grant update (body, pinned) on public.personal_note_pages to authenticated;

drop policy if exists own_read on public.personal_note_pages;
drop policy if exists own_add on public.personal_note_pages;
drop policy if exists own_change on public.personal_note_pages;
drop policy if exists own_remove on public.personal_note_pages;
create policy own_read on public.personal_note_pages for select to authenticated using (user_id = auth.uid() and private.is_active_user());
create policy own_add on public.personal_note_pages for insert to authenticated with check (user_id = auth.uid() and private.is_active_user());
create policy own_change on public.personal_note_pages for update to authenticated using (user_id = auth.uid() and private.is_active_user()) with check (user_id = auth.uid());
create policy own_remove on public.personal_note_pages for delete to authenticated using (user_id = auth.uid() and private.is_active_user());

-- Copy each user's existing single note in once, keeping its dates (the touch trigger would set them to now).
alter table public.personal_note_pages disable trigger touch;
insert into public.personal_note_pages (user_id, body, pinned, created_at, created_by, updated_at, updated_by)
select n.user_id, n.body, true, n.created_at, n.user_id, n.updated_at, n.user_id
from public.personal_notes n
where btrim(n.body) <> ''
  and not exists (select 1 from public.personal_note_pages p where p.user_id = n.user_id);
alter table public.personal_note_pages enable trigger touch;

commit;
