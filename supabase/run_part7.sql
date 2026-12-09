-- Files 76 to 78 (A7 Meetings and Decisions), for a project that already has files 01 to 75. Run once.
begin;

-- ===== 76_meetings.sql =====
-- A7 Meetings and Decisions: permissions and meetings.
insert into public.permissions (key, description) values
  ('meeting.read', 'View meetings, decisions and actions'),
  ('meeting.manage', 'Schedule meetings, record minutes, decisions and actions'),
  ('meeting.approve_minutes', 'Approve or return meeting minutes');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('meeting.read'), ('meeting.manage'), ('meeting.approve_minutes')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

create table public.mgmt_meetings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  title text not null check (btrim(title) <> ''),
  kind text not null default 'management' check (kind in ('board', 'management', 'review', 'other')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text not null default '',
  department_id uuid,
  confidential boolean not null default false,
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled')),
  cancel_reason text,
  minutes text not null default '',
  minutes_status text not null default 'none' check (minutes_status in ('none', 'draft', 'submitted', 'approved')),
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (ends_at > starts_at),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.mgmt_meetings (company_id, starts_at);

-- Attendance decides who sees a confidential meeting.
create function private.is_attendee(p_meeting uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.mgmt_meeting_attendees a
    join public.employees e on e.id = a.employee_id
    where a.meeting_id = p_meeting and e.user_id = auth.uid());
end $$;
revoke execute on function private.is_attendee(uuid) from public;
grant execute on function private.is_attendee(uuid) to authenticated;

create function private.on_meeting() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then return new; end if;
  if current_user = 'authenticated' then
    if new.status is distinct from old.status or new.minutes_status is distinct from old.minutes_status then
      raise exception 'That change of status is not allowed.';
    end if;
    if old.status <> 'scheduled' and (new.title, new.kind, new.starts_at, new.ends_at, new.location, new.department_id, new.confidential)
       is distinct from (old.title, old.kind, old.starts_at, old.ends_at, old.location, old.department_id, old.confidential) then
      raise exception 'The details of a meeting that has been held or cancelled cannot be changed.';
    end if;
    if new.minutes is distinct from old.minutes then
      if old.status <> 'held' or old.minutes_status not in ('none', 'draft') then
        raise exception 'The minutes cannot be changed now.';
      end if;
      if btrim(new.minutes) <> '' then new.minutes_status := 'draft'; end if;
    end if;
  end if;
  return new;
end $$;
create function private.meeting_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('meeting:' || new.company_id, 'MTG-', 4);
  return new;
end $$;
revoke execute on function private.on_meeting(), private.meeting_code() from public;
grant execute on function private.on_meeting(), private.meeting_code() to authenticated;

create trigger touch before insert or update on public.mgmt_meetings for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_meetings for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.mgmt_meetings for each row execute function private.meeting_code();
create trigger zz_meeting before insert or update on public.mgmt_meetings for each row execute function private.on_meeting();

alter table public.mgmt_meetings enable row level security;
revoke all on public.mgmt_meetings from anon, authenticated;
grant select on public.mgmt_meetings to authenticated;
grant insert (company_id, title, kind, starts_at, ends_at, location, department_id, confidential) on public.mgmt_meetings to authenticated;
grant update (title, kind, starts_at, ends_at, location, department_id, confidential, minutes) on public.mgmt_meetings to authenticated;
create policy read on public.mgmt_meetings for select to authenticated using (
  private.authorize('meeting.manage', company_id, null, department_id)
  or (private.authorize('meeting.read', company_id, null, department_id) and (not confidential or private.is_attendee(id))));
create policy add on public.mgmt_meetings for insert to authenticated with check (private.authorize('meeting.manage', company_id, null, department_id));
create policy change on public.mgmt_meetings for update to authenticated
  using (private.authorize('meeting.manage', company_id, null, department_id)) with check (private.authorize('meeting.manage', company_id, null, department_id));

create trigger audit after insert or update or delete on public.mgmt_meetings for each row execute function private.audit();

-- ===== 77_meeting_parts.sql =====
-- A7: attendees, agenda, decisions and the follow-up actions (which are ordinary tasks).
create table public.mgmt_meeting_attendees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  meeting_id uuid not null,
  employee_id uuid not null,
  role text not null default 'required' check (role in ('chair', 'secretary', 'required', 'optional')),
  attended boolean,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (meeting_id, employee_id),
  foreign key (meeting_id, company_id) references public.mgmt_meetings (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);

create table public.mgmt_agenda_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  meeting_id uuid not null,
  sort_order int not null default 0,
  title text not null check (btrim(title) <> ''),
  owner_employee_id uuid,
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (meeting_id, company_id) references public.mgmt_meetings (id, company_id),
  foreign key (owner_employee_id, company_id) references public.employees (id, company_id)
);

