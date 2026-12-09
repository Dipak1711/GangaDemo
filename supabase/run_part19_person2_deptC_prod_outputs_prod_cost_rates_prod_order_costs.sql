-- Department C slice C6 (file 96): finished goods receipts, production rates and costs, order close, and figures for Management. Run once, in order, after run_part12.sql.
begin;

-- ===== 96_person2_deptC_prod_outputs_prod_cost_rates_prod_order_costs.sql =====
-- Department C, slice C6: finished goods receipts, production rates and costs (confidential), order close, and figures for Management.
-- Needs files 01 to 95. Run once.
-- Rates are entered by hand ("Entered manually") until Purchase and Finance supply real ones. Costs are visible only with costing.read.
-- Stock is not connected: receipts are recorded here with their warehouse; they do not change warehouse balances yet.

create table public.prod_outputs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null,
  item_id uuid not null references public.items (id),
  qty_good numeric not null check (qty_good > 0),
  batch_no text not null default '',
  serial_no text not null default '',
  warehouse_id uuid,
  received_on date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (order_id, company_id) references public.prod_orders (id, company_id),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);
create index on public.prod_outputs (order_id);
create unique index on public.prod_outputs (company_id, item_id, serial_no) where serial_no <> '';
create trigger zz_append_only before update or delete on public.prod_outputs for each row execute function private.strategy_append_only();

create table public.prod_cost_rates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  kind text not null check (kind in ('material', 'labour', 'overhead')),
  item_id uuid references public.items (id),
  rate numeric not null check (rate >= 0),
  effective_from date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  check ((kind = 'material') = (item_id is not null))
);
-- Material: per unit of the item. Labour: per minute of job card time. Overhead: percent of material plus labour.
create unique index on public.prod_cost_rates (company_id, kind, coalesce(item_id, '00000000-0000-0000-0000-000000000000'::uuid), effective_from);

create table public.prod_order_costs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null,
  material_cost numeric not null,
  labour_cost numeric,
  overhead_cost numeric,
  total_cost numeric not null,
  qty_good numeric not null,
  unit_cost numeric,
  calculated_at timestamptz not null default now(),
  calculated_by uuid default auth.uid(),
  foreign key (order_id, company_id) references public.prod_orders (id, company_id),
  unique (order_id)
);
create trigger zz_append_only before update or delete on public.prod_order_costs for each row execute function private.strategy_append_only();

create trigger touch before insert or update on public.prod_cost_rates for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_cost_rates for each row execute function private.keep_fixed('company_id', 'kind', 'item_id');

-- ---------------------------------------------------------------- row level security
alter table public.prod_outputs enable row level security;
revoke all on public.prod_outputs from anon, authenticated;
grant select on public.prod_outputs to authenticated;
create policy read on public.prod_outputs for select to authenticated using (exists (select 1 from public.prod_orders o where o.id = order_id));

alter table public.prod_cost_rates enable row level security;
revoke all on public.prod_cost_rates from anon, authenticated;
grant select, insert, update, delete on public.prod_cost_rates to authenticated;
create policy read on public.prod_cost_rates for select to authenticated using (private.authorize('costing.read', company_id));
create policy add on public.prod_cost_rates for insert to authenticated with check (private.authorize('costing.manage', company_id));
create policy change on public.prod_cost_rates for update to authenticated using (private.authorize('costing.manage', company_id)) with check (private.authorize('costing.manage', company_id));
create policy remove on public.prod_cost_rates for delete to authenticated using (private.authorize('costing.manage', company_id));

alter table public.prod_order_costs enable row level security;
revoke all on public.prod_order_costs from anon, authenticated;
grant select on public.prod_order_costs to authenticated;
create policy read on public.prod_order_costs for select to authenticated using (private.authorize('costing.read', company_id) and exists (select 1 from public.prod_orders o where o.id = order_id));

create trigger audit after insert on public.prod_outputs for each row execute function private.audit();
create trigger audit after insert or update or delete on public.prod_cost_rates for each row execute function private.audit();
create trigger audit after insert on public.prod_order_costs for each row execute function private.audit();

