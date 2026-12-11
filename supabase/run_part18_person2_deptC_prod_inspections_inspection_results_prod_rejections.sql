-- Department C slice C5 (file 95): quality inspections, results, rejections with corrective actions, rework and final quality approval. Run once, in order, after run_part12.sql.
begin;

-- ===== 95_person2_deptC_prod_inspections_inspection_results_prod_rejections.sql =====
-- Department C, slice C5: quality inspections, results, rejections with corrective actions, rework, final quality approval.
-- Needs files 01 to 94. Run once. Replaces prod_order_complete from file 94 (it now needs an approved final inspection).

create table public.prod_inspections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  order_id uuid not null,
  job_card_id uuid,
  stage text not null check (stage in ('in_process', 'final')),
  qty_checked numeric not null default 0 check (qty_checked >= 0),
  qty_accepted numeric not null default 0 check (qty_accepted >= 0),
  qty_rejected numeric not null default 0 check (qty_rejected >= 0),
  result text check (result in ('pass', 'fail')),
  notes text not null default '',
  status text not null default 'open' check (status in ('open', 'completed', 'approved')),
  inspected_by uuid default auth.uid(),
  inspected_at timestamptz,
  approved_by uuid, approved_at timestamptz, approval_comment text,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (order_id, company_id) references public.prod_orders (id, company_id),
  foreign key (job_card_id, company_id) references public.prod_job_cards (id, company_id),
  check (status = 'open' or qty_accepted + qty_rejected = qty_checked)
);
create unique index on public.prod_inspections (company_id, code);
create index on public.prod_inspections (order_id, stage, status);

-- One row per parameter measured, started from the inspect-marked parameters of the product's approved specification.
create table public.prod_inspection_results (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  inspection_id uuid not null,
  parameter text not null check (btrim(parameter) <> ''),
  expected text not null default '',
  measured text not null default '',
  passed boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (inspection_id, company_id) references public.prod_inspections (id, company_id)
);
create index on public.prod_inspection_results (inspection_id);

create table public.prod_rejections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  inspection_id uuid not null,
  qty numeric not null check (qty > 0),
  reason text not null check (btrim(reason) <> ''),
  disposition text not null check (disposition in ('rework', 'scrap', 'accept_with_deviation')),
  rework_job_card_id uuid,
  cause text not null default '',
  action text not null default '',
  action_owner uuid,
  action_due date,
  action_status text not null default 'open' check (action_status in ('open', 'done')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (inspection_id, company_id) references public.prod_inspections (id, company_id),
  foreign key (rework_job_card_id, company_id) references public.prod_job_cards (id, company_id),
  foreign key (action_owner, company_id) references public.employees (id, company_id)
);
create index on public.prod_rejections (inspection_id);

-- ---------------------------------------------------------------- triggers
create function private.on_inspection() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.code := private.next_code('inspection:' || new.company_id, 'INS-', 4); return new; end $$;
-- Results and rejections are written while the inspection is open; only the corrective-action columns change afterwards.
create function private.inspection_child_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i uuid; st text;
begin
  i := case when tg_op = 'DELETE' then old.inspection_id else new.inspection_id end;
  select status into st from public.prod_inspections where id = i;
  if tg_op = 'UPDATE' and tg_table_name = 'prod_rejections' and st is distinct from 'open' then
    if (new.qty, new.reason, new.disposition) is distinct from (old.qty, old.reason, old.disposition) then raise exception 'The inspection is complete. Only the corrective action can still be changed.'; end if;
    return new;
  end if;
  if st is distinct from 'open' then raise exception 'The inspection is complete and cannot be changed.'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function private.on_inspection(), private.inspection_child_guard() from public;

create trigger touch before insert or update on public.prod_inspections for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_inspections for each row execute function private.keep_fixed('company_id', 'code', 'order_id', 'job_card_id', 'stage');
create trigger zz_code before insert on public.prod_inspections for each row execute function private.on_inspection();
create trigger touch before insert or update on public.prod_inspection_results for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_inspection_results for each row execute function private.keep_fixed('company_id', 'inspection_id');
create trigger zz_guard before insert or update or delete on public.prod_inspection_results for each row execute function private.inspection_child_guard();
create trigger touch before insert or update on public.prod_rejections for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_rejections for each row execute function private.keep_fixed('company_id', 'inspection_id', 'rework_job_card_id');
create trigger zz_guard before insert or update or delete on public.prod_rejections for each row execute function private.inspection_child_guard();

-- ---------------------------------------------------------------- row level security
alter table public.prod_inspections enable row level security;
revoke all on public.prod_inspections from anon, authenticated;
grant select on public.prod_inspections to authenticated;
grant update (notes) on public.prod_inspections to authenticated;
create policy read on public.prod_inspections for select to authenticated using (private.authorize('quality.read', company_id) and exists (select 1 from public.prod_orders o where o.id = order_id));
create policy change on public.prod_inspections for update to authenticated using (status = 'open' and private.authorize('quality.manage', company_id)) with check (private.authorize('quality.manage', company_id));