create table public.mgmt_decisions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  meeting_id uuid not null,
  agenda_item_id uuid,
  text text not null check (btrim(text) <> ''),
  owner_employee_id uuid,
  due_date date,
  status text not null default 'open' check (status in ('open', 'done', 'dropped')),
  closed_on date,
  closing_note text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (meeting_id, company_id) references public.mgmt_meetings (id, company_id),
  foreign key (agenda_item_id, company_id) references public.mgmt_agenda_items (id, company_id),
  foreign key (owner_employee_id, company_id) references public.employees (id, company_id)
);
create index on public.mgmt_decisions (company_id, status);

create table public.mgmt_decision_actions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  decision_id uuid not null,
  task_id uuid not null references public.tasks (id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (task_id),
  foreign key (decision_id, company_id) references public.mgmt_decisions (id, company_id)
);

-- Attendees, agenda and decisions follow the meeting: no changes after the meeting is cancelled or the minutes are approved.
create function private.meeting_part_guard() returns trigger
language plpgsql set search_path = '' as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end); m record;
begin
  select * into m from public.mgmt_meetings where id = (r ->> 'meeting_id')::uuid;
  if current_user = 'authenticated' then
    if m.status = 'cancelled' then raise exception 'This meeting was cancelled.'; end if;
    if m.minutes_status in ('submitted', 'approved') and tg_table_name <> 'mgmt_decisions' then raise exception 'The minutes have been submitted, so this cannot be changed.'; end if;
    if tg_table_name = 'mgmt_decisions' then
      if tg_op = 'INSERT' and m.status <> 'held' then raise exception 'Decisions are recorded once the meeting has been held.'; end if;
      if tg_op = 'UPDATE' then
        if new.status is distinct from old.status then raise exception 'That change of status is not allowed.'; end if;
      end if;
    elsif tg_table_name = 'mgmt_meeting_attendees' then
      if tg_op = 'UPDATE' then
        if new.attended is distinct from old.attended and m.status <> 'held' then raise exception 'Attendance is recorded after the meeting has been held.'; end if;
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create function private.on_attendee() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m public.mgmt_meetings; u uuid;
begin
  select * into m from public.mgmt_meetings where id = new.meeting_id;
  select user_id into u from public.employees where id = new.employee_id;
  perform private.notify(u, new.company_id, 'Meeting invitation: ' || m.code || ' ' || m.title, '/management/meetings?id=' || m.id);
  return new;
end $$;
create function private.on_decision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then return new; end if;
  if current_user = 'authenticated' and new.text is distinct from old.text
     and exists (select 1 from public.mgmt_meetings where id = new.meeting_id and minutes_status = 'approved') then
    raise exception 'The minutes are approved, so the decision text cannot be changed.';
  end if;
  return new;
end $$;
create function private.decision_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('decision:' || new.company_id, 'DEC-', 4);
  return new;
end $$;
revoke execute on function private.meeting_part_guard(), private.on_attendee(), private.on_decision(), private.decision_code() from public;
grant execute on function private.meeting_part_guard(), private.on_attendee(), private.on_decision(), private.decision_code() to authenticated;

create trigger touch before insert or update on public.mgmt_meeting_attendees for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_meeting_attendees for each row execute function private.keep_fixed('company_id', 'meeting_id', 'employee_id');
create trigger zz_guard before insert or update or delete on public.mgmt_meeting_attendees for each row execute function private.meeting_part_guard();
create trigger zz_invite after insert on public.mgmt_meeting_attendees for each row execute function private.on_attendee();
create trigger touch before insert or update on public.mgmt_agenda_items for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_agenda_items for each row execute function private.keep_fixed('company_id', 'meeting_id');
create trigger zz_guard before insert or update or delete on public.mgmt_agenda_items for each row execute function private.meeting_part_guard();
create trigger touch before insert or update on public.mgmt_decisions for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_decisions for each row execute function private.keep_fixed('company_id', 'code', 'meeting_id');
create trigger zz_guard before insert or update on public.mgmt_decisions for each row execute function private.meeting_part_guard();
create trigger zz_code before insert on public.mgmt_decisions for each row execute function private.decision_code();
create trigger zz_decision before update on public.mgmt_decisions for each row execute function private.on_decision();

