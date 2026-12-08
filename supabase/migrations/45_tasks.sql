-- Table: tasks
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department_id uuid,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'blocked', 'completed', 'cancelled')),
  due_date date,
  assigned_to uuid references public.user_profiles (id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.tasks (company_id, status);
create index on public.tasks (assigned_to);

create function private.on_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not private.user_in_company(new.assigned_to, new.company_id) then
    raise exception 'That person has no access to this company.';
  end if;
  new.completed_at := case when new.status = 'completed' then coalesce(new.completed_at, now()) end;
  if tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to then
    perform private.notify(new.assigned_to, new.company_id, 'Task assigned: ' || new.title, '/tasks?id=' || new.id);
  elsif new.status is distinct from old.status then
    perform private.notify(new.created_by, new.company_id, 'Task ' || replace(new.status, '_', ' ') || ': ' || new.title, '/tasks?id=' || new.id);
  end if;
  return new;
end $$;
revoke execute on function private.on_task() from public;
create trigger touch before insert or update on public.tasks for each row execute function private.touch();
create trigger keep_fixed before update on public.tasks for each row execute function private.keep_fixed('company_id');
create trigger zz_on_task before insert or update on public.tasks for each row execute function private.on_task();

alter table public.tasks enable row level security;
revoke all on public.tasks from anon, authenticated;
grant select, insert, update on public.tasks to authenticated;
create policy read on public.tasks for select to authenticated using (
  private.is_member(company_id) and (created_by = auth.uid() or assigned_to = auth.uid() or private.authorize('task.read', company_id, null, department_id)));
create policy add on public.tasks for insert to authenticated with check (private.authorize('task.create', company_id));
create policy change on public.tasks for update to authenticated
  using (private.is_member(company_id) and (created_by = auth.uid() or assigned_to = auth.uid() or private.is_system_admin()))
  with check (private.is_member(company_id));

create trigger audit after insert or update or delete on public.tasks for each row execute function private.audit();
