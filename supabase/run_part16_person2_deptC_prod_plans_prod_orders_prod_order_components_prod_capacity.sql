-- Department C slice C3 (file 93): production plans, production orders with release, material requirement and workstation capacity. Run once, in order, after run_part12.sql.
begin;

-- ===== 93_person2_deptC_prod_plans_prod_orders_prod_order_components_prod_capacity.sql =====
-- Department C, slice C3: production plans, production orders, their release, and workstation capacity.
-- Needs files 01 to 92. Run once. Reuses: items, units, branches, warehouses, customers, bom_headers.

-- ---------------------------------------------------------------- tables
create table public.prod_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  title text not null check (btrim(title) <> ''),
  period_start date not null,
  period_end date not null,
  notes text not null default '',
  status text not null default 'draft' check (status in ('draft', 'approved', 'closed')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  check (period_end >= period_start)
);
create unique index on public.prod_plans (company_id, code);

create table public.prod_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  plan_id uuid,
  item_id uuid not null references public.items (id),
  bom_id uuid,
  qty numeric not null check (qty > 0),
  unit_id uuid not null references public.units (id),
  branch_id uuid,
  warehouse_id uuid,
  planned_start date,
  planned_end date,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  customer_id uuid references public.customers (id),
  sales_ref text not null default '',
  notes text not null default '',
  status text not null default 'draft' check (status in ('draft', 'released', 'in_progress', 'completed', 'closed', 'cancelled')),
  released_at timestamptz, released_by uuid, completed_at timestamptz, closed_at timestamptz, cancel_reason text,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  check (planned_end is null or planned_start is null or planned_end >= planned_start),
  foreign key (plan_id, company_id) references public.prod_plans (id, company_id),
  foreign key (bom_id, company_id) references public.bom_headers (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id),
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);
create unique index on public.prod_orders (company_id, code);
create index on public.prod_orders (company_id, status);
create index on public.prod_orders (plan_id);

-- What an order needs, copied from its bill of materials when it is released.
create table public.prod_order_components (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null,
  item_id uuid not null references public.items (id),
  unit_id uuid not null references public.units (id),
  required_qty numeric not null check (required_qty >= 0),
  created_at timestamptz not null default now(),
  foreign key (order_id, company_id) references public.prod_orders (id, company_id),
  unique (order_id, item_id, unit_id),
  unique (id, company_id)
);

-- Machine or workstation time, entered by hand until machine availability comes from Assets and Maintenance.
create table public.prod_capacity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  workstation text not null check (btrim(workstation) <> ''),
  minutes_per_day numeric not null check (minutes_per_day >= 0),
  effective_from date not null default current_date,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1
);
create unique index on public.prod_capacity (company_id, lower(workstation), effective_from);

-- ---------------------------------------------------------------- triggers
create function private.on_prod_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.code := private.next_code('plan:' || new.company_id, 'PLN-', 4); return new; end $$;
create function private.on_prod_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.bom_headers;
begin
  if tg_op = 'INSERT' then new.code := private.next_code('porder:' || new.company_id, 'PO-', 4); end if;
  if new.bom_id is not null then
    select * into b from public.bom_headers where id = new.bom_id;
    if b.item_id <> new.item_id then raise exception 'This bill of materials is for a different product.'; end if;
    if b.status <> 'approved' and (tg_op = 'INSERT' or new.bom_id is distinct from old.bom_id) then raise exception 'Choose an approved bill of materials.'; end if;
  end if;
  return new;
end $$;
revoke execute on function private.on_prod_plan(), private.on_prod_order() from public;

create trigger touch before insert or update on public.prod_plans for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_plans for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.prod_plans for each row execute function private.on_prod_plan();
create trigger touch before insert or update on public.prod_orders for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_orders for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert or update on public.prod_orders for each row execute function private.on_prod_order();
create trigger touch before insert or update on public.prod_capacity for each row execute function private.touch();
create trigger keep_fixed before update on public.prod_capacity for each row execute function private.keep_fixed('company_id');