-- A meeting can be seen by those who can see its parts.
alter table public.mgmt_meeting_attendees enable row level security;
alter table public.mgmt_agenda_items enable row level security;
alter table public.mgmt_decisions enable row level security;
alter table public.mgmt_decision_actions enable row level security;
revoke all on public.mgmt_meeting_attendees, public.mgmt_agenda_items, public.mgmt_decisions, public.mgmt_decision_actions from anon, authenticated;
grant select, insert, update, delete on public.mgmt_meeting_attendees, public.mgmt_agenda_items to authenticated;
grant select on public.mgmt_decisions, public.mgmt_decision_actions to authenticated;
grant insert (company_id, meeting_id, agenda_item_id, text, owner_employee_id, due_date) on public.mgmt_decisions to authenticated;
grant update (agenda_item_id, text, owner_employee_id, due_date) on public.mgmt_decisions to authenticated;

create policy read on public.mgmt_meeting_attendees for select to authenticated using (exists (select 1 from public.mgmt_meetings m where m.id = meeting_id));
create policy add on public.mgmt_meeting_attendees for insert to authenticated with check (private.authorize('meeting.manage', company_id));
create policy change on public.mgmt_meeting_attendees for update to authenticated using (private.authorize('meeting.manage', company_id)) with check (private.authorize('meeting.manage', company_id));
create policy remove on public.mgmt_meeting_attendees for delete to authenticated using (private.authorize('meeting.manage', company_id));
create policy read on public.mgmt_agenda_items for select to authenticated using (exists (select 1 from public.mgmt_meetings m where m.id = meeting_id));
create policy add on public.mgmt_agenda_items for insert to authenticated with check (private.authorize('meeting.manage', company_id));
create policy change on public.mgmt_agenda_items for update to authenticated using (private.authorize('meeting.manage', company_id)) with check (private.authorize('meeting.manage', company_id));
create policy remove on public.mgmt_agenda_items for delete to authenticated using (private.authorize('meeting.manage', company_id));
create policy read on public.mgmt_decisions for select to authenticated using (exists (select 1 from public.mgmt_meetings m where m.id = meeting_id));
create policy add on public.mgmt_decisions for insert to authenticated with check (private.authorize('meeting.manage', company_id));
create policy change on public.mgmt_decisions for update to authenticated using (private.authorize('meeting.manage', company_id)) with check (private.authorize('meeting.manage', company_id));
create policy read on public.mgmt_decision_actions for select to authenticated using (exists (select 1 from public.mgmt_decisions d where d.id = decision_id));

create trigger audit after insert or update or delete on public.mgmt_meeting_attendees for each row execute function private.audit();
create trigger audit after insert or update or delete on public.mgmt_agenda_items for each row execute function private.audit();
create trigger audit after insert or update or delete on public.mgmt_decisions for each row execute function private.audit();
create trigger audit after insert on public.mgmt_decision_actions for each row execute function private.audit();