-- ---------------------------------------------------------------- finished goods
create function public.prod_receive_output(p_order uuid, p_qty numeric, p_batch text default '', p_serial text default '', p_warehouse uuid default null, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; t text; receivable numeric; received numeric;
begin
  select * into o from public.prod_orders where id = p_order for update;
  if o.id is null or not private.authorize('prod.shopfloor', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status <> 'completed' then raise exception 'Finished goods are received for a completed order.'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'Enter a quantity above zero.'; end if;
  select tracking into t from public.items where id = o.item_id;
  if t = 'batch' and btrim(coalesce(p_batch, '')) = '' then raise exception 'This product is tracked by batch. Enter the batch number.'; end if;
  if t = 'serial' then
    if btrim(coalesce(p_serial, '')) = '' or p_qty <> 1 then raise exception 'This product is tracked by serial number. Receive one unit per serial number.'; end if;
  end if;
  receivable := coalesce(public.prod_order_receivable(o.id), 0);
  select coalesce(sum(qty_good), 0) into received from public.prod_outputs where order_id = o.id;
  if received + p_qty > receivable then raise exception 'Only % more can be received (accepted at the final inspection: %).', receivable - received, receivable; end if;
  insert into public.prod_outputs (company_id, order_id, item_id, qty_good, batch_no, serial_no, warehouse_id, note)
  values (o.company_id, o.id, o.item_id, p_qty, coalesce(btrim(p_batch), ''), coalesce(btrim(p_serial), ''), coalesce(p_warehouse, o.warehouse_id), coalesce(p_note, ''));
end $$;

-- ---------------------------------------------------------------- costing
-- Material: what was issued less what came back, at the rate in force when the order was completed. Missing material rates stop the calculation.
-- Labour: job card time at the labour rate. Overhead: percent of the two. A cost with no rate entered is left empty, never guessed.
create function private.prod_cost_calc(p_order uuid) returns table (material numeric, labour numeric, overhead numeric, qty numeric, missing text)
language plpgsql stable security definer set search_path = '' as $$
declare o public.prod_orders; d date; m numeric; l numeric; ov numeric; mins numeric; lrate numeric; orate numeric; miss text;
begin
  select * into o from public.prod_orders where id = p_order;
  d := coalesce(o.completed_at::date, current_date);
  select sum((x.issued - x.returned) * coalesce(r.rate, 0)), string_agg(i.name, ', ') filter (where r.rate is null and x.issued - x.returned > 0)
    into m, miss
  from public.prod_order_materials(o.id) x
  join public.items i on i.id = x.item_id
  left join lateral (select rate from public.prod_cost_rates where company_id = o.company_id and kind = 'material' and item_id = x.item_id and effective_from <= d order by effective_from desc limit 1) r on true;
  select coalesce(sum(extract(epoch from (completed_at - started_at)) / 60), 0) into mins from public.prod_job_cards where order_id = o.id and status = 'completed' and started_at is not null;
  select rate into lrate from public.prod_cost_rates where company_id = o.company_id and kind = 'labour' and effective_from <= d order by effective_from desc limit 1;
  select rate into orate from public.prod_cost_rates where company_id = o.company_id and kind = 'overhead' and effective_from <= d order by effective_from desc limit 1;
  l := case when lrate is null then null else round(mins * lrate, 2) end;
  ov := case when orate is null then null else round((coalesce(m, 0) + coalesce(l, 0)) * orate / 100, 2) end;
  return query select round(coalesce(m, 0), 2), l, ov, coalesce(public.prod_order_receivable(o.id), 0), miss;
end $$;
revoke execute on function private.prod_cost_calc(uuid) from public;

-- What the order would cost now, without closing it.
create function public.prod_order_cost_preview(p_id uuid) returns table (material numeric, labour numeric, overhead numeric, total numeric, qty numeric, unit_cost numeric, missing text)
language plpgsql stable security definer set search_path = '' as $$
declare o public.prod_orders; c record;
begin
  select * into o from public.prod_orders where id = p_id;
  if o.id is null or not private.authorize('costing.read', o.company_id, o.branch_id) then raise exception 'You are not allowed to see costs.' using errcode = '42501'; end if;
  select * into c from private.prod_cost_calc(p_id);
  return query select c.material, c.labour, c.overhead, c.material + coalesce(c.labour, 0) + coalesce(c.overhead, 0), c.qty,
    case when c.qty > 0 then round((c.material + coalesce(c.labour, 0) + coalesce(c.overhead, 0)) / c.qty, 2) end, c.missing;
end $$;

-- Closes a completed order whose finished goods are all received, and keeps its cost.
create function public.prod_order_close(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; c record; received numeric; total numeric;
begin
  select * into o from public.prod_orders where id = p_id for update;
  if o.id is null or not private.authorize('costing.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to close orders.' using errcode = '42501'; end if;
  if o.status <> 'completed' then raise exception 'Only a completed order can be closed.'; end if;
  select coalesce(sum(qty_good), 0) into received from public.prod_outputs where order_id = o.id;
  select * into c from private.prod_cost_calc(o.id);
  if received < c.qty then raise exception 'Receive the remaining % into the warehouse first.', c.qty - received; end if;
  if c.missing is not null then raise exception 'No material rate is entered for: %. Enter the rates, then close the order.', c.missing; end if;
  total := c.material + coalesce(c.labour, 0) + coalesce(c.overhead, 0);
  insert into public.prod_order_costs (company_id, order_id, material_cost, labour_cost, overhead_cost, total_cost, qty_good, unit_cost)
  values (o.company_id, o.id, c.material, c.labour, c.overhead, total, c.qty, case when c.qty > 0 then round(total / c.qty, 2) end);
  update public.prod_orders set status = 'closed', closed_at = now() where id = o.id;
end $$;

-- ---------------------------------------------------------------- figures for Management (read function; the sources stay "not connected" until A switches them on)
insert into public.mgmt_data_sources (key, module, label, unit) values
  ('production.output_qty', 'Production', 'Finished goods received', 'count'),
  ('production.orders_open', 'Production', 'Production orders open', 'count'),
  ('production.rejection_rate', 'Production', 'Rejection rate at inspection', '%')
on conflict (key) do nothing;

create function public.prod_source_value(p_company uuid, p_key text, p_from date, p_to date) returns numeric
language plpgsql stable set search_path = '' as $$
begin
  if not private.authorize('prod.read', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  return case p_key
    when 'production.output_qty' then (select coalesce(sum(qty_good), 0) from public.prod_outputs where company_id = p_company and received_on between p_from and p_to)
    when 'production.orders_open' then (select count(*) from public.prod_orders where company_id = p_company and status in ('released', 'in_progress'))
    when 'production.rejection_rate' then (select case when sum(qty_checked) > 0 then round(100 * sum(qty_rejected) / sum(qty_checked), 2) end from public.prod_inspections where company_id = p_company and status <> 'open' and inspected_at::date between p_from and p_to)
    else null end;
end $$;

revoke execute on function public.prod_receive_output(uuid, numeric, text, text, uuid, text), public.prod_order_cost_preview(uuid), public.prod_order_close(uuid), public.prod_source_value(uuid, text, date, date) from public, anon;
grant execute on function public.prod_receive_output(uuid, numeric, text, text, uuid, text), public.prod_order_cost_preview(uuid), public.prod_order_close(uuid), public.prod_source_value(uuid, text, date, date) to authenticated;

commit;
