-- Department C slice C1 (file 91): product configurations, specifications, drawings and their approval, with the document and approval-history rules. Run once, in order, after run_part12.sql.
begin;

-- ===== 91_person2_deptC_eng_product_configs_specifications_spec_parameters_drawings_drawing_revisions.sql =====
-- Department C, slice C1: products' configurations, specifications, drawings and their approval.
-- Needs files 01 to 90. Run once. Reuses: items, documents, mgmt_approval_events, private.mgmt_approvers, private.strategy_event, private.notify.

-- ---------------------------------------------------------------- shared tables, widened (additive)
-- Adds allowed values to a CHECK on a column without dropping the values already allowed (Person 1 may add their own).
create function private.prod_widen_check(p_table text, p_column text, p_values text[]) returns void
language plpgsql set search_path = '' as $$
declare c record; expr text;
begin
  select conname, pg_get_constraintdef(oid) as def into c
  from pg_constraint where conrelid = p_table::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%' || p_column || '%'
  -- The column's own check (named <table>_<column>_check) first, not another check that merely mentions the column.
  order by (conname = split_part(p_table, '.', 2) || '_' || p_column || '_check') desc, conname limit 1;
  if c.conname is null then raise exception 'No check on %.%', p_table, p_column; end if;
  if (select bool_and(c.def like '%''' || v || '''%') from unnest(p_values) v) then return; end if;
  expr := regexp_replace(c.def, '^CHECK ', '');
  execute format('alter table %s drop constraint %I', p_table, c.conname);
  execute format('alter table %s add constraint %I check (%s or %I = any (%L::text[]))', p_table, c.conname, expr, p_column, p_values);
end $$;
revoke execute on function private.prod_widen_check(text, text, text[]) from public;

select private.prod_widen_check('public.documents', 'entity_type', array['drawing_revision', 'item']);
select private.prod_widen_check('public.mgmt_approval_events', 'entity_type', array['eng_spec', 'drawing_revision', 'bom']);

-- ---------------------------------------------------------------- product configurations
create table public.eng_product_configs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  item_id uuid not null references public.items (id),
  name text not null check (btrim(name) <> ''),
  attributes text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.eng_product_configs (company_id, item_id, lower(name));
create trigger touch before insert or update on public.eng_product_configs for each row execute function private.touch();
create trigger keep_fixed before update on public.eng_product_configs for each row execute function private.keep_fixed('company_id', 'item_id');
alter table public.eng_product_configs enable row level security;
revoke all on public.eng_product_configs from anon, authenticated;
grant select, insert, update, delete on public.eng_product_configs to authenticated;
create policy read on public.eng_product_configs for select to authenticated using (private.authorize('eng.read', company_id));
create policy add on public.eng_product_configs for insert to authenticated with check (private.authorize('eng.manage', company_id));
create policy change on public.eng_product_configs for update to authenticated using (private.authorize('eng.manage', company_id)) with check (private.authorize('eng.manage', company_id));
create policy remove on public.eng_product_configs for delete to authenticated using (private.authorize('eng.manage', company_id));
create trigger audit after insert or update or delete on public.eng_product_configs for each row execute function private.audit();

-- ---------------------------------------------------------------- specifications (one row per revision)
create table public.eng_specifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  group_id uuid not null default gen_random_uuid(),
  revision_no int not null default 1,
  code text not null default '',
  item_id uuid not null references public.items (id),
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
  submitted_at timestamptz, submitted_by uuid, decided_at timestamptz, decided_by uuid, decision_comment text,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (group_id, revision_no)
);
create unique index one_open_spec on public.eng_specifications (group_id) where status in ('draft', 'submitted');
create index on public.eng_specifications (company_id, item_id);

create table public.eng_spec_parameters (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  spec_id uuid not null,
  parameter text not null check (btrim(parameter) <> ''),
  value text not null default '',
  unit text not null default '',
  min_value numeric,
  max_value numeric,
  inspect boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (spec_id, company_id) references public.eng_specifications (id, company_id),
  check (min_value is null or max_value is null or min_value <= max_value)
);
create index on public.eng_spec_parameters (spec_id);

-- ---------------------------------------------------------------- drawings and their revisions
create table public.eng_drawings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  title text not null check (btrim(title) <> ''),
  drawing_type text not null default 'part' check (drawing_type in ('assembly', 'part', 'layout', 'schematic', 'other')),
  item_id uuid references public.items (id),
  description text not null default '',
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.eng_drawings (company_id, code);

create table public.eng_drawing_revisions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  drawing_id uuid not null,
  revision_no int not null,
  change_reason text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
  submitted_at timestamptz, submitted_by uuid, decided_at timestamptz, decided_by uuid, decision_comment text,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (drawing_id, revision_no),
  foreign key (drawing_id, company_id) references public.eng_drawings (id, company_id)
);
create unique index one_open_drawing_revision on public.eng_drawing_revisions (drawing_id) where status in ('draft', 'submitted');

-- ---------------------------------------------------------------- triggers
create function private.on_spec() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_no = 1 and new.code = '' then new.code := private.next_code('spec:' || new.company_id, 'SPC-', 4); end if;
  return new;
end $$;
create function private.on_spec_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.strategy_event(new.company_id, 'eng_spec', new.id, 'created', '');
  return new;
end $$;
create function private.on_drawing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('drawing:' || new.company_id, 'DRG-', 4);
  return new;
end $$;
-- Drawing 1 starts with revision 1 as a draft.
create function private.on_drawing_created() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r uuid;
begin
  insert into public.eng_drawing_revisions (company_id, drawing_id, revision_no) values (new.company_id, new.id, 1) returning id into r;
  perform private.strategy_event(new.company_id, 'drawing_revision', r, 'created', '');
  return new;
end $$;
-- Parameters can be changed only while their specification is a draft.
create function private.spec_param_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s uuid; st text;
begin
  s := case when tg_op = 'DELETE' then old.spec_id else new.spec_id end;
  select status into st from public.eng_specifications where id = s;
  if st is distinct from 'draft' then raise exception 'Only a draft specification can be changed. Revise it first.'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
-- Files of a drawing revision are frozen with the revision.
create function private.drawing_files_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d public.documents; st text;
begin
  select * into d from public.documents where id = new.document_id;
  if d.entity_type = 'drawing_revision' then
    select status into st from public.eng_drawing_revisions where id = d.entity_id;
    if st is distinct from 'draft' then raise exception 'This drawing revision is no longer a draft. Add a new revision to change the file.'; end if;
  end if;
  return new;
end $$;
revoke execute on function private.on_spec(), private.on_spec_created(), private.on_drawing(), private.on_drawing_created(), private.spec_param_guard(), private.drawing_files_guard() from public;

create trigger touch before insert or update on public.eng_specifications for each row execute function private.touch();
create trigger keep_fixed before update on public.eng_specifications for each row execute function private.keep_fixed('company_id', 'group_id', 'revision_no', 'code', 'item_id');
create trigger zz_code before insert on public.eng_specifications for each row execute function private.on_spec();
create trigger zz_created after insert on public.eng_specifications for each row execute function private.on_spec_created();
create trigger touch before insert or update on public.eng_spec_parameters for each row execute function private.touch();
create trigger keep_fixed before update on public.eng_spec_parameters for each row execute function private.keep_fixed('company_id', 'spec_id');
create trigger zz_guard before insert or update or delete on public.eng_spec_parameters for each row execute function private.spec_param_guard();
create trigger touch before insert or update on public.eng_drawings for each row execute function private.touch();
create trigger keep_fixed before update on public.eng_drawings for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.eng_drawings for each row execute function private.on_drawing();
create trigger zz_created after insert on public.eng_drawings for each row execute function private.on_drawing_created();
create trigger touch before insert or update on public.eng_drawing_revisions for each row execute function private.touch();
create trigger keep_fixed before update on public.eng_drawing_revisions for each row execute function private.keep_fixed('company_id', 'drawing_id', 'revision_no');
create trigger zz_files before insert on public.document_versions for each row execute function private.drawing_files_guard();

-- ---------------------------------------------------------------- row level security
-- People who can see records that are not yet approved.
create function private.eng_staff(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('eng.manage', p_company) or private.authorize('eng.approve', p_company)
$$;
revoke execute on function private.eng_staff(uuid) from public;
grant execute on function private.eng_staff(uuid) to authenticated;

alter table public.eng_specifications enable row level security;
revoke all on public.eng_specifications from anon, authenticated;
grant select on public.eng_specifications to authenticated;
grant insert (company_id, item_id, title, description) on public.eng_specifications to authenticated;
grant update (title, description) on public.eng_specifications to authenticated;
create policy read on public.eng_specifications for select to authenticated
  using ((private.authorize('eng.read', company_id) and status in ('approved', 'superseded')) or private.eng_staff(company_id));
create policy add on public.eng_specifications for insert to authenticated with check (private.authorize('eng.manage', company_id));
create policy change on public.eng_specifications for update to authenticated
  using (status = 'draft' and private.authorize('eng.manage', company_id)) with check (private.authorize('eng.manage', company_id));

alter table public.eng_spec_parameters enable row level security;
revoke all on public.eng_spec_parameters from anon, authenticated;
grant select, insert, update, delete on public.eng_spec_parameters to authenticated;
create policy read on public.eng_spec_parameters for select to authenticated using (exists (select 1 from public.eng_specifications s where s.id = spec_id));
create policy add on public.eng_spec_parameters for insert to authenticated with check (private.authorize('eng.manage', company_id));
create policy change on public.eng_spec_parameters for update to authenticated using (private.authorize('eng.manage', company_id)) with check (private.authorize('eng.manage', company_id));
create policy remove on public.eng_spec_parameters for delete to authenticated using (private.authorize('eng.manage', company_id));

alter table public.eng_drawings enable row level security;
revoke all on public.eng_drawings from anon, authenticated;
grant select on public.eng_drawings to authenticated;
grant insert (company_id, title, drawing_type, item_id, description) on public.eng_drawings to authenticated;
grant update (title, drawing_type, item_id, description, status) on public.eng_drawings to authenticated;
create policy read on public.eng_drawings for select to authenticated using (private.authorize('eng.read', company_id));
create policy add on public.eng_drawings for insert to authenticated with check (private.authorize('eng.manage', company_id));
create policy change on public.eng_drawings for update to authenticated using (private.authorize('eng.manage', company_id)) with check (private.authorize('eng.manage', company_id));

alter table public.eng_drawing_revisions enable row level security;
revoke all on public.eng_drawing_revisions from anon, authenticated;
grant select on public.eng_drawing_revisions to authenticated;
grant update (change_reason) on public.eng_drawing_revisions to authenticated;
create policy read on public.eng_drawing_revisions for select to authenticated
  using ((private.authorize('eng.read', company_id) and status in ('approved', 'superseded')) or private.eng_staff(company_id));
create policy change on public.eng_drawing_revisions for update to authenticated
  using (status = 'draft' and private.authorize('eng.manage', company_id)) with check (private.authorize('eng.manage', company_id));

create trigger audit after insert or update or delete on public.eng_specifications for each row execute function private.audit();
create trigger audit after insert or update or delete on public.eng_spec_parameters for each row execute function private.audit();
create trigger audit after insert or update or delete on public.eng_drawings for each row execute function private.audit();
create trigger audit after insert or update or delete on public.eng_drawing_revisions for each row execute function private.audit();

-- ---------------------------------------------------------------- drawing and product documents need engineering access
-- Many roles hold document.confidential, so a restrictive rule (ANDed with the existing ones) also asks for eng.read to see, eng.manage to add or change.
-- File versions and the file store follow the document, so they are covered too.
create policy engineering_files on public.documents as restrictive for all to authenticated
  using (entity_type not in ('drawing_revision', 'item') or private.authorize('eng.read', company_id))
  with check (entity_type not in ('drawing_revision', 'item') or private.authorize('eng.manage', company_id));

-- ---------------------------------------------------------------- approval history
create function private.eng_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'eng_spec' then exists (select 1 from public.eng_specifications where id = p_id)
    when 'drawing_revision' then exists (select 1 from public.eng_drawing_revisions where id = p_id)
    else false end;
end $$;
revoke execute on function private.eng_event_visible(text, uuid) from public;
grant execute on function private.eng_event_visible(text, uuid) to authenticated;
drop policy if exists read on public.mgmt_approval_events;
create policy read on public.mgmt_approval_events for select to authenticated
  using (private.mgmt_event_visible(entity_type, entity_id) or private.eng_event_visible(entity_type, entity_id));

-- ---------------------------------------------------------------- shared approval steps (also used by bills of materials)
create function private.prod_submit(p_table text, p_type text, p_manage text, p_approve text, p_id uuid, p_comment text, p_link text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; c uuid; u uuid;
begin
  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table) into r using p_id;
  c := (r->>'company_id')::uuid;
  if r is null or not private.authorize(p_manage, c) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r->>'status' <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  execute format('update public.%I set status = ''submitted'', submitted_at = now(), submitted_by = auth.uid() where id = $1', p_table) using p_id;
  perform private.strategy_event(c, p_type, p_id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(c, p_approve) loop
    perform private.notify(u, c, 'For approval: ' || coalesce(nullif(r->>'code', ''), r->>'title', ''), p_link || '?id=' || p_id);
  end loop;
  return r;
end $$;

create function private.prod_decide(p_table text, p_type text, p_approve text, p_group_col text, p_id uuid, p_decision text, p_comment text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
declare r jsonb; c uuid;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table) into r using p_id;
  c := (r->>'company_id')::uuid;
  if r is null or not private.authorize(p_approve, c) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if r->>'status' <> 'submitted' then raise exception 'Only a submitted record can be decided.'; end if;
  if (r->>'submitted_by')::uuid = auth.uid() and exists (select 1 from private.mgmt_approvers(c, p_approve) a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  if p_decision = 'approved' then
    execute format('update public.%I set status = ''superseded'' where %I = $1 and status = ''approved''', p_table, p_group_col) using (r->>p_group_col)::uuid;
  end if;
  execute format('update public.%I set status = $2, decided_at = now(), decided_by = auth.uid(), decision_comment = $3 where id = $1', p_table) using p_id, p_decision, coalesce(p_comment, '');
  perform private.strategy_event(c, p_type, p_id, p_decision, p_comment);
  perform private.notify((r->>'submitted_by')::uuid, c, initcap(p_decision) || ': ' || coalesce(nullif(r->>'code', ''), r->>'title', ''), p_link || '?id=' || p_id);
end $$;

create function private.prod_archive(p_table text, p_type text, p_manage text, p_id uuid, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare r jsonb; c uuid;
begin
  if btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for archiving.'; end if;
  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_table) into r using p_id;
  c := (r->>'company_id')::uuid;
  if r is null or not private.authorize(p_manage, c) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r->>'status' not in ('approved', 'rejected', 'superseded') then raise exception 'Only an approved, rejected or replaced record can be archived.'; end if;
  execute format('update public.%I set status = ''archived'' where id = $1', p_table) using p_id;
  perform private.strategy_event(c, p_type, p_id, 'archived', p_comment);
end $$;
revoke execute on function private.prod_submit(text, text, text, text, uuid, text, text), private.prod_decide(text, text, text, text, uuid, text, text, text), private.prod_archive(text, text, text, uuid, text) from public;

-- ---------------------------------------------------------------- public steps for specifications and drawing revisions
create function public.eng_spec_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.eng_spec_parameters where spec_id = p_id) then raise exception 'Add at least one parameter.'; end if;
  perform private.prod_submit('eng_specifications', 'eng_spec', 'eng.manage', 'eng.approve', p_id, p_comment, '/production/specs');
