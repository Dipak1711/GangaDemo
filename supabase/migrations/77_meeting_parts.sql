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
