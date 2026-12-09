-- Department C, slice C4 checks: job cards, material movements, WIP, capacity.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
do $$
declare co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; gate constant uuid := '00000000-0000-0000-0000-00000000f001'; steel constant uuid := '00000000-0000-0000-0000-00000000f002';
  b1 constant uuid := '00000000-0000-0000-0000-00000000b001'; wh constant uuid := '00000000-0000-0000-0000-00000000a0a0';
  nos uuid; kg uuid; paint uuid; bom uuid; o uuid; j1 uuid; j2 uuid; emp uuid;
begin
  perform pg_temp.as_('pg');
  select id into nos from public.units where code = 'NOS'; select id into kg from public.units where code = 'KG';
  insert into public.items (name, item_type) values ('C4 Paint', 'consumable') returning id into paint;
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, gate, 1, nos) returning id into bom;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id, scrap_percent) values (co, bom, steel, 2, kg, 10), (co, bom, paint, 0.5, kg, 0);
  insert into public.bom_operations (company_id, bom_id, seq, name, workstation, standard_minutes) values (co, bom, 10, 'Cut', 'Saw 1', 6), (co, bom, 20, 'Weld', 'Weld 1', 12);
  update public.bom_headers set status = 'approved' where id = bom;
  insert into public.prod_capacity (company_id, workstation, minutes_per_day, effective_from) values (co, 'Saw 1', 480, current_date - 10);

  perform pg_temp.as_('mgr');
  insert into public.prod_orders (company_id, item_id, bom_id, qty, unit_id, branch_id, warehouse_id, planned_start, planned_end) values (co, gate, bom, 10, nos, b1, wh, current_date, current_date + 1) returning id into o;
  perform public.prod_order_release(o);
  perform pg_temp.ok('release creates a job card per operation with planned minutes', pg_temp.n(format('select count(*) from public.prod_job_cards where order_id = %L', o)) = 2 and (select planned_minutes from public.prod_job_cards where order_id = o and seq = 10) = 60);
  select id into j1 from public.prod_job_cards where order_id = o and seq = 10; select id into j2 from public.prod_job_cards where order_id = o and seq = 20;
  perform pg_temp.refused('operations run in order', pg_temp.fails(format('select public.prod_job_card_start(%L)', j2)), 'previous operation');
  perform pg_temp.as_('qc');
  perform pg_temp.refused('inspector cannot start a card', pg_temp.fails(format('select public.prod_job_card_start(%L)', j1)), 'not allowed');
  perform pg_temp.as_('mgr');
  perform public.prod_job_card_start(j1);
  perform pg_temp.ok('start sets the order in progress and the quantity received', (select status from public.prod_orders where id = o) = 'in_progress' and (select qty_in from public.prod_job_cards where id = j1) = 10);
  perform pg_temp.refused('cannot complete with more than received', pg_temp.fails(format('select public.prod_job_card_complete(%L, 8, 3)', j1)), 'more than the quantity');
  perform pg_temp.refused('order cannot complete with open cards', pg_temp.fails(format('select public.prod_order_complete(%L)', o)), 'every job card');

  -- material
  perform public.prod_material_move(o, steel, 22, 'issue');
  perform pg_temp.refused('cannot issue more than 5% over without a reason', pg_temp.fails(format('select public.prod_material_move(%L, %L, 2, ''issue'')', o, steel)), '5%');
  perform pg_temp.as_('br');
  perform pg_temp.ok('branch user with shopfloor rights sees the order of own branch', pg_temp.n(format('select count(*) from public.prod_material_movements where order_id = %L', o)) = 1);
  perform pg_temp.as_('mgr');
  perform public.prod_material_move(o, steel, 2, 'issue', null, null, '', 'Extra for a bent sheet');
  perform pg_temp.ok('over-issue with a reason is recorded', pg_temp.n(format('select count(*) from public.prod_material_movements where order_id = %L and note like ''%%Over-issue%%''', o)) = 1);
  perform pg_temp.refused('cannot return more than is with the order', pg_temp.fails(format('select public.prod_material_move(%L, %L, 30, ''return'')', o, steel)), 'still with');
  perform public.prod_material_move(o, steel, 3, 'return');
  perform public.prod_material_move(o, steel, 1, 'scrap', j1);
  perform pg_temp.refused('material outside the order is refused', pg_temp.fails(format('select public.prod_material_move(%L, %L, 1, ''issue'')', o, gate)), 'not part of the order');
  perform pg_temp.ok('materials summary', (select issued from public.prod_order_materials(o) where item_id = steel) = 24 and (select with_order from public.prod_order_materials(o) where item_id = steel) = 20 and (select returned from public.prod_order_materials(o) where item_id = steel) = 3);
  perform pg_temp.ok('requirement is reduced by net issue', (select required from public.prod_material_requirement(co) where item_id = steel) = 1.0 and (select required from public.prod_material_requirement(co) where item_id = paint) = 5.0);
  perform pg_temp.as_('pg');
  perform pg_temp.refused('movements are history', pg_temp.fails('update public.prod_material_movements set qty = 1'), 'History');
  perform pg_temp.as_('sales');
  perform pg_temp.refused('sales manager cannot move material', pg_temp.fails(format('select public.prod_material_move(%L, %L, 1, ''issue'')', o, steel)), 'not allowed');
  perform pg_temp.ok('sales manager sees no cards or movements', pg_temp.n('select count(*) from public.prod_job_cards') = 0 and pg_temp.n('select count(*) from public.prod_material_movements') = 0);

  -- finish the order
  perform pg_temp.as_('mgr');
  perform public.prod_job_card_complete(j1, 9, 1, 'one bent');
  perform public.prod_job_card_start(j2);
  perform pg_temp.ok('next operation receives the good quantity', (select qty_in from public.prod_job_cards where id = j2) = 9);
  perform public.prod_job_card_complete(j2, 9, 0);
  perform pg_temp.refused('completion needs an approved final inspection', pg_temp.fails(format('select public.prod_order_complete(%L)', o)), 'final quality');
  perform pg_temp.as_('pg');
  insert into public.prod_inspections (company_id, order_id, stage, qty_checked, qty_accepted, status, result) values (co, o, 'final', 9, 9, 'approved', 'pass');
  perform pg_temp.as_('mgr');
  perform public.prod_order_complete(o);
  perform pg_temp.ok('order completed', (select status from public.prod_orders where id = o) = 'completed');
  perform pg_temp.refused('no material moves after completion', pg_temp.fails(format('select public.prod_material_move(%L, %L, 1, ''issue'')', o, steel)), 'not finished');
  perform pg_temp.ok('capacity load uses the capacity entered', (select available_minutes from public.prod_capacity_load(co, current_date, current_date + 1) where workstation = 'Saw 1') = 960);
  select id into emp from public.employees where company_id = co limit 1;
  raise notice 'C4 CHECKS PASSED';
end $$;
rollback;