alter table public.prod_inspection_results enable row level security;
revoke all on public.prod_inspection_results from anon, authenticated;
grant select, insert, update, delete on public.prod_inspection_results to authenticated;
create policy read on public.prod_inspection_results for select to authenticated using (exists (select 1 from public.prod_inspections i where i.id = inspection_id));
create policy add on public.prod_inspection_results for insert to authenticated with check (private.authorize('quality.manage', company_id));
create policy change on public.prod_inspection_results for update to authenticated using (private.authorize('quality.manage', company_id)) with check (private.authorize('quality.manage', company_id));
create policy remove on public.prod_inspection_results for delete to authenticated using (private.authorize('quality.manage', company_id));

alter table public.prod_rejections enable row level security;
revoke all on public.prod_rejections from anon, authenticated;
grant select on public.prod_rejections to authenticated;
grant insert (company_id, inspection_id, qty, reason, disposition, cause, action, action_owner, action_due) on public.prod_rejections to authenticated;
grant update (qty, reason, disposition, cause, action, action_owner, action_due, action_status) on public.prod_rejections to authenticated;
grant delete on public.prod_rejections to authenticated;
create policy read on public.prod_rejections for select to authenticated using (exists (select 1 from public.prod_inspections i where i.id = inspection_id));
create policy add on public.prod_rejections for insert to authenticated with check (private.authorize('quality.manage', company_id));
create policy change on public.prod_rejections for update to authenticated using (private.authorize('quality.manage', company_id)) with check (private.authorize('quality.manage', company_id));
create policy remove on public.prod_rejections for delete to authenticated using (private.authorize('quality.manage', company_id));

create trigger audit after insert or update or delete on public.prod_inspections for each row execute function private.audit();
create trigger audit after insert or update or delete on public.prod_inspection_results for each row execute function private.audit();
create trigger audit after insert or update or delete on public.prod_rejections for each row execute function private.audit();