-- ---------------------------------------------------------------- row level security (orders follow the user's branch scope)
alter table public.prod_plans enable row level security;
revoke all on public.prod_plans from anon, authenticated;
grant select on public.prod_plans to authenticated;
grant insert (company_id, title, period_start, period_end, notes) on public.prod_plans to authenticated;
grant update (title, period_start, period_end, notes) on public.prod_plans to authenticated;
create policy read on public.prod_plans for select to authenticated using (private.authorize('prod.read', company_id));
create policy add on public.prod_plans for insert to authenticated with check (private.authorize('prod.manage', company_id));
create policy change on public.prod_plans for update to authenticated using (status = 'draft' and private.authorize('prod.manage', company_id)) with check (private.authorize('prod.manage', company_id));

alter table public.prod_orders enable row level security;
revoke all on public.prod_orders from anon, authenticated;
grant select on public.prod_orders to authenticated;
grant insert (company_id, plan_id, item_id, bom_id, qty, unit_id, branch_id, warehouse_id, planned_start, planned_end, priority, customer_id, sales_ref, notes) on public.prod_orders to authenticated;
grant update (plan_id, bom_id, qty, unit_id, branch_id, warehouse_id, planned_start, planned_end, priority, customer_id, sales_ref, notes) on public.prod_orders to authenticated;
create policy read on public.prod_orders for select to authenticated using (private.authorize('prod.read', company_id, branch_id));
create policy add on public.prod_orders for insert to authenticated with check (private.authorize('prod.manage', company_id, branch_id));
create policy change on public.prod_orders for update to authenticated using (status = 'draft' and private.authorize('prod.manage', company_id, branch_id)) with check (private.authorize('prod.manage', company_id, branch_id));

alter table public.prod_order_components enable row level security;
revoke all on public.prod_order_components from anon, authenticated;
grant select on public.prod_order_components to authenticated;
create policy read on public.prod_order_components for select to authenticated using (exists (select 1 from public.prod_orders o where o.id = order_id));

alter table public.prod_capacity enable row level security;
revoke all on public.prod_capacity from anon, authenticated;
grant select, insert, update, delete on public.prod_capacity to authenticated;
create policy read on public.prod_capacity for select to authenticated using (private.authorize('prod.read', company_id));
create policy add on public.prod_capacity for insert to authenticated with check (private.authorize('prod.manage', company_id));
create policy change on public.prod_capacity for update to authenticated using (private.authorize('prod.manage', company_id)) with check (private.authorize('prod.manage', company_id));
create policy remove on public.prod_capacity for delete to authenticated using (private.authorize('prod.manage', company_id));

create trigger audit after insert or update or delete on public.prod_plans for each row execute function private.audit();
create trigger audit after insert or update or delete on public.prod_orders for each row execute function private.audit();
create trigger audit after insert or update or delete on public.prod_order_components for each row execute function private.audit();
create trigger audit after insert or update or delete on public.prod_capacity for each row execute function private.audit();

-- ---------------------------------------------------------------- steps
create function public.prod_plan_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.prod_plans;
begin
  select * into p from public.prod_plans where id = p_id for update;
  if p.id is null or not private.authorize('prod.manage', p.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if not ((p.status = 'draft' and p_status = 'approved') or (p.status = 'approved' and p_status = 'closed')) then raise exception 'A plan goes from draft to approved to closed.'; end if;
  if p_status = 'approved' and not exists (select 1 from public.prod_orders where plan_id = p.id) then raise exception 'Add at least one production order to the plan first.'; end if;
  update public.prod_plans set status = p_status where id = p.id;
end $$;

-- Freezes the bill of materials into the order's component list and releases it to the shop floor.
create function public.prod_order_release(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders; b public.bom_headers;
begin
  select * into o from public.prod_orders where id = p_id for update;
  if o.id is null or not private.authorize('prod.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status <> 'draft' then raise exception 'Only a draft order can be released.'; end if;
  if o.warehouse_id is null then raise exception 'Choose the warehouse that receives the finished goods.'; end if;
  if o.planned_start is null or o.planned_end is null then raise exception 'Enter the planned start and end dates.'; end if;
  -- The approved bill of materials today, even if the one chosen has since been replaced.
  select * into b from public.bom_headers where company_id = o.company_id and item_id = o.item_id and status = 'approved';
  if b.id is null then raise exception 'This product has no approved bill of materials.'; end if;
  if b.unit_id <> o.unit_id then raise exception 'The order quantity must be in the unit of the bill of materials.'; end if;
  insert into public.prod_order_components (company_id, order_id, item_id, unit_id, required_qty)
  select o.company_id, o.id, e.item_id, e.unit_id, e.qty from public.bom_explode(b.id, o.qty) e;
  update public.prod_orders set bom_id = b.id, status = 'released', released_at = now(), released_by = auth.uid() where id = o.id;
end $$;

create function public.prod_order_cancel(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.prod_orders;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give a reason for cancelling.'; end if;
  select * into o from public.prod_orders where id = p_id for update;
  if o.id is null or not private.authorize('prod.manage', o.company_id, o.branch_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('draft', 'released') then raise exception 'Only a draft or released order that has not started can be cancelled.'; end if;
  update public.prod_orders set status = 'cancelled', cancel_reason = p_reason where id = o.id;
end $$;

-- Materials still to be found for orders that are released or running (what has been issued is subtracted from slice C4 on).
create function public.prod_material_requirement(p_company uuid) returns table (item_id uuid, unit_id uuid, required numeric, orders bigint)
language sql stable set search_path = '' as $$
  select c.item_id, c.unit_id, sum(c.required_qty), count(distinct c.order_id)
  from public.prod_order_components c join public.prod_orders o on o.id = c.order_id
  where c.company_id = p_company and o.status in ('released', 'in_progress')
  group by c.item_id, c.unit_id
$$;
revoke execute on function public.prod_plan_status(uuid, text), public.prod_order_release(uuid), public.prod_order_cancel(uuid, text), public.prod_material_requirement(uuid) from public, anon;
grant execute on function public.prod_plan_status(uuid, text), public.prod_order_release(uuid), public.prod_order_cancel(uuid, text), public.prod_material_requirement(uuid) to authenticated;

commit;
