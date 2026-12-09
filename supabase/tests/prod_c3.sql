-- Department C, slice C3 checks: plans, orders, release, cancel, requirement, branch scope.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
do $$
declare co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; gate constant uuid := '00000000-0000-0000-0000-00000000f001'; steel constant uuid := '00000000-0000-0000-0000-00000000f002';
  b1 constant uuid := '00000000-0000-0000-0000-00000000b001'; b2 constant uuid := '00000000-0000-0000-0000-00000000b002'; wh constant uuid := '00000000-0000-0000-0000-00000000a0a0';
  nos uuid; kg uuid; bom uuid; plan uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; nob uuid;
begin
  perform pg_temp.as_('pg');
  select id into nos from public.units where code = 'NOS'; select id into kg from public.units where code = 'KG';
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, gate, 1, nos) returning id into bom;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id, scrap_percent) values (co, bom, steel, 2, kg, 10);
  update public.bom_headers set status = 'approved' where id = bom;
  insert into public.items (name, item_type) values ('No BOM product', 'product') returning id into nob;

  perform pg_temp.as_('mgr');
  insert into public.prod_plans (company_id, title, period_start, period_end) values (co, 'Week 1', current_date, current_date + 6) returning id into plan;
  perform pg_temp.ok('plan code', (select code from public.prod_plans where id = plan) = 'PLN-0001');
  perform pg_temp.refused('plan dates are checked', pg_temp.fails(format('insert into public.prod_plans (company_id, title, period_start, period_end) values (%L, ''x'', current_date, current_date - 1)', co)), 'check');
  perform pg_temp.refused('plan cannot be approved without orders', pg_temp.fails(format('select public.prod_plan_status(%L, ''approved'')', plan)), 'at least one');

  insert into public.prod_orders (company_id, plan_id, item_id, bom_id, qty, unit_id, branch_id, warehouse_id, planned_start, planned_end) values (co, plan, gate, bom, 10, nos, b1, wh, current_date, current_date + 3) returning id into o1;
  perform pg_temp.ok('order code and draft', (select code from public.prod_orders where id = o1) = 'PO-0001' and (select status from public.prod_orders where id = o1) = 'draft');
  perform pg_temp.refused('status cannot be written directly', pg_temp.fails(format('update public.prod_orders set status = ''released'' where id = %L', o1)), 'permission denied');
  perform pg_temp.refused('quantity must be positive', pg_temp.fails(format('insert into public.prod_orders (company_id, item_id, qty, unit_id) values (%L, %L, 0, %L)', co, gate, nos)), 'check');
  perform pg_temp.refused('BOM must be for the product', pg_temp.fails(format('insert into public.prod_orders (company_id, item_id, bom_id, qty, unit_id) values (%L, %L, %L, 1, %L)', co, steel, bom, kg)), 'different product');

  insert into public.prod_orders (company_id, item_id, qty, unit_id, branch_id, planned_start, planned_end) values (co, gate, 1, nos, b1, current_date, current_date) returning id into o2;
  perform pg_temp.refused('warehouse is needed to release', pg_temp.fails(format('select public.prod_order_release(%L)', o2)), 'warehouse');
  update public.prod_orders set warehouse_id = wh, unit_id = kg where id = o2;
  perform pg_temp.refused('unit must match the BOM', pg_temp.fails(format('select public.prod_order_release(%L)', o2)), 'unit of the bill');
  insert into public.prod_orders (company_id, item_id, qty, unit_id, warehouse_id, planned_start, planned_end) values (co, nob, 1, nos, wh, current_date, current_date) returning id into o4;
  perform pg_temp.refused('a product without an approved BOM cannot be released', pg_temp.fails(format('select public.prod_order_release(%L)', o4)), 'no approved bill');

  perform public.prod_order_release(o1);
  perform pg_temp.ok('released, components frozen from the BOM with scrap', (select status from public.prod_orders where id = o1) = 'released' and (select round(required_qty, 3) from public.prod_order_components where order_id = o1 and item_id = steel) = 22.0);
  perform pg_temp.refused('release twice is refused', pg_temp.fails(format('select public.prod_order_release(%L)', o1)), 'draft order');
  perform pg_temp.ok('a released order cannot be edited', pg_temp.n(format('with u as (update public.prod_orders set qty = 99 where id = %L returning 1) select count(*) from u', o1)) = 0);
  perform pg_temp.ok('material requirement counts released orders', (select round(required, 3) from public.prod_material_requirement(co) where item_id = steel) = 22.0);
  perform pg_temp.refused('cancel needs a reason', pg_temp.fails(format('select public.prod_order_cancel(%L, '''')', o2)), 'reason');
  perform public.prod_order_cancel(o2, 'Customer withdrew');
  perform pg_temp.ok('cancelled', (select status from public.prod_orders where id = o2) = 'cancelled');
  perform public.prod_plan_status(plan, 'approved');
  perform pg_temp.ok('approved plan is locked', pg_temp.n(format('with u as (update public.prod_plans set title = ''z'' where id = %L returning 1) select count(*) from u', plan)) = 0);
  perform pg_temp.refused('plan cannot skip a step', pg_temp.fails(format('select public.prod_plan_status(%L, ''draft'')', plan)), 'draft to approved');

  -- branch scope
  insert into public.prod_orders (company_id, item_id, qty, unit_id, branch_id) values (co, gate, 1, nos, b2) returning id into o3;
  perform pg_temp.as_('br');
  perform pg_temp.ok('branch user sees only orders of own branch', pg_temp.n(format('select count(*) from public.prod_orders where id = %L', o1)) = 1 and pg_temp.n(format('select count(*) from public.prod_orders where id = %L', o3)) = 0);
  perform pg_temp.refused('branch user cannot plan for another branch', pg_temp.fails(format('insert into public.prod_orders (company_id, item_id, qty, unit_id, branch_id) values (%L, %L, 1, %L, %L)', co, gate, nos, b2)), 'row-level security');
  perform pg_temp.as_('qc');
  perform pg_temp.ok('qc reads orders but cannot create', pg_temp.n('select count(*) from public.prod_orders') >= 3 and pg_temp.fails(format('insert into public.prod_orders (company_id, item_id, qty, unit_id) values (%L, %L, 1, %L)', co, gate, nos)) is not null);
  perform pg_temp.as_('sales');
  perform pg_temp.ok('sales manager sees nothing', pg_temp.n('select count(*) from public.prod_orders') = 0 and pg_temp.n('select count(*) from public.prod_plans') = 0 and pg_temp.n('select count(*) from public.prod_order_components') = 0);
  perform pg_temp.refused('sales manager cannot release', pg_temp.fails(format('select public.prod_order_release(%L)', o4)), 'not allowed');
  raise notice 'C3 CHECKS PASSED';
end $$;
rollback;
