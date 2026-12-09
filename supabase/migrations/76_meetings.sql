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
