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
