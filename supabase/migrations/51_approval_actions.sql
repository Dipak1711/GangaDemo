-- Table: approval_actions (history, never edited), with the approval functions
create table public.approval_actions (
  id bigint generated always as identity primary key,
  instance_id uuid not null references public.workflow_instances (id),
  company_id uuid not null,
  step_no int not null,
  action text not null check (action in ('submitted', 'approved', 'rejected', 'returned', 'resubmitted', 'cancelled')),
  comment text not null default '',
  user_id uuid not null,
  user_name text not null default '',
  at timestamptz not null default now()
);
create index on public.approval_actions (instance_id);

-- Is this person an approver of this step? The requester never approves their own request.
create function private.approves(p_instance uuid, p_step int, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workflow_instances i
    join public.workflow_instance_steps s on s.instance_id = i.id and s.step_no = p_step
    where i.id = p_instance and i.requested_by <> p_user and private.user_in_company(p_user, i.company_id) and (
      (s.approver_type = 'user' and s.user_id = p_user)
      or (s.approver_type = 'role' and exists (
            select 1 from public.user_role_assignments u where u.user_id = p_user and u.role_id = s.role_id and u.company_id = i.company_id
              and u.revoked_at is null and u.valid_from <= current_date and (u.valid_to is null or u.valid_to >= current_date)))
      or (s.approver_type = 'manager' and exists (
            select 1 from public.employees me
            join public.employee_assignments a on a.employee_id = me.id and a.is_primary and a.effective_to is null
            join public.employees boss on boss.id = a.reporting_manager_id
            where me.user_id = i.requested_by and me.company_id = i.company_id and boss.user_id = p_user))
    ))
$$;

