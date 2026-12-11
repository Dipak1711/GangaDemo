-- Department C slice C4 (file 94): job cards, material issue and consumption, work-in-progress, order completion and capacity load. Run once, in order, after run_part12.sql.
begin;

-- ===== 94_person2_deptC_prod_job_cards_prod_material_movements.sql =====
-- Department C, slice C4: job cards, material issue and consumption, work-in-progress, capacity load.
-- Needs files 01 to 93. Run once. Replaces two functions created in file 93 (prod_order_release, prod_material_requirement).
-- Stock is not connected: issues and returns are recorded here only, with the warehouse, until Purchase, Supply Chain & Warehouse has a stock ledger.

create table public.prod_job_cards (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null,
  seq int not null check (seq > 0),
  operation text not null check (btrim(operation) <> ''),
  workstation text not null default '',
  kind text not null default 'normal' check (kind in ('normal', 'rework')),
  rework_of uuid,
  assigned_to uuid,
  instructions text not null default '',
  planned_minutes numeric not null default 0 check (planned_minutes >= 0),
  qty_in numeric not null default 0 check (qty_in >= 0),
  qty_good numeric not null default 0 check (qty_good >= 0),
  qty_rejected numeric not null default 0 check (qty_rejected >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (order_id, company_id) references public.prod_orders (id, company_id),
  foreign key (assigned_to, company_id) references public.employees (id, company_id),
  foreign key (rework_of, company_id) references public.prod_job_cards (id, company_id),
  check (qty_good + qty_rejected <= qty_in or status <> 'completed' or qty_in = 0)
);
create unique index on public.prod_job_cards (order_id, seq);
create index on public.prod_job_cards (company_id, status);

create table public.prod_material_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null,
  job_card_id uuid,
  item_id uuid not null references public.items (id),
  unit_id uuid not null references public.units (id),
  qty numeric not null check (qty > 0),
  kind text not null check (kind in ('issue', 'return', 'scrap')),
  warehouse_id uuid,
  moved_on date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (order_id, company_id) references public.prod_orders (id, company_id),
  foreign key (job_card_id, company_id) references public.prod_job_cards (id, company_id),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);
create index on public.prod_material_movements (order_id, item_id);
create trigger zz_append_only before update or delete on public.prod_material_movements for each row execute function private.strategy_append_only();

create trigger touch before insert or update on public.prod_job_cards for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_job_cards for each row execute function private.keep_fixed('company_id', 'order_id', 'seq', 'kind', 'rework_of');

-- ---------------------------------------------------------------- row level security
alter table public.prod_job_cards enable row level security;
revoke all on public.prod_job_cards from anon, authenticated;
grant select on public.prod_job_cards to authenticated;
grant update (assigned_to, instructions, workstation) on public.prod_job_cards to authenticated;
create policy read on public.prod_job_cards for select to authenticated using (exists (select 1 from public.prod_orders o where o.id = order_id));
create policy change on public.prod_job_cards for update to authenticated
  using (status in ('pending', 'in_progress') and exists (select 1 from public.prod_orders o where o.id = order_id and private.authorize('prod.manage', o.company_id, o.branch_id)))
  with check (private.authorize('prod.manage', company_id));

alter table public.prod_material_movements enable row level security;
revoke all on public.prod_material_movements from anon, authenticated;
grant select on public.prod_material_movements to authenticated;
create policy read on public.prod_material_movements for select to authenticated using (exists (select 1 from public.prod_orders o where o.id = order_id));

create trigger audit after insert or update or delete on public.prod_job_cards for each row execute function private.audit();
create trigger audit after insert on public.prod_material_movements for each row execute function private.audit();

