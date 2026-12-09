-- Department C slice C2 (file 92): bills of materials, operations, revisions, approval and material explosion; adds the semi-finished item type. Run once, in order, after run_part12.sql.
begin;

-- ===== 92_person2_deptC_bom_headers_bom_lines_bom_operations.sql =====
-- Department C, slice C2: bills of materials, their operations, revision and approval, and the material explosion.
-- Needs files 01 to 91. Run once. Reuses the approval steps created in file 91.

-- ---------------------------------------------------------------- shared tables, widened (additive)
-- Sub-assemblies need a place among the item types.
select private.prod_widen_check('public.items', 'item_type', array['semi_finished']);
select private.prod_widen_check('public.item_categories', 'item_type', array['semi_finished']);

-- ---------------------------------------------------------------- tables
create table public.bom_headers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  group_id uuid not null default gen_random_uuid(),
  revision_no int not null default 1,
  code text not null default '',
  item_id uuid not null references public.items (id),
  base_qty numeric not null default 1 check (base_qty > 0),
  unit_id uuid not null references public.units (id),
  spec_id uuid,
  drawing_id uuid,
  drawing_revision_id uuid,
  effective_from date,
  notes text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
  submitted_at timestamptz, submitted_by uuid, decided_at timestamptz, decided_by uuid, decision_comment text,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (group_id, revision_no),
  foreign key (spec_id, company_id) references public.eng_specifications (id, company_id),
  foreign key (drawing_id, company_id) references public.eng_drawings (id, company_id),
  foreign key (drawing_revision_id, company_id) references public.eng_drawing_revisions (id, company_id)
);
create unique index one_open_bom on public.bom_headers (group_id) where status in ('draft', 'submitted');
create index on public.bom_headers (company_id, item_id, status);
-- One approved bill of materials per product; a change is a revision of that one.
create unique index one_approved_bom on public.bom_headers (company_id, item_id) where status = 'approved';

create table public.bom_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  bom_id uuid not null,
  component_item_id uuid not null references public.items (id),
  qty numeric not null check (qty > 0),
  unit_id uuid not null references public.units (id),
  scrap_percent numeric not null default 0 check (scrap_percent >= 0 and scrap_percent < 100),
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (bom_id, company_id) references public.bom_headers (id, company_id)
);
create unique index on public.bom_lines (bom_id, component_item_id);

create table public.bom_operations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  bom_id uuid not null,
  seq int not null check (seq > 0),
  name text not null check (btrim(name) <> ''),
  workstation text not null default '',
  standard_minutes numeric not null default 0 check (standard_minutes >= 0),
  instructions text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (bom_id, company_id) references public.bom_headers (id, company_id),
  unique (bom_id, seq)
);

-- ---------------------------------------------------------------- triggers
create function private.on_bom() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  select item_type into t from public.items where id = new.item_id;
  if t not in ('product', 'semi_finished') then raise exception 'A bill of materials is made for a product or a semi-finished item.'; end if;
  if new.revision_no = 1 and new.code = '' then new.code := private.next_code('bom:' || new.company_id, 'BOM-', 4); end if;
  return new;
end $$;
create function private.on_bom_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.strategy_event(new.company_id, 'bom', new.id, 'created', '');
  return new;
end $$;
-- Lines and operations can be changed only while the BOM is a draft; blanks become zero.
create function private.bom_child_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b uuid; st text; pid uuid;
begin
  b := case when tg_op = 'DELETE' then old.bom_id else new.bom_id end;
  select status, item_id into st, pid from public.bom_headers where id = b;
  if st is distinct from 'draft' then raise exception 'Only a draft bill of materials can be changed. Revise it first.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_table_name = 'bom_lines' then
    new.scrap_percent := coalesce(new.scrap_percent, 0);
    if new.component_item_id = pid then raise exception 'A product cannot be a component of itself.'; end if;
  else
    new.standard_minutes := coalesce(new.standard_minutes, 0);
  end if;
  return new;
end $$;
revoke execute on function private.on_bom(), private.on_bom_created(), private.bom_child_guard() from public;

create trigger touch before insert or update on public.bom_headers for each row execute function private.touch();
create trigger keep_fixed before update on public.bom_headers for each row execute function private.keep_fixed('company_id', 'group_id', 'revision_no', 'code', 'item_id');
create trigger zz_code before insert on public.bom_headers for each row execute function private.on_bom();
create trigger zz_created after insert on public.bom_headers for each row execute function private.on_bom_created();
create trigger touch before insert or update on public.bom_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.bom_lines for each row execute function private.keep_fixed('company_id', 'bom_id');
create trigger zz_guard before insert or update or delete on public.bom_lines for each row execute function private.bom_child_guard();
create trigger touch before insert or update on public.bom_operations for each row execute function private.touch();
create trigger keep_fixed before update on public.bom_operations for each row execute function private.keep_fixed('company_id', 'bom_id');
create trigger zz_guard before insert or update or delete on public.bom_operations for each row execute function private.bom_child_guard();

