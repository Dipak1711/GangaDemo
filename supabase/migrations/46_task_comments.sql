-- Table: task_comments
create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  company_id uuid not null,
  body text not null check (btrim(body) <> ''),
  author_name text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index on public.task_comments (task_id);

create function private.on_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.company_id := (select company_id from public.tasks where id = new.task_id);
  new.author_name := coalesce((select display_name from public.user_profiles where id = auth.uid()), '');
  return new;
end $$;
revoke execute on function private.on_comment() from public;
create trigger on_comment before insert on public.task_comments for each row execute function private.on_comment();

alter table public.task_comments enable row level security;
revoke all on public.task_comments from anon, authenticated;
grant select, insert on public.task_comments to authenticated;
create policy read on public.task_comments for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy add on public.task_comments for insert to authenticated with check (exists (select 1 from public.tasks t where t.id = task_id));