-- ---------------------------------------------------------------- release now also creates the job cards
create or replace function public.prod_order_release(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; b public.bom_headers;
begin
  select * into o from public.prod_orders where id = p_id for update;
  if o.id is null or not private.authorize('prod.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status <> 'draft' then raise exception 'Only a draft order can be released.'; end if;
  if o.warehouse_id is null then raise exception 'Choose the warehouse that receives the finished goods.'; end if;
  if o.planned_start is null or o.planned_end is null then raise exception 'Enter the planned start and end dates.'; end if;
  select * into b from public.bom_headers where company_id = o.company_id and item_id = o.item_id and status = 'approved';
  if b.id is null then raise exception 'This product has no approved bill of materials.'; end if;
  if b.unit_id <> o.unit_id then raise exception 'The order quantity must be in the unit of the bill of materials.'; end if;
  insert into public.prod_order_components (company_id, order_id, item_id, unit_id, required_qty)
  select o.company_id, o.id, e.item_id, e.unit_id, e.qty from public.bom_explode(b.id, o.qty) e;
  -- One job card per operation of the bill of materials, or a single one when it lists none.
  if exists (select 1 from public.bom_operations where bom_id = b.id) then
    insert into public.prod_job_cards (company_id, order_id, seq, operation, workstation, instructions, planned_minutes)
    select o.company_id, o.id, op.seq, op.name, op.workstation, op.instructions, op.standard_minutes * o.qty / b.base_qty from public.bom_operations op where op.bom_id = b.id;
  else
    insert into public.prod_job_cards (company_id, order_id, seq, operation) values (o.company_id, o.id, 10, 'Production');
  end if;
  update public.prod_orders set bom_id = b.id, status = 'released', released_at = now(), released_by = auth.uid() where id = o.id;
end $$;

-- ---------------------------------------------------------------- job cards
-- Quantity that may be processed on a card: the order quantity for the first, the previous card's good quantity after that.
create function public.prod_job_card_start(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.prod_job_cards; o public.prod_orders; prev public.prod_job_cards; q numeric;
begin
  select * into j from public.prod_job_cards where id = p_id for update;
  select * into o from public.prod_orders where id = j.order_id for update;
  if j.id is null or not private.authorize('prod.shopfloor', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if j.status <> 'pending' then raise exception 'Only a card that has not started can be started.'; end if;
  if o.status not in ('released', 'in_progress') then raise exception 'The order is not released.'; end if;
  if j.kind = 'rework' then
    q := j.qty_in;
  else
    select * into prev from public.prod_job_cards where order_id = o.id and kind = 'normal' and seq < j.seq order by seq desc limit 1;
    if prev.id is not null and prev.status <> 'completed' then raise exception 'Finish the previous operation (%) first.', prev.operation; end if;
    q := coalesce(prev.qty_good, o.qty);
  end if;
  if q <= 0 then raise exception 'There is no quantity to process on this operation.'; end if;
  update public.prod_job_cards set status = 'in_progress', started_at = now(), qty_in = q where id = j.id;
  if o.status = 'released' then update public.prod_orders set status = 'in_progress' where id = o.id; end if;
end $$;

create function public.prod_job_card_complete(p_id uuid, p_good numeric, p_rejected numeric, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare j public.prod_job_cards; o public.prod_orders;
begin
  select * into j from public.prod_job_cards where id = p_id for update;
  select * into o from public.prod_orders where id = j.order_id;
  if j.id is null or not private.authorize('prod.shopfloor', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if j.status <> 'in_progress' then raise exception 'Only a card in progress can be completed.'; end if;
  p_good := coalesce(p_good, 0); p_rejected := coalesce(p_rejected, 0);
  if p_good < 0 or p_rejected < 0 then raise exception 'Quantities cannot be negative.'; end if;
  if p_good + p_rejected > j.qty_in then raise exception 'Good plus rejected (%) is more than the quantity received on this operation (%).', p_good + p_rejected, j.qty_in; end if;
  update public.prod_job_cards set status = 'completed', completed_at = now(), qty_good = p_good, qty_rejected = p_rejected, note = coalesce(p_note, '') where id = j.id;
end $$;

-- ---------------------------------------------------------------- material issue (the order's own record; stock is not connected)
create function public.prod_material_move(p_order uuid, p_item uuid, p_qty numeric, p_kind text, p_job_card uuid default null, p_warehouse uuid default null, p_note text default '', p_override text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; c public.prod_order_components; issued numeric; returned numeric; wasted numeric; net numeric;
begin
  select * into o from public.prod_orders where id = p_order for update;
  if o.id is null or not private.authorize('prod.shopfloor', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('released', 'in_progress') then raise exception 'Material can be moved only for a released order that is not finished.'; end if;
  if p_kind not in ('issue', 'return', 'scrap') then raise exception 'Choose issue, return or scrap.'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'Enter a quantity above zero.'; end if;
  select * into c from public.prod_order_components where order_id = o.id and item_id = p_item;
  if c.id is null then raise exception 'This material is not part of the order.'; end if;
  if p_job_card is not null and not exists (select 1 from public.prod_job_cards where id = p_job_card and order_id = o.id) then raise exception 'That job card belongs to another order.'; end if;
  select coalesce(sum(qty) filter (where kind = 'issue'), 0), coalesce(sum(qty) filter (where kind = 'return'), 0), coalesce(sum(qty) filter (where kind = 'scrap'), 0)
    into issued, returned, wasted from public.prod_material_movements where order_id = o.id and item_id = p_item;
  net := issued - returned - wasted;
  if p_kind = 'issue' and issued - returned + p_qty > c.required_qty * 1.05 then
    if btrim(coalesce(p_override, '')) = '' or not private.authorize('prod.manage', o.company_id, o.branch_id) then
      raise exception 'This is more than 5%% above what the order needs (%). A production manager can allow it with a reason.', round(c.required_qty, 3);
    end if;
  end if;
  if p_kind in ('return', 'scrap') and p_qty > net then raise exception 'Only % is still with this order.', round(net, 3); end if;
  insert into public.prod_material_movements (company_id, order_id, job_card_id, item_id, unit_id, qty, kind, warehouse_id, note)
  values (o.company_id, o.id, p_job_card, p_item, c.unit_id, p_qty, p_kind, coalesce(p_warehouse, o.warehouse_id),
          coalesce(nullif(btrim(p_note), ''), '') || case when btrim(coalesce(p_override, '')) <> '' then ' [Over-issue allowed: ' || p_override || ']' else '' end);
end $$;

-- Required, issued, returned, scrapped and what is still with the order, for each material.
create function public.prod_order_materials(p_order uuid) returns table (item_id uuid, unit_id uuid, required numeric, issued numeric, returned numeric, scrapped numeric, with_order numeric)
language sql stable set search_path = '' as $$
  select c.item_id, c.unit_id, c.required_qty,
    coalesce(sum(m.qty) filter (where m.kind = 'issue'), 0), coalesce(sum(m.qty) filter (where m.kind = 'return'), 0), coalesce(sum(m.qty) filter (where m.kind = 'scrap'), 0),
    coalesce(sum(m.qty) filter (where m.kind = 'issue'), 0) - coalesce(sum(m.qty) filter (where m.kind in ('return', 'scrap')), 0)
  from public.prod_order_components c
  left join public.prod_material_movements m on m.order_id = c.order_id and m.item_id = c.item_id
  where c.order_id = p_order group by c.item_id, c.unit_id, c.required_qty
$$;

-- What is still to be found: required less what is net issued (never below zero).
create or replace function public.prod_material_requirement(p_company uuid) returns table (item_id uuid, unit_id uuid, required numeric, orders bigint)
language sql stable set search_path = '' as $$
  select m.item_id, m.unit_id, sum(greatest(m.required - m.issued + m.returned, 0)), count(distinct o.id)
  from public.prod_orders o, lateral public.prod_order_materials(o.id) m
  where o.company_id = p_company and o.status in ('released', 'in_progress')
  group by m.item_id, m.unit_id
$$;

-- ---------------------------------------------------------------- order completion and capacity load
create function public.prod_order_complete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders;
begin
  select * into o from public.prod_orders where id = p_id for update;
  if o.id is null or not private.authorize('prod.shopfloor', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status <> 'in_progress' then raise exception 'Only an order in progress can be completed.'; end if;
  if exists (select 1 from public.prod_job_cards where order_id = o.id and status in ('pending', 'in_progress')) then raise exception 'Complete or cancel every job card first.'; end if;
  update public.prod_orders set status = 'completed', completed_at = now() where id = o.id;
end $$;

-- Planned minutes of open job cards per workstation against the minutes available over the period (capacity entered by hand).
create function public.prod_capacity_load(p_company uuid, p_from date, p_to date) returns table (workstation text, planned_minutes numeric, available_minutes numeric)
language sql stable set search_path = '' as $$
  with load as (
    select coalesce(nullif(btrim(j.workstation), ''), '(no workstation)') as ws, sum(j.planned_minutes) as minutes
    from public.prod_job_cards j join public.prod_orders o on o.id = j.order_id
    where j.company_id = p_company and j.status in ('pending', 'in_progress') and o.status in ('released', 'in_progress')
      and coalesce(o.planned_start, p_from) <= p_to and coalesce(o.planned_end, p_to) >= p_from
    group by 1
  ), cap as (
    select distinct on (lower(c.workstation)) c.workstation as ws, c.minutes_per_day
    from public.prod_capacity c where c.company_id = p_company and c.effective_from <= p_to order by lower(c.workstation), c.effective_from desc
  )
  select coalesce(l.ws, c.ws), coalesce(l.minutes, 0), coalesce(c.minutes_per_day * (p_to - p_from + 1), 0)
  from load l full join cap c on lower(c.ws) = lower(l.ws)
$$;

revoke execute on function public.prod_order_release(uuid), public.prod_job_card_start(uuid), public.prod_job_card_complete(uuid, numeric, numeric, text),
  public.prod_material_move(uuid, uuid, numeric, text, uuid, uuid, text, text), public.prod_order_materials(uuid), public.prod_material_requirement(uuid),
  public.prod_order_complete(uuid), public.prod_capacity_load(uuid, date, date) from public, anon;
grant execute on function public.prod_order_release(uuid), public.prod_job_card_start(uuid), public.prod_job_card_complete(uuid, numeric, numeric, text),
  public.prod_material_move(uuid, uuid, numeric, text, uuid, uuid, text, text), public.prod_order_materials(uuid), public.prod_material_requirement(uuid),
  public.prod_order_complete(uuid), public.prod_capacity_load(uuid, date, date) to authenticated;

commit;
