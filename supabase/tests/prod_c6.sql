-- Department C, slice C6 checks: finished goods, rates, costing, close, confidentiality, management figures.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
do $$
declare co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; gate constant uuid := '00000000-0000-0000-0000-00000000f001'; steel constant uuid := '00000000-0000-0000-0000-00000000f002';
  b1 constant uuid := '00000000-0000-0000-0000-00000000b001'; wh constant uuid := '00000000-0000-0000-0000-00000000a0a0';
  nos uuid; kg uuid; bom uuid; o uuid; j1 uuid; j2 uuid; c record;
begin
  perform pg_temp.as_('pg');
  select id into nos from public.units where code = 'NOS'; select id into kg from public.units where code = 'KG';
  update public.items set tracking = 'batch' where id = gate;
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, gate, 1, nos) returning id into bom;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id, scrap_percent) values (co, bom, steel, 2, kg, 10);
  insert into public.bom_operations (company_id, bom_id, seq, name, standard_minutes) values (co, bom, 10, 'Cut', 6), (co, bom, 20, 'Weld', 12);
  update public.bom_headers set status = 'approved' where id = bom;

  perform pg_temp.as_('mgr');
  insert into public.prod_orders (company_id, item_id, bom_id, qty, unit_id, branch_id, warehouse_id, planned_start, planned_end) values (co, gate, bom, 10, nos, b1, wh, current_date, current_date + 1) returning id into o;
  perform public.prod_order_release(o);
  select id into j1 from public.prod_job_cards where order_id = o and seq = 10; select id into j2 from public.prod_job_cards where order_id = o and seq = 20;
  perform public.prod_material_move(o, steel, 22, 'issue'); perform public.prod_material_move(o, steel, 2, 'return');
  perform public.prod_job_card_start(j1); perform public.prod_job_card_complete(j1, 10, 0);
  perform public.prod_job_card_start(j2); perform public.prod_job_card_complete(j2, 10, 0);
  perform pg_temp.refused('goods cannot be received before completion', pg_temp.fails(format('select public.prod_receive_output(%L, 1, ''B1'')', o)), 'completed order');
  perform pg_temp.as_('pg');
  update public.prod_job_cards set started_at = completed_at - interval '60 minutes' where order_id = o;
  insert into public.prod_inspections (company_id, order_id, stage, qty_checked, qty_accepted, status, result) values (co, o, 'final', 10, 10, 'approved', 'pass');
  perform pg_temp.as_('mgr');
  perform public.prod_order_complete(o);

  perform pg_temp.refused('receipt cannot exceed what passed final inspection', pg_temp.fails(format('select public.prod_receive_output(%L, 12, ''B1'')', o)), 'Only 10 more');
  perform pg_temp.refused('batch-tracked product needs a batch number', pg_temp.fails(format('select public.prod_receive_output(%L, 6)', o)), 'batch');
  perform public.prod_receive_output(o, 6, 'B1');
  perform pg_temp.refused('order cannot close with goods still to receive', pg_temp.fails(format('select public.prod_order_close(%L)', o)), 'remaining 4');
  perform public.prod_receive_output(o, 4, 'B2');
  perform pg_temp.refused('cannot close without a material rate', pg_temp.fails(format('select public.prod_order_close(%L)', o)), 'Test Steel Sheet');
  perform pg_temp.refused('cost preview also names the missing rate', coalesce((select missing from public.prod_order_cost_preview(o)), null), 'Steel');

  perform pg_temp.as_('eng');
  perform pg_temp.refused('engineer cannot enter rates', pg_temp.fails(format('insert into public.prod_cost_rates (company_id, kind, item_id, rate) values (%L, ''material'', %L, 1)', co, steel)), 'row-level security');
  perform pg_temp.as_('mgr');
  perform pg_temp.refused('a material rate needs an item', pg_temp.fails(format('insert into public.prod_cost_rates (company_id, kind, rate) values (%L, ''material'', 1)', co)), 'check');
  insert into public.prod_cost_rates (company_id, kind, item_id, rate) values (co, 'material', steel, 50);
  select * into c from public.prod_order_cost_preview(o);
  perform pg_temp.ok('preview: material only, labour and overhead left empty', c.material = 1000 and c.labour is null and c.overhead is null and c.total = 1000 and c.unit_cost = 100);
  insert into public.prod_cost_rates (company_id, kind, rate) values (co, 'labour', 2), (co, 'overhead', 10);
  perform public.prod_order_close(o);
  perform pg_temp.ok('closed with a cost snapshot', (select status from public.prod_orders where id = o) = 'closed'
    and (select material_cost from public.prod_order_costs where order_id = o) = 1000 and (select labour_cost from public.prod_order_costs where order_id = o) = 240
    and (select overhead_cost from public.prod_order_costs where order_id = o) = 124 and (select total_cost from public.prod_order_costs where order_id = o) = 1364 and (select unit_cost from public.prod_order_costs where order_id = o) = 136.4);
  perform pg_temp.refused('a closed order cannot be closed again', pg_temp.fails(format('select public.prod_order_close(%L)', o)), 'completed order');
  perform pg_temp.refused('no more material after close', pg_temp.fails(format('select public.prod_material_move(%L, %L, 1, ''issue'')', o, steel)), 'not finished');
  perform pg_temp.as_('pg');
  perform pg_temp.refused('receipts are history', pg_temp.fails('update public.prod_outputs set qty_good = 1'), 'History');
  perform pg_temp.refused('cost snapshots are history', pg_temp.fails('delete from public.prod_order_costs'), 'History');

  -- confidentiality of rates and costs
  perform pg_temp.as_('qc');
  perform pg_temp.ok('QC inspector cannot see rates or costs, but can see the receipts', pg_temp.n('select count(*) from public.prod_cost_rates') = 0 and pg_temp.n('select count(*) from public.prod_order_costs') = 0 and pg_temp.n('select count(*) from public.prod_outputs') = 2);
  perform pg_temp.refused('QC inspector cannot preview cost', pg_temp.fails(format('select * from public.prod_order_cost_preview(%L)', o)), 'not allowed to see costs');
  perform pg_temp.as_('eng');
  perform pg_temp.ok('design engineer sees no costs', pg_temp.n('select count(*) from public.prod_order_costs') = 0 and pg_temp.n('select count(*) from public.prod_cost_rates') = 0);
  perform pg_temp.as_('sales');
  perform pg_temp.ok('sales manager sees no costs or receipts', pg_temp.n('select count(*) from public.prod_order_costs') = 0 and pg_temp.n('select count(*) from public.prod_cost_rates') = 0 and pg_temp.n('select count(*) from public.prod_outputs') = 0);
  perform pg_temp.as_('mgr');
  perform pg_temp.ok('production manager sees costs', pg_temp.n('select count(*) from public.prod_order_costs') = 1);

  -- figures for Management
  perform pg_temp.ok('output figure', public.prod_source_value(co, 'production.output_qty', current_date - 1, current_date + 1) = 10);
  perform pg_temp.ok('sources are registered but not connected', pg_temp.n('select count(*) from public.mgmt_data_sources where key like ''production.%'' and not connected') = 3);
  perform pg_temp.as_('sales');
  perform pg_temp.refused('sales manager cannot read production figures', pg_temp.fails(format('select public.prod_source_value(%L, ''production.output_qty'', current_date, current_date)', co)), 'not allowed');
  raise notice 'C6 CHECKS PASSED';
end $$;
rollback;