create function private.sees_approval(p_instance uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and exists (
    select 1 from public.workflow_instances i where i.id = p_instance and (
      i.requested_by = auth.uid()
      or private.authorize('workflow.manage', i.company_id)
      or exists (select 1 from public.workflow_instance_steps s where s.instance_id = i.id and private.approves(i.id, s.step_no, auth.uid()))))
$$;

create function private.tell_approvers(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; p record;
begin
  select * into i from public.workflow_instances where id = p_instance;
  for p in select id from public.user_profiles where private.approves(i.id, i.current_step, id) loop
    perform private.notify(p.id, i.company_id, 'Approval needed: ' || i.title, '/approvals?id=' || i.id);
  end loop;
end $$;

create function private.record_action(p_instance uuid, p_step int, p_action text, p_comment text) returns void
language sql security definer set search_path = '' as $$
  insert into public.approval_actions (instance_id, company_id, step_no, action, comment, user_id, user_name)
  select i.id, i.company_id, p_step, p_action, coalesce(p_comment, ''), auth.uid(),
         coalesce((select display_name from public.user_profiles where id = auth.uid()), '')
  from public.workflow_instances i where i.id = p_instance
$$;

-- Every step must have somebody able to act, otherwise the request would be stuck.
create function private.check_approvers(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  for s in select step_no, name from public.workflow_instance_steps where instance_id = p_instance order by step_no loop
    if not exists (select 1 from public.user_profiles u where private.approves(p_instance, s.step_no, u.id)) then
      raise exception 'Nobody can approve the step "%". Check the workflow, roles or reporting manager.', s.name;
    end if;
  end loop;
end $$;

create function public.submit_approval(p_workflow uuid, p_title text, p_details text default '', p_amount numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare w public.workflows; v_id uuid;
begin
  select * into w from public.workflows where id = p_workflow and active;
  if w.id is null or not private.is_member(w.company_id) then
    raise exception 'You cannot use this workflow.' using errcode = '42501';
  end if;
  insert into public.workflow_instances (company_id, workflow_id, workflow_name, title, details, amount, requested_by, requested_by_name)
  values (w.company_id, w.id, w.name, p_title, coalesce(p_details, ''), p_amount, auth.uid(),
          coalesce((select display_name from public.user_profiles where id = auth.uid()), ''))
  returning id into v_id;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id, user_id)
  select v_id, w.company_id, row_number() over (order by step_no), name, approver_type, role_id, user_id
  from public.workflow_steps where workflow_id = w.id and (min_amount is null or coalesce(p_amount, 0) >= min_amount);
  if not found then raise exception 'This workflow has no step that applies.'; end if;
  perform private.check_approvers(v_id);
  perform private.record_action(v_id, 1, 'submitted', '');
  perform private.tell_approvers(v_id);
  return v_id;
end $$;

-- p_step is the step the user was looking at, so a double click or a stale screen cannot act twice.
create function public.decide_approval(p_instance uuid, p_step int, p_action text, p_comment text default '')
returns text language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; v_status text;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.status <> 'pending' or i.current_step <> p_step then
    raise exception 'This request has already moved on. Reload the page.';
  end if;
  if not private.approves(i.id, i.current_step, auth.uid()) then
    raise exception 'You are not an approver of this step.' using errcode = '42501';
  end if;
  if p_action not in ('approved', 'rejected', 'returned') then raise exception 'Unknown action.'; end if;
  if p_action <> 'approved' and btrim(coalesce(p_comment, '')) = '' then
    raise exception 'Give a reason when rejecting or returning.';
  end if;
  perform private.record_action(i.id, i.current_step, p_action, p_comment);
  if p_action = 'approved' and exists (select 1 from public.workflow_instance_steps where instance_id = i.id and step_no > i.current_step) then
    update public.workflow_instances set current_step = current_step + 1, updated_at = now() where id = i.id;
    perform private.tell_approvers(i.id);
    return 'pending';
  end if;
  v_status := p_action;
  update public.workflow_instances set status = v_status, updated_at = now() where id = i.id;
  perform private.notify(i.requested_by, i.company_id, 'Request ' || v_status || ': ' || i.title, '/approvals?id=' || i.id);
  return v_status;
end $$;

create function public.resubmit_approval(p_instance uuid, p_title text, p_details text, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.requested_by <> auth.uid() or i.status <> 'returned' or not private.is_member(i.company_id) then
    raise exception 'Only the requester can resubmit a returned request.' using errcode = '42501';
  end if;
  update public.workflow_instances
  set title = p_title, details = coalesce(p_details, ''), amount = p_amount, status = 'pending', current_step = 1, updated_at = now()
  where id = i.id;
  delete from public.workflow_instance_steps where instance_id = i.id;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id, user_id)
  select i.id, i.company_id, row_number() over (order by step_no), name, approver_type, role_id, user_id
  from public.workflow_steps where workflow_id = i.workflow_id and (min_amount is null or coalesce(p_amount, 0) >= min_amount);
  if not found then raise exception 'This workflow has no step that applies.'; end if;
  perform private.check_approvers(i.id);
  perform private.record_action(i.id, 1, 'resubmitted', '');
  perform private.tell_approvers(i.id);
end $$;

create function public.cancel_approval(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.requested_by <> auth.uid() or i.status not in ('pending', 'returned') then
    raise exception 'Only the requester can cancel an open request.' using errcode = '42501';
  end if;
  update public.workflow_instances set status = 'cancelled', updated_at = now() where id = i.id;
  perform private.record_action(i.id, i.current_step, 'cancelled', '');
end $$;

create function public.my_pending_approvals(p_company uuid) returns setof public.workflow_instances
language sql stable security definer set search_path = '' as $$
  select * from public.workflow_instances i
  where i.company_id = p_company and i.status = 'pending' and private.approves(i.id, i.current_step, auth.uid())
  order by i.created_at
$$;

revoke execute on function private.approves(uuid, int, uuid), private.sees_approval(uuid), private.tell_approvers(uuid),
  private.record_action(uuid, int, text, text), private.check_approvers(uuid) from public;
grant execute on function private.sees_approval(uuid) to authenticated;
revoke execute on function public.submit_approval(uuid, text, text, numeric), public.decide_approval(uuid, int, text, text),
  public.resubmit_approval(uuid, text, text, numeric), public.cancel_approval(uuid), public.my_pending_approvals(uuid) from public, anon;
grant execute on function public.submit_approval(uuid, text, text, numeric), public.decide_approval(uuid, int, text, text),
  public.resubmit_approval(uuid, text, text, numeric), public.cancel_approval(uuid), public.my_pending_approvals(uuid) to authenticated;

-- Requests and their history are changed only by the functions above.
alter table public.workflow_instances enable row level security;
revoke all on public.workflow_instances from anon, authenticated;
grant select on public.workflow_instances to authenticated;
create policy read on public.workflow_instances for select to authenticated using (private.sees_approval(id));
alter table public.workflow_instance_steps enable row level security;
revoke all on public.workflow_instance_steps from anon, authenticated;
grant select on public.workflow_instance_steps to authenticated;
create policy read on public.workflow_instance_steps for select to authenticated using (private.sees_approval(instance_id));
alter table public.approval_actions enable row level security;
revoke all on public.approval_actions from anon, authenticated;
grant select on public.approval_actions to authenticated;
create policy read on public.approval_actions for select to authenticated using (private.sees_approval(instance_id));

create trigger audit after insert or update or delete on public.workflow_instances for each row execute function private.audit();