-- ===== 78_meeting_workflow.sql =====
-- A7: holding and cancelling meetings, approving the minutes, closing decisions, follow-up actions, and the Access control pages.
create function public.mgmt_meeting_status(p_id uuid, p_status text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare m public.mgmt_meetings;
begin
  if p_status not in ('held', 'cancelled') then raise exception 'A meeting can be marked held or cancelled.'; end if;
  select * into m from public.mgmt_meetings where id = p_id for update;
  if m.id is null or not private.authorize('meeting.manage', m.company_id, null, m.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if m.status <> 'scheduled' then raise exception 'Only a scheduled meeting can be changed.'; end if;
  if p_status = 'held' and m.starts_at > now() then raise exception 'The meeting has not started yet.'; end if;
  if p_status = 'cancelled' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for cancelling.'; end if;
  update public.mgmt_meetings set status = p_status, cancel_reason = case when p_status = 'cancelled' then p_comment end where id = m.id;
end $$;

create function public.mgmt_minutes_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare m public.mgmt_meetings; u uuid;
begin
  select * into m from public.mgmt_meetings where id = p_id for update;
  if m.id is null or not private.authorize('meeting.manage', m.company_id, null, m.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if m.status <> 'held' then raise exception 'Minutes belong to a meeting that has been held.'; end if;
  if m.minutes_status <> 'draft' or btrim(m.minutes) = '' then raise exception 'Write the minutes first.'; end if;
  update public.mgmt_meetings set minutes_status = 'submitted', submitted_at = now(), submitted_by = auth.uid() where id = m.id;
  perform private.strategy_event(m.company_id, 'meeting_minutes', m.id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(m.company_id, 'meeting.approve_minutes') loop
    perform private.notify(u, m.company_id, 'Minutes for approval: ' || m.code || ' ' || m.title, '/management/meetings?id=' || m.id);
  end loop;
end $$;

create function public.mgmt_minutes_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare m public.mgmt_meetings;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Say what needs to change.'; end if;
  select * into m from public.mgmt_meetings where id = p_id for update;
  if m.id is null or not private.authorize('meeting.approve_minutes', m.company_id, null, m.department_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if m.minutes_status <> 'submitted' then raise exception 'Only submitted minutes can be decided.'; end if;
  if m.submitted_by = auth.uid() and exists (select 1 from private.mgmt_approvers(m.company_id, 'meeting.approve_minutes') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted them must approve or return the minutes.' using errcode = '42501';
  end if;
  update public.mgmt_meetings set minutes_status = case when p_decision = 'approved' then 'approved' else 'draft' end,
    decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = m.id;
  perform private.strategy_event(m.company_id, 'meeting_minutes', m.id, case when p_decision = 'approved' then 'approved' else 'returned' end, p_comment);
  perform private.notify(m.submitted_by, m.company_id, case when p_decision = 'approved' then 'Minutes approved: ' else 'Minutes returned: ' end || m.code || ' ' || m.title, '/management/meetings?id=' || m.id);
end $$;

create function public.mgmt_decision_close(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.mgmt_decisions; m public.mgmt_meetings;
begin
  if p_status not in ('done', 'dropped') then raise exception 'A decision can be marked done or dropped.'; end if;
  select * into d from public.mgmt_decisions where id = p_id for update;
  select * into m from public.mgmt_meetings where id = d.meeting_id;
  if d.id is null or not private.authorize('meeting.manage', d.company_id, null, m.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if d.status <> 'open' then raise exception 'This decision is already closed.'; end if;
  if btrim(coalesce(p_note, '')) = '' then raise exception 'Say how it was closed.'; end if;
  update public.mgmt_decisions set status = p_status, closed_on = current_date, closing_note = p_note where id = d.id;
end $$;

-- A follow-up action is an ordinary task, so it appears in the assignee's Tasks.
create function public.mgmt_decision_action(p_decision uuid, p_title text, p_assignee uuid, p_due date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.mgmt_decisions; m public.mgmt_meetings; t uuid;
begin
  select * into d from public.mgmt_decisions where id = p_decision;
  select * into m from public.mgmt_meetings where id = d.meeting_id;
  if d.id is null or not private.authorize('meeting.manage', d.company_id, null, m.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if d.status <> 'open' then raise exception 'Actions can only be added to an open decision.'; end if;
  if btrim(coalesce(p_title, '')) = '' then raise exception 'Describe the action.'; end if;
  if p_due is not null and p_due < current_date then raise exception 'The due date cannot be in the past.'; end if;
  insert into public.tasks (company_id, department_id, title, description, due_date, assigned_to)
  values (d.company_id, m.department_id, p_title, 'From decision ' || d.code || ' (meeting ' || m.code || ')', p_due, p_assignee) returning id into t;
  insert into public.mgmt_decision_actions (company_id, decision_id, task_id) values (d.company_id, d.id, t);
  perform private.notify(p_assignee, d.company_id, 'Action assigned: ' || p_title, '/tasks');
  return t;
end $$;
revoke execute on function public.mgmt_meeting_status(uuid, text, text), public.mgmt_minutes_submit(uuid, text), public.mgmt_minutes_decide(uuid, text, text),
  public.mgmt_decision_close(uuid, text, text), public.mgmt_decision_action(uuid, text, uuid, date) from public, anon;
grant execute on function public.mgmt_meeting_status(uuid, text, text), public.mgmt_minutes_submit(uuid, text), public.mgmt_minutes_decide(uuid, text, text),
  public.mgmt_decision_close(uuid, text, text), public.mgmt_decision_action(uuid, text, uuid, date) to authenticated;

create or replace function private.mgmt_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'vision_version' then exists (select 1 from public.mgmt_vision_versions where id = p_id)
    when 'strategic_plan' then exists (select 1 from public.mgmt_strategic_plans where id = p_id)
    when 'goal' then exists (select 1 from public.mgmt_goals where id = p_id)
    when 'perf_review' then exists (select 1 from public.mgmt_perf_reviews where id = p_id)
    when 'meeting_minutes' then exists (select 1 from public.mgmt_meetings where id = p_id)
    else false end;
end $$;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('meetings', 'Management', 'Meetings and decisions', 27, 'meeting.read'),
  ('minutes-approval', 'Management', 'Minutes approval', 28, null);
insert into public.page_permissions (page_key, permission_key) values
  ('meetings', 'meeting.read'), ('meetings', 'meeting.manage'),
  ('minutes-approval', 'meeting.approve_minutes');

commit;
