-- A8: acknowledgements (append-only), the functions that move versions between statuses, history visibility, and the Access control pages.
create table public.mgmt_policy_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  version_id uuid not null,
  employee_id uuid not null,
  acknowledged_at timestamptz not null default now(),
  unique (version_id, employee_id),
  foreign key (version_id, company_id) references public.mgmt_policy_versions (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create trigger zz_append_only before update or delete on public.mgmt_policy_acknowledgements for each row execute function private.strategy_append_only();

alter table public.mgmt_policy_acknowledgements enable row level security;
revoke all on public.mgmt_policy_acknowledgements from anon, authenticated;
grant select on public.mgmt_policy_acknowledgements to authenticated;
create policy read on public.mgmt_policy_acknowledgements for select to authenticated using (
  private.authorize('policy.manage', company_id)
  or private.owns(employee_id));
create trigger audit after insert on public.mgmt_policy_acknowledgements for each row execute function private.audit();

-- Is the person in the audience of a policy? (everyone when no department is named)
create function private.in_policy_audience(p_policy uuid, p_employee uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare a uuid;
begin
  select audience_department_id into a from public.mgmt_policies where id = p_policy;
  if a is null then return true; end if;
  return exists (select 1 from public.employee_assignments x where x.employee_id = p_employee and x.department_id = a
                 and x.effective_from <= current_date and (x.effective_to is null or x.effective_to >= current_date));
end $$;
revoke execute on function private.in_policy_audience(uuid, uuid) from public;
grant execute on function private.in_policy_audience(uuid, uuid) to authenticated;

-- A new draft: a copy of the approved version, or a blank first version.
create function public.mgmt_policy_version_draft(p_policy uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.mgmt_policies; src public.mgmt_policy_versions; nid uuid;
begin
  select * into p from public.mgmt_policies where id = p_policy;
  if p.id is null or not private.authorize('policy.manage', p.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if p.archived_at is not null then raise exception 'This item is archived.'; end if;
  if exists (select 1 from public.mgmt_policy_versions where policy_id = p.id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a version waiting for approval already exists.';
  end if;
  select * into src from public.mgmt_policy_versions where policy_id = p.id and status = 'approved';
  insert into public.mgmt_policy_versions (company_id, policy_id, summary, body, document_id)
  values (p.company_id, p.id, coalesce(src.summary, ''), coalesce(src.body, ''), src.document_id) returning id into nid;
  perform private.strategy_event(p.company_id, 'policy_version', nid, 'created', '');
  return nid;
end $$;

create function public.mgmt_policy_submit(p_version uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_policy_versions; p public.mgmt_policies; u uuid;
begin
  select * into v from public.mgmt_policy_versions where id = p_version for update;
  if v.id is null or not private.authorize('policy.manage', v.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  select * into p from public.mgmt_policies where id = v.policy_id;
  if v.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  if btrim(v.body) = '' and v.document_id is null then raise exception 'Write the text or attach the controlled document.'; end if;
  if v.effective_from is null then raise exception 'Choose the date it takes effect.'; end if;
  if v.effective_from < current_date then raise exception 'The effective date cannot be in the past.'; end if;
  update public.mgmt_policy_versions set status = 'submitted', submitted_at = now(), submitted_by = auth.uid() where id = v.id;
  perform private.strategy_event(v.company_id, 'policy_version', v.id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(v.company_id, 'policy.approve') loop
    perform private.notify(u, v.company_id, 'For approval: ' || p.code || ' ' || p.title || ' version ' || v.version_no, '/management/policies?id=' || p.id);
  end loop;
end $$;

create function public.mgmt_policy_decide(p_version uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_policy_versions; p public.mgmt_policies; r record; eff date;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into v from public.mgmt_policy_versions where id = p_version for update;
  if v.id is null or not private.authorize('policy.approve', v.company_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  select * into p from public.mgmt_policies where id = v.policy_id;
  if v.status <> 'submitted' then raise exception 'Only a submitted version can be decided.'; end if;
  if v.submitted_by = auth.uid() and exists (select 1 from private.mgmt_approvers(v.company_id, 'policy.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  if p_decision = 'approved' then
    eff := greatest(v.effective_from, current_date);
    update public.mgmt_policy_versions set status = 'superseded' where policy_id = v.policy_id and status = 'approved';
    update public.mgmt_policy_versions set status = 'approved', decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, ''),
      effective_from = eff, review_due = case when p.review_every_months is null then null else (eff + make_interval(months => p.review_every_months))::date end where id = v.id;
    -- Everyone in the audience is told.
    for r in
      select u.id from public.user_profiles u
      join public.employees e on e.user_id = u.id and e.company_id = v.company_id and e.status <> 'exited'
      where private.user_in_company(u.id, v.company_id) and private.in_policy_audience(p.id, e.id)
    loop
      perform private.notify(r.id, v.company_id, 'Please read: ' || p.code || ' ' || p.title || ' (version ' || v.version_no || ')', '/management/policies?id=' || p.id);
    end loop;
  else
    update public.mgmt_policy_versions set status = 'rejected', decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = v.id;
  end if;
  perform private.strategy_event(v.company_id, 'policy_version', v.id, p_decision, p_comment);
  perform private.notify(v.submitted_by, v.company_id, initcap(p_decision) || ': ' || p.code || ' ' || p.title, '/management/policies?id=' || p.id);
end $$;

create function public.mgmt_policy_archive_version(p_version uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_policy_versions;
begin
  if btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for archiving.'; end if;
  select * into v from public.mgmt_policy_versions where id = p_version for update;
  if v.id is null or not private.authorize('policy.manage', v.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if v.status in ('submitted', 'archived') then raise exception 'It cannot be archived in its present state.'; end if;
  update public.mgmt_policy_versions set status = 'archived' where id = v.id;
  perform private.strategy_event(v.company_id, 'policy_version', v.id, 'archived', p_comment);
end $$;

-- A person confirms they have read the current version, once.
create function public.mgmt_policy_acknowledge(p_version uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.mgmt_policy_versions; e uuid;
begin
  select * into v from public.mgmt_policy_versions where id = p_version;
  if v.id is null or not private.authorize('policy.read', v.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if v.status <> 'approved' then raise exception 'Only the current approved version can be acknowledged.'; end if;
  select id into e from public.employees where user_id = auth.uid() and company_id = v.company_id and status <> 'exited';
  if e is null then raise exception 'Your login is not linked to an employee record.'; end if;
  if not private.in_policy_audience(v.policy_id, e) then raise exception 'This item is not addressed to you.'; end if;
  if exists (select 1 from public.mgmt_policy_acknowledgements where version_id = v.id and employee_id = e) then raise exception 'You have already acknowledged this version.'; end if;
  insert into public.mgmt_policy_acknowledgements (company_id, version_id, employee_id) values (v.company_id, v.id, e);
end $$;

revoke execute on function public.mgmt_policy_version_draft(uuid), public.mgmt_policy_submit(uuid, text), public.mgmt_policy_decide(uuid, text, text),
  public.mgmt_policy_archive_version(uuid, text), public.mgmt_policy_acknowledge(uuid) from public, anon;
grant execute on function public.mgmt_policy_version_draft(uuid), public.mgmt_policy_submit(uuid, text), public.mgmt_policy_decide(uuid, text, text),
  public.mgmt_policy_archive_version(uuid, text), public.mgmt_policy_acknowledge(uuid) to authenticated;

create or replace function private.mgmt_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'vision_version' then exists (select 1 from public.mgmt_vision_versions where id = p_id)
    when 'strategic_plan' then exists (select 1 from public.mgmt_strategic_plans where id = p_id)
    when 'goal' then exists (select 1 from public.mgmt_goals where id = p_id)
    when 'perf_review' then exists (select 1 from public.mgmt_perf_reviews where id = p_id)
    when 'meeting_minutes' then exists (select 1 from public.mgmt_meetings where id = p_id)
    when 'policy_version' then exists (select 1 from public.mgmt_policy_versions where id = p_id)
    else false end;
end $$;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('policies', 'Management', 'Policies and SOPs', 29, 'policy.read'),
  ('policy-approval', 'Management', 'Policy approval', 30, null);
insert into public.page_permissions (page_key, permission_key) values
  ('policies', 'policy.read'), ('policies', 'policy.manage'),
  ('policy-approval', 'policy.approve');