-- ---------------------------------------------------------------- steps
create function public.prod_inspection_open(p_order uuid, p_stage text, p_job_card uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; j public.prod_job_cards; nid uuid; q numeric; s public.eng_specifications;
begin
  select * into o from public.prod_orders where id = p_order;
  if o.id is null or not private.authorize('quality.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status <> 'in_progress' then raise exception 'Inspections are recorded for orders in progress.'; end if;
  if p_stage not in ('in_process', 'final') then raise exception 'Choose in-process or final.'; end if;
  if p_stage = 'in_process' then
    if p_job_card is null then raise exception 'Choose the job card being inspected.'; end if;
    select * into j from public.prod_job_cards where id = p_job_card and order_id = o.id;
    if j.id is null then raise exception 'That job card belongs to another order.'; end if;
    q := case when j.status = 'completed' then j.qty_good else j.qty_in end;
  else
    if exists (select 1 from public.prod_job_cards where order_id = o.id and status in ('pending', 'in_progress')) then raise exception 'Complete every job card before the final inspection.'; end if;
    if exists (select 1 from public.prod_inspections where order_id = o.id and stage = 'final' and status in ('open', 'completed')) then raise exception 'A final inspection is already in progress for this order.'; end if;
    select qty_good into q from public.prod_job_cards where order_id = o.id and kind = 'normal' order by seq desc limit 1;
    q := coalesce(q, 0) + coalesce((select sum(r.qty_good) from public.prod_job_cards r where r.order_id = o.id and r.kind = 'rework'), 0);
  end if;
  insert into public.prod_inspections (company_id, order_id, job_card_id, stage, qty_checked) values (o.company_id, o.id, p_job_card, p_stage, coalesce(q, 0)) returning id into nid;
  select * into s from public.eng_specifications where company_id = o.company_id and item_id = o.item_id and status = 'approved' order by revision_no desc limit 1;
  if s.id is not null then
    insert into public.prod_inspection_results (company_id, inspection_id, parameter, expected)
    select o.company_id, nid, p.parameter,
      trim(both ' ' from concat_ws(' ', nullif(p.value, ''), case when p.min_value is not null or p.max_value is not null then '(' || coalesce(p.min_value::text, '…') || ' to ' || coalesce(p.max_value::text, '…') || ')' end, nullif(p.unit, '')))
    from public.eng_spec_parameters p where p.spec_id = s.id and p.inspect order by p.created_at;
  end if;
  return nid;
end $$;

create function public.prod_inspection_complete(p_id uuid, p_accepted numeric, p_rejected numeric, p_notes text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare i public.prod_inspections; o public.prod_orders; r record; seq_next int; nid uuid; listed numeric;
begin
  select * into i from public.prod_inspections where id = p_id for update;
  select * into o from public.prod_orders where id = i.order_id;
  if i.id is null or not private.authorize('quality.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if i.status <> 'open' then raise exception 'This inspection is already complete.'; end if;
  p_accepted := coalesce(p_accepted, 0); p_rejected := coalesce(p_rejected, 0);
  if p_accepted < 0 or p_rejected < 0 or p_accepted + p_rejected = 0 then raise exception 'Enter the accepted and rejected quantities.'; end if;
  if p_accepted + p_rejected > i.qty_checked and i.qty_checked > 0 then raise exception 'More was inspected (%) than was presented (%).', p_accepted + p_rejected, i.qty_checked; end if;
  select coalesce(sum(qty), 0) into listed from public.prod_rejections where inspection_id = i.id;
  if listed <> p_rejected then raise exception 'The rejections listed (%) must add up to the rejected quantity (%).', listed, p_rejected; end if;
  if exists (select 1 from public.prod_inspection_results where inspection_id = i.id and not passed) and p_rejected = 0 then
    raise exception 'A parameter failed, so some quantity must be rejected, or mark the parameter as passed.';
  end if;
  update public.prod_inspections set status = 'completed', qty_accepted = p_accepted, qty_rejected = p_rejected, qty_checked = p_accepted + p_rejected,
    result = case when p_rejected = 0 then 'pass' else 'fail' end, notes = coalesce(nullif(btrim(p_notes), ''), notes), inspected_by = auth.uid(), inspected_at = now() where id = i.id;
  -- Rejected quantity chosen for rework becomes a rework job card; scrap and accepted deviations are recorded on the rejection.
  for r in select * from public.prod_rejections where inspection_id = i.id and disposition = 'rework' loop
    select coalesce(max(seq), 0) + 1 into seq_next from public.prod_job_cards where order_id = o.id;
    insert into public.prod_job_cards (company_id, order_id, seq, operation, workstation, kind, rework_of, qty_in, instructions)
    values (o.company_id, o.id, seq_next, 'Rework: ' || r.reason, coalesce((select workstation from public.prod_job_cards where id = i.job_card_id), ''), 'rework', i.job_card_id, r.qty, r.cause)
    returning id into nid;
    update public.prod_rejections set rework_job_card_id = nid where id = r.id;
  end loop;
end $$;

-- Final quality approval: someone other than the inspector, and only when the rework has been done.
create function public.prod_inspection_approve(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare i public.prod_inspections; o public.prod_orders;
begin
  select * into i from public.prod_inspections where id = p_id for update;
  select * into o from public.prod_orders where id = i.order_id;
  if i.id is null or not private.authorize('quality.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if i.stage <> 'final' then raise exception 'Only a final inspection is approved.'; end if;
  if i.status <> 'completed' then raise exception 'Only a completed inspection can be approved.'; end if;
  if i.inspected_by = auth.uid() and exists (select 1 from private.mgmt_approvers(o.company_id, 'quality.manage') a where a <> auth.uid()) then
    raise exception 'Someone other than the inspector must approve the final inspection.' using errcode = '42501';
  end if;
  if exists (select 1 from public.prod_rejections r join public.prod_job_cards j on j.id = r.rework_job_card_id where r.inspection_id = i.id and j.status <> 'completed') then
    raise exception 'Finish the rework first.';
  end if;
  update public.prod_inspections set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_comment = coalesce(p_comment, '') where id = i.id;
  perform private.notify(i.inspected_by, i.company_id, 'Final inspection approved: ' || i.code, '/production/inspections?id=' || i.id);
end $$;

-- Units that can be received as finished goods: accepted at the approved final inspection, plus the good output of its rework.
create function public.prod_order_receivable(p_order uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(i.qty_accepted, 0) + coalesce((select sum(j.qty_good) from public.prod_rejections r join public.prod_job_cards j on j.id = r.rework_job_card_id where r.inspection_id = i.id), 0)
  from public.prod_inspections i where i.order_id = p_order and i.stage = 'final' and i.status = 'approved'
$$;

create or replace function public.prod_order_complete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders;
begin
  select * into o from public.prod_orders where id = p_id for update;
  if o.id is null or not private.authorize('prod.shopfloor', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status <> 'in_progress' then raise exception 'Only an order in progress can be completed.'; end if;
  if exists (select 1 from public.prod_job_cards where order_id = o.id and status in ('pending', 'in_progress')) then raise exception 'Complete or cancel every job card first.'; end if;
  if not exists (select 1 from public.prod_inspections where order_id = o.id and stage = 'final' and status = 'approved') then raise exception 'The final quality inspection must be approved first.'; end if;
  update public.prod_orders set status = 'completed', completed_at = now() where id = o.id;
end $$;

revoke execute on function public.prod_inspection_open(uuid, text, uuid), public.prod_inspection_complete(uuid, numeric, numeric, text), public.prod_inspection_approve(uuid, text),
  public.prod_order_receivable(uuid), public.prod_order_complete(uuid) from public, anon;
grant execute on function public.prod_inspection_open(uuid, text, uuid), public.prod_inspection_complete(uuid, numeric, numeric, text), public.prod_inspection_approve(uuid, text),
  public.prod_order_receivable(uuid), public.prod_order_complete(uuid) to authenticated;

commit;