-- ---------------------------------------------------------------- row level security
create function private.bom_staff(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('bom.manage', p_company) or private.authorize('bom.approve', p_company)
$$;
revoke execute on function private.bom_staff(uuid) from public;
grant execute on function private.bom_staff(uuid) to authenticated;

alter table public.bom_headers enable row level security;
revoke all on public.bom_headers from anon, authenticated;
grant select on public.bom_headers to authenticated;
grant insert (company_id, item_id, base_qty, unit_id, spec_id, drawing_id, effective_from, notes) on public.bom_headers to authenticated;
grant update (base_qty, unit_id, spec_id, drawing_id, effective_from, notes) on public.bom_headers to authenticated;
create policy read on public.bom_headers for select to authenticated
  using ((private.authorize('bom.read', company_id) and status in ('approved', 'superseded')) or private.bom_staff(company_id));
create policy add on public.bom_headers for insert to authenticated with check (private.authorize('bom.manage', company_id));
create policy change on public.bom_headers for update to authenticated
  using (status = 'draft' and private.authorize('bom.manage', company_id)) with check (private.authorize('bom.manage', company_id));

alter table public.bom_lines enable row level security;
revoke all on public.bom_lines from anon, authenticated;
grant select, insert, update, delete on public.bom_lines to authenticated;
create policy read on public.bom_lines for select to authenticated using (exists (select 1 from public.bom_headers h where h.id = bom_id));
create policy add on public.bom_lines for insert to authenticated with check (private.authorize('bom.manage', company_id));
create policy change on public.bom_lines for update to authenticated using (private.authorize('bom.manage', company_id)) with check (private.authorize('bom.manage', company_id));
create policy remove on public.bom_lines for delete to authenticated using (private.authorize('bom.manage', company_id));

alter table public.bom_operations enable row level security;
revoke all on public.bom_operations from anon, authenticated;
grant select, insert, update, delete on public.bom_operations to authenticated;
create policy read on public.bom_operations for select to authenticated using (exists (select 1 from public.bom_headers h where h.id = bom_id));
create policy add on public.bom_operations for insert to authenticated with check (private.authorize('bom.manage', company_id));
create policy change on public.bom_operations for update to authenticated using (private.authorize('bom.manage', company_id)) with check (private.authorize('bom.manage', company_id));
create policy remove on public.bom_operations for delete to authenticated using (private.authorize('bom.manage', company_id));

create trigger audit after insert or update or delete on public.bom_headers for each row execute function private.audit();
create trigger audit after insert or update or delete on public.bom_lines for each row execute function private.audit();
create trigger audit after insert or update or delete on public.bom_operations for each row execute function private.audit();

-- History of a BOM is readable with the BOM.
create or replace function private.eng_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'eng_spec' then exists (select 1 from public.eng_specifications where id = p_id)
    when 'drawing_revision' then exists (select 1 from public.eng_drawing_revisions where id = p_id)
    when 'bom' then exists (select 1 from public.bom_headers where id = p_id)
    else false end;
end $$;

-- ---------------------------------------------------------------- explosion
-- Walks a BOM and the approved BOMs of its sub-assemblies. A row is a loop when its item already appears above it.
create function private.bom_walk(p_bom uuid, p_qty numeric) returns table (level int, item_id uuid, unit_id uuid, qty numeric, via_bom uuid, is_loop boolean, is_leaf boolean)
language sql stable set search_path = '' as $$
  with recursive x (level, item_id, unit_id, qty, via_bom, path, is_loop) as (
    select 1, l.component_item_id, l.unit_id, l.qty * (1 + l.scrap_percent / 100) * p_qty / h.base_qty, h.id, array[h.item_id], l.component_item_id = h.item_id
    from public.bom_headers h join public.bom_lines l on l.bom_id = h.id where h.id = p_bom
    union all
    select x.level + 1, l.component_item_id, l.unit_id, l.qty * (1 + l.scrap_percent / 100) * x.qty / s.base_qty, s.id, x.path || x.item_id, l.component_item_id = any (x.path || x.item_id)
    from x
    join lateral (select b.* from public.bom_headers b where b.item_id = x.item_id and b.status = 'approved'
                    and b.company_id = (select company_id from public.bom_headers where id = p_bom) order by b.revision_no desc limit 1) s on not x.is_loop and x.level < 10
    join public.bom_lines l on l.bom_id = s.id
  )
  select x.level, x.item_id, x.unit_id, x.qty, x.via_bom, x.is_loop,
    not exists (select 1 from public.bom_headers b where b.item_id = x.item_id and b.status = 'approved' and b.company_id = (select company_id from public.bom_headers where id = p_bom))
  from x
$$;
revoke execute on function private.bom_walk(uuid, numeric) from public;
grant execute on function private.bom_walk(uuid, numeric) to authenticated;

-- Raw materials and components needed to make p_qty (the BOM's base quantity when not given), sub-assemblies opened up.
create function public.bom_explode(p_bom uuid, p_qty numeric default null) returns table (item_id uuid, unit_id uuid, qty numeric, sub_assemblies text)
language sql stable set search_path = '' as $$
  select w.item_id, w.unit_id, sum(w.qty), null::text
  from public.bom_headers h, private.bom_walk(h.id, coalesce(p_qty, h.base_qty)) w
  where h.id = p_bom and w.is_leaf and not w.is_loop
  group by w.item_id, w.unit_id
$$;
revoke execute on function public.bom_explode(uuid, numeric) from public, anon;
grant execute on function public.bom_explode(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------- steps
create function public.bom_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare h public.bom_headers; rev uuid; bad text;
begin
  select * into h from public.bom_headers where id = p_id for update;
  if h.id is null or not private.authorize('bom.manage', h.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if h.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  if not exists (select 1 from public.bom_lines where bom_id = h.id) then raise exception 'Add at least one component.'; end if;
  if exists (select 1 from private.bom_walk(h.id, h.base_qty) w where w.is_loop) then raise exception 'A component contains this product, so the bill of materials loops.'; end if;
  select i.name into bad from public.bom_lines l
    join public.items i on i.id = l.component_item_id
    join public.bom_headers s on s.item_id = l.component_item_id and s.status = 'approved' and s.company_id = h.company_id and s.unit_id <> l.unit_id
    where l.bom_id = h.id limit 1;
  if bad is not null then raise exception '% has its own bill of materials in a different unit. Use that unit here.', bad; end if;
  if h.spec_id is not null and not exists (select 1 from public.eng_specifications where id = h.spec_id and status = 'approved') then
    raise exception 'The linked specification is not an approved revision.';
  end if;
  if h.drawing_id is not null then
    select id into rev from public.eng_drawing_revisions where drawing_id = h.drawing_id and status = 'approved';
    if rev is null then raise exception 'The linked drawing has no approved revision.'; end if;
    update public.bom_headers set drawing_revision_id = rev where id = h.id;
  end if;
  perform private.prod_submit('bom_headers', 'bom', 'bom.manage', 'bom.approve', p_id, p_comment, '/production/bom-revisions');
end $$;
create function public.bom_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare h public.bom_headers;
begin
  select * into h from public.bom_headers where id = p_id;
  if p_decision = 'approved' and exists (select 1 from public.bom_headers o where o.company_id = h.company_id and o.item_id = h.item_id and o.status = 'approved' and o.group_id <> h.group_id) then
    raise exception 'This product already has an approved bill of materials. Revise that one instead.';
  end if;
  perform private.prod_decide('bom_headers', 'bom', 'bom.approve', 'group_id', p_id, p_decision, p_comment, '/production/bom');
end $$;
create function public.bom_archive(p_id uuid, p_comment text) returns void
language sql security definer set search_path = '' as $$
  select private.prod_archive('bom_headers', 'bom', 'bom.manage', p_id, p_comment)
$$;
create function public.bom_revise(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h public.bom_headers; nid uuid;
begin
  select * into h from public.bom_headers where id = p_id for update;
  if h.id is null or not private.authorize('bom.manage', h.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if h.status <> 'approved' then raise exception 'Only an approved bill of materials can be revised.'; end if;
  if exists (select 1 from public.bom_headers where group_id = h.group_id and status in ('draft', 'submitted')) then
    raise exception 'A draft or a revision waiting for approval already exists.';
  end if;
  insert into public.bom_headers (company_id, group_id, revision_no, code, item_id, base_qty, unit_id, spec_id, drawing_id, effective_from, notes)
  values (h.company_id, h.group_id, (select max(revision_no) + 1 from public.bom_headers where group_id = h.group_id), h.code, h.item_id, h.base_qty, h.unit_id, h.spec_id, h.drawing_id, h.effective_from, h.notes)
  returning id into nid;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id, scrap_percent, note)
  select company_id, nid, component_item_id, qty, unit_id, scrap_percent, note from public.bom_lines where bom_id = h.id;
  insert into public.bom_operations (company_id, bom_id, seq, name, workstation, standard_minutes, instructions)
  select company_id, nid, seq, name, workstation, standard_minutes, instructions from public.bom_operations where bom_id = h.id;
  perform private.strategy_event(h.company_id, 'bom', nid, 'revised', 'Revised from revision ' || h.revision_no);
  return nid;
end $$;
revoke execute on function public.bom_submit(uuid, text), public.bom_decide(uuid, text, text), public.bom_archive(uuid, text), public.bom_revise(uuid) from public, anon;
grant execute on function public.bom_submit(uuid, text), public.bom_decide(uuid, text, text), public.bom_archive(uuid, text), public.bom_revise(uuid) to authenticated;

commit;