end $$;
create function public.eng_spec_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language sql security definer set search_path = '' as $$
  select private.prod_decide('eng_specifications', 'eng_spec', 'eng.approve', 'group_id', p_id, p_decision, p_comment, '/production/specs')
$$;
create function public.eng_spec_archive(p_id uuid, p_comment text) returns void
language sql security definer set search_path = '' as $$
  select private.prod_archive('eng_specifications', 'eng_spec', 'eng.manage', p_id, p_comment)
$$;
create function public.eng_spec_revise(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.eng_specifications; nid uuid;
begin
  select * into s from public.eng_specifications where id = p_id for update;
  if s.id is null or not private.authorize('eng.manage', s.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if s.status <> 'approved' then raise exception 'Only an approved specification can be revised.'; end if;
  if exists (select 1 from public.eng_specifications where group_id = s.group_id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a revision waiting for approval already exists.';
  end if;
  insert into public.eng_specifications (company_id, group_id, revision_no, code, item_id, title, description)
  values (s.company_id, s.group_id, (select max(revision_no) + 1 from public.eng_specifications where group_id = s.group_id), s.code, s.item_id, s.title, s.description)
  returning id into nid;
  insert into public.eng_spec_parameters (company_id, spec_id, parameter, value, unit, min_value, max_value, inspect, sort_order)
  select company_id, nid, parameter, value, unit, min_value, max_value, inspect, sort_order from public.eng_spec_parameters where spec_id = s.id;
  perform private.strategy_event(s.company_id, 'eng_spec', nid, 'revised', 'Revised from revision ' || s.revision_no);
  return nid;
end $$;

create function public.eng_drawing_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.eng_drawing_revisions;
begin
  select * into r from public.eng_drawing_revisions where id = p_id;
  if r.revision_no > 1 and btrim(r.change_reason) = '' then raise exception 'Say what changed in this revision.'; end if;
  if not exists (select 1 from public.documents d join public.document_versions v on v.document_id = d.id
                 where d.entity_type = 'drawing_revision' and d.entity_id = p_id and d.archived_at is null) then
    raise exception 'Attach the drawing file to this revision first.';
  end if;
  perform private.prod_submit('eng_drawing_revisions', 'drawing_revision', 'eng.manage', 'eng.approve', p_id, p_comment, '/production/drawings');
end $$;
create function public.eng_drawing_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language sql security definer set search_path = '' as $$
  select private.prod_decide('eng_drawing_revisions', 'drawing_revision', 'eng.approve', 'drawing_id', p_id, p_decision, p_comment, '/production/drawings')
$$;
create function public.eng_drawing_revise(p_drawing uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.eng_drawings; nid uuid;
begin
  select * into d from public.eng_drawings where id = p_drawing for update;
  if d.id is null or not private.authorize('eng.manage', d.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if d.status <> 'active' then raise exception 'This drawing is archived.'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say what will change.'; end if;
  if not exists (select 1 from public.eng_drawing_revisions where drawing_id = d.id and status = 'approved') then raise exception 'Only a drawing with an approved revision can be revised.'; end if;
  if exists (select 1 from public.eng_drawing_revisions where drawing_id = d.id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a revision waiting for approval already exists.';
  end if;
  insert into public.eng_drawing_revisions (company_id, drawing_id, revision_no, change_reason)
  values (d.company_id, d.id, (select max(revision_no) + 1 from public.eng_drawing_revisions where drawing_id = d.id), p_reason) returning id into nid;
  perform private.strategy_event(d.company_id, 'drawing_revision', nid, 'revised', p_reason);
  return nid;
end $$;

revoke execute on function public.eng_spec_submit(uuid, text), public.eng_spec_decide(uuid, text, text), public.eng_spec_archive(uuid, text), public.eng_spec_revise(uuid),
  public.eng_drawing_submit(uuid, text), public.eng_drawing_decide(uuid, text, text), public.eng_drawing_revise(uuid, text) from public, anon;
grant execute on function public.eng_spec_submit(uuid, text), public.eng_spec_decide(uuid, text, text), public.eng_spec_archive(uuid, text), public.eng_spec_revise(uuid),
  public.eng_drawing_submit(uuid, text), public.eng_drawing_decide(uuid, text, text), public.eng_drawing_revise(uuid, text) to authenticated;

commit;
