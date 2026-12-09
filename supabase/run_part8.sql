-- Files 79 to 80 (A8 Policies and SOPs), for a project that already has files 01 to 78. Run once.
begin;

-- ===== 79_policies.sql =====
-- A8 Policies and SOPs: permissions, the policy record, and its versions.
insert into public.permissions (key, description) values
  ('policy.read', 'View published policies and SOPs'),
  ('policy.manage', 'Draft policies and SOPs and see who has acknowledged them'),
  ('policy.approve', 'Approve or reject policy and SOP versions');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('policy.read'), ('policy.manage'), ('policy.approve')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

-- Is the signed-in person the owner of a record?
create function private.owns(p_employee uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return p_employee is not null and exists (select 1 from public.employees e where e.id = p_employee and e.user_id = auth.uid());
end $$;
revoke execute on function private.owns(uuid) from public;
grant execute on function private.owns(uuid) to authenticated;

create table public.mgmt_policies (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  kind text not null check (kind in ('policy', 'sop')),
  title text not null check (btrim(title) <> ''),
  category text not null default '',
  owner_department_id uuid,
  audience_department_id uuid,
  review_every_months int check (review_every_months is null or review_every_months between 1 and 60),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (owner_department_id, company_id) references public.departments (id, company_id),
  foreign key (audience_department_id, company_id) references public.departments (id, company_id)
);

create function private.policy_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('policy:' || new.kind || ':' || new.company_id, case new.kind when 'sop' then 'SOP-' else 'POL-' end, 4);
  return new;
end $$;
revoke execute on function private.policy_code() from public;
grant execute on function private.policy_code() to authenticated;

create trigger touch before insert or update on public.mgmt_policies for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_policies for each row execute function private.keep_fixed('company_id', 'code', 'kind');
create trigger zz_code before insert on public.mgmt_policies for each row execute function private.policy_code();

alter table public.mgmt_policies enable row level security;
revoke all on public.mgmt_policies from anon, authenticated;
grant select on public.mgmt_policies to authenticated;
grant insert (company_id, kind, title, category, owner_department_id, audience_department_id, review_every_months) on public.mgmt_policies to authenticated;
grant update (title, category, owner_department_id, audience_department_id, review_every_months, archived_at) on public.mgmt_policies to authenticated;
create policy read on public.mgmt_policies for select to authenticated using (private.authorize('policy.read', company_id) or private.authorize('policy.manage', company_id));
create policy add on public.mgmt_policies for insert to authenticated with check (private.authorize('policy.manage', company_id));
create policy change on public.mgmt_policies for update to authenticated using (private.authorize('policy.manage', company_id)) with check (private.authorize('policy.manage', company_id));
create trigger audit after insert or update or delete on public.mgmt_policies for each row execute function private.audit();

create table public.mgmt_policy_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  policy_id uuid not null,
  version_no int not null,
  summary text not null default '',
  body text not null default '',
  document_id uuid references public.documents (id),
  effective_from date,
  review_due date,
  change_note text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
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
  unique (policy_id, version_no),
  unique (id, company_id),
  foreign key (policy_id, company_id) references public.mgmt_policies (id, company_id)
);
create unique index one_approved_policy_version on public.mgmt_policy_versions (policy_id) where status = 'approved';
create unique index one_open_policy_version on public.mgmt_policy_versions (policy_id) where status in ('draft', 'submitted');

create function private.on_policy_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version_no := coalesce((select max(version_no) from public.mgmt_policy_versions where policy_id = new.policy_id), 0) + 1;
  end if;
  if new.document_id is not null and not exists (select 1 from public.documents d where d.id = new.document_id and d.company_id = new.company_id) then
    raise exception 'That document belongs to another company.';
  end if;
  return new;
end $$;
revoke execute on function private.on_policy_version() from public;
grant execute on function private.on_policy_version() to authenticated;

create trigger touch before insert or update on public.mgmt_policy_versions for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_policy_versions for each row execute function private.keep_fixed('company_id', 'policy_id', 'version_no');
create trigger zz_version before insert or update on public.mgmt_policy_versions for each row execute function private.on_policy_version();
create trigger zz_guard before update on public.mgmt_policy_versions for each row execute function private.strategy_root_guard();

alter table public.mgmt_policy_versions enable row level security;
revoke all on public.mgmt_policy_versions from anon, authenticated;
grant select on public.mgmt_policy_versions to authenticated;
grant update (summary, body, document_id, effective_from, change_note) on public.mgmt_policy_versions to authenticated;
create policy read on public.mgmt_policy_versions for select to authenticated
  using ((private.authorize('policy.read', company_id) and status in ('approved', 'superseded')) or private.authorize('policy.manage', company_id) or private.authorize('policy.approve', company_id));
create policy change on public.mgmt_policy_versions for update to authenticated
  using (private.authorize('policy.manage', company_id)) with check (private.authorize('policy.manage', company_id));
create trigger audit after insert or update or delete on public.mgmt_policy_versions for each row execute function private.audit();

-- ===== 80_policy_workflow.sql =====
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

commit;
