-- Department C, slice C5 checks: inspections, results, rejections, rework, final approval.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
do $$
declare co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; gate constant uuid := '00000000-0000-0000-0000-00000000f001'; steel constant uuid := '00000000-0000-0000-0000-00000000f002';
  b1 constant uuid := '00000000-0000-0000-0000-00000000b001'; wh constant uuid := '00000000-0000-0000-0000-00000000a0a0';
  nos uuid; kg uuid; bom uuid; spec uuid; o uuid; j1 uuid; j2 uuid; jr uuid; i1 uuid; i2 uuid; rj uuid;
begin
  perform pg_temp.as_('pg');
  select id into nos from public.units where code = 'NOS'; select id into kg from public.units where code = 'KG';
  insert into public.eng_specifications (company_id, item_id, title) values (co, gate, 'Gate spec') returning id into spec;
  insert into public.eng_spec_parameters (company_id, spec_id, parameter, value, unit, min_value, max_value, inspect) values (co, spec, 'Thickness', '2', 'mm', 1.8, 2.2, true), (co, spec, 'Colour', 'Grey', '', null, null, false);
  update public.eng_specifications set status = 'approved' where id = spec;
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, gate, 1, nos) returning id into bom;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (co, bom, steel, 2, kg);
  insert into public.bom_operations (company_id, bom_id, seq, name, standard_minutes) values (co, bom, 10, 'Cut', 6), (co, bom, 20, 'Weld', 12);
  update public.bom_headers set status = 'approved' where id = bom;

  perform pg_temp.as_('mgr');
  insert into public.prod_orders (company_id, item_id, bom_id, qty, unit_id, branch_id, warehouse_id, planned_start, planned_end) values (co, gate, bom, 10, nos, b1, wh, current_date, current_date + 1) returning id into o;
  perform public.prod_order_release(o);
  select id into j1 from public.prod_job_cards where order_id = o and seq = 10; select id into j2 from public.prod_job_cards where order_id = o and seq = 20;
  perform public.prod_job_card_start(j1); perform public.prod_job_card_complete(j1, 10, 0);

  perform pg_temp.as_('qc');
  i1 := public.prod_inspection_open(o, 'in_process', j1);
  perform pg_temp.ok('inspection code and results taken from the specification', (select code from public.prod_inspections where id = i1) = 'INS-0001' and pg_temp.n(format('select count(*) from public.prod_inspection_results where inspection_id = %L', i1)) = 1
    and (select expected from public.prod_inspection_results where inspection_id = i1) like '2 (1.8 to 2.2) mm');
  perform pg_temp.refused('final inspection waits for the job cards', pg_temp.fails(format('select public.prod_inspection_open(%L, ''final'')', o)), 'every job card');
  perform pg_temp.refused('rejections must add up', pg_temp.fails(format('select public.prod_inspection_complete(%L, 8, 2)', i1)), 'add up');
  insert into public.prod_rejections (company_id, inspection_id, qty, reason, disposition, cause) values (co, i1, 1, 'Burr', 'rework', 'Blunt blade'), (co, i1, 1, 'Crack', 'scrap', 'Material flaw');
  perform pg_temp.refused('cannot inspect more than presented', pg_temp.fails(format('select public.prod_inspection_complete(%L, 20, 2)', i1)), 'More was inspected');
  perform public.prod_inspection_complete(i1, 8, 2, 'two bad');
  perform pg_temp.ok('inspection completed with a fail result', (select result from public.prod_inspections where id = i1) = 'fail');
  select id into jr from public.prod_job_cards where order_id = o and kind = 'rework';
  perform pg_temp.ok('rework creates a job card', jr is not null and (select qty_in from public.prod_job_cards where id = jr) = 1 and (select seq from public.prod_job_cards where id = jr) = 21);
  perform pg_temp.refused('results are frozen after completion', pg_temp.fails(format('insert into public.prod_inspection_results (company_id, inspection_id, parameter) values (%L, %L, ''x'')', co, i1)), 'cannot be changed');
  select id into rj from public.prod_rejections where inspection_id = i1 and disposition = 'scrap';
  perform pg_temp.refused('rejected quantity is frozen', pg_temp.fails(format('update public.prod_rejections set qty = 5 where id = %L', rj)), 'corrective action');
  update public.prod_rejections set action = 'Change supplier', action_due = current_date + 7, action_status = 'open' where id = rj;
  perform pg_temp.ok('corrective action can still be recorded', (select action from public.prod_rejections where id = rj) = 'Change supplier');
  perform pg_temp.as_('mgr');
  perform pg_temp.ok('production manager (no quality rights) cannot change the action', pg_temp.n(format('with u as (update public.prod_rejections set action = ''x'' where id = %L returning 1) select count(*) from u', rj)) = 0);

  perform public.prod_job_card_start(j2); perform public.prod_job_card_complete(j2, 10, 0);
  perform public.prod_job_card_start(jr); perform public.prod_job_card_complete(jr, 1, 0);
  perform pg_temp.refused('order cannot complete without final approval', pg_temp.fails(format('select public.prod_order_complete(%L)', o)), 'final quality');

  perform pg_temp.as_('qc');
  i2 := public.prod_inspection_open(o, 'final');
  perform pg_temp.ok('final quantity offered includes good rework', (select qty_checked from public.prod_inspections where id = i2) = 11);
  perform pg_temp.refused('only one final inspection at a time', pg_temp.fails(format('select public.prod_inspection_open(%L, ''final'')', o)), 'already in progress');
  perform pg_temp.refused('approval needs a completed inspection', pg_temp.fails(format('select public.prod_inspection_approve(%L)', i2)), 'completed');
  perform public.prod_inspection_complete(i2, 10, 0, 'all good');
  perform pg_temp.refused('inspector cannot approve own final inspection', pg_temp.fails(format('select public.prod_inspection_approve(%L)', i2)), 'Someone other');
  perform pg_temp.as_('adm');
  perform public.prod_inspection_approve(i2, 'released');
  perform pg_temp.ok('approved', (select status from public.prod_inspections where id = i2) = 'approved' and public.prod_order_receivable(o) = 10);
  perform pg_temp.as_('mgr');
  perform public.prod_order_complete(o);
  perform pg_temp.ok('order completes once the final inspection is approved', (select status from public.prod_orders where id = o) = 'completed');

  perform pg_temp.as_('sales');
  perform pg_temp.ok('sales manager sees no quality records', pg_temp.n('select count(*) from public.prod_inspections') = 0 and pg_temp.n('select count(*) from public.prod_rejections') = 0 and pg_temp.n('select count(*) from public.prod_inspection_results') = 0);
  perform pg_temp.as_('eng');
  perform pg_temp.ok('design engineer (no quality rights) sees none either', pg_temp.n('select count(*) from public.prod_inspections') = 0);
  raise notice 'C5 CHECKS PASSED';
end $$;
rollback;
