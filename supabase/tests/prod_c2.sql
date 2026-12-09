-- Department C, slice C2 checks: bills of materials, explosion, loops, links, freezing, visibility.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
do $$
declare co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; gate constant uuid := '00000000-0000-0000-0000-00000000f001'; steel constant uuid := '00000000-0000-0000-0000-00000000f002';
  frame uuid; paint uuid; nos uuid; kg uuid; b_frame uuid; b_gate uuid; b_loop uuid; b2 uuid; drw uuid; rev uuid; spec uuid;
begin
  perform pg_temp.as_('pg');
  select id into nos from public.units where code = 'NOS'; select id into kg from public.units where code = 'KG';
  insert into public.items (name, item_type) values ('Test Frame', 'semi_finished') returning id into frame;
  insert into public.items (name, item_type) values ('Test Paint', 'consumable') returning id into paint;
  perform pg_temp.ok('semi_finished is now an item type', true);
  perform pg_temp.refused('other item types are still checked', pg_temp.fails($q$insert into public.items (name, item_type) values ('Bad', 'nonsense')$q$), 'check');
  perform pg_temp.refused('item type of a BOM product is checked', pg_temp.fails(format('insert into public.bom_headers (company_id, item_id, unit_id) values (%L, %L, %L)', co, steel, kg)), 'product or a semi-finished');

  perform pg_temp.as_('eng');
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, frame, 1, nos) returning id into b_frame;
  perform pg_temp.ok('BOM code assigned', (select code from public.bom_headers where id = b_frame) = 'BOM-0001');
  perform pg_temp.refused('cannot submit an empty BOM', pg_temp.fails(format('select public.bom_submit(%L)', b_frame)), 'at least one component');
  perform pg_temp.refused('a product is not its own component', pg_temp.fails(format('insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (%L, %L, %L, 1, %L)', co, b_frame, frame, nos)), 'itself');
  perform pg_temp.refused('quantity must be positive', pg_temp.fails(format('insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (%L, %L, %L, 0, %L)', co, b_frame, steel, kg)), 'check');
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id, scrap_percent) values (co, b_frame, steel, 3, kg, null);
  perform pg_temp.ok('blank scrap becomes 0', (select scrap_percent from public.bom_lines where bom_id = b_frame) = 0);
  insert into public.bom_operations (company_id, bom_id, seq, name, workstation, standard_minutes) values (co, b_frame, 10, 'Cut', 'Saw 1', 15);
  perform public.bom_submit(b_frame);
  perform pg_temp.as_('mgr');
  perform public.bom_decide(b_frame, 'approved', '');
  perform pg_temp.as_('eng');
  perform pg_temp.refused('approved BOM lines are frozen', pg_temp.fails(format('update public.bom_lines set qty = 9 where bom_id = %L', b_frame)), 'draft');
  perform pg_temp.refused('approved BOM operations are frozen', pg_temp.fails(format('delete from public.bom_operations where bom_id = %L', b_frame)), 'draft');

  -- gate BOM: 2 kg steel with 10% scrap, 1 frame (itself 3 kg steel), 0.5 kg paint
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, gate, 1, nos) returning id into b_gate;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id, scrap_percent) values (co, b_gate, steel, 2, kg, 10), (co, b_gate, frame, 1, nos, 0), (co, b_gate, paint, 0.5, kg, 0);
  perform public.bom_submit(b_gate);
  perform pg_temp.as_('mgr');
  perform public.bom_decide(b_gate, 'approved', '');
  perform pg_temp.ok('explosion opens the frame', (select round(qty, 3) from public.bom_explode(b_gate, 10) where item_id = steel) = 52.0);
  perform pg_temp.ok('explosion lists leaves only', pg_temp.n(format('select count(*) from public.bom_explode(%L, 10)', b_gate)) = 2 and (select round(qty, 3) from public.bom_explode(b_gate, 10) where item_id = paint) = 5.0);
  perform pg_temp.ok('explosion defaults to the base quantity', (select round(qty, 3) from public.bom_explode(b_gate) where item_id = steel) = 5.2);

  -- a loop: a second frame BOM containing the gate
  perform pg_temp.as_('eng');
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, frame, 1, nos) returning id into b_loop;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (co, b_loop, gate, 1, nos);
  perform pg_temp.refused('a loop is refused', pg_temp.fails(format('select public.bom_submit(%L)', b_loop)), 'loops');
  delete from public.bom_lines where bom_id = b_loop;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (co, b_loop, paint, 1, kg);
  insert into public.bom_headers (company_id, item_id, base_qty, unit_id) values (co, gate, 1, nos) returning id into b2;
  insert into public.bom_lines (company_id, bom_id, component_item_id, qty, unit_id) values (co, b2, frame, 1, kg);
  perform pg_temp.refused('sub-assembly in another unit is refused', pg_temp.fails(format('select public.bom_submit(%L)', b2)), 'different unit');

  -- links to specification and drawing
  insert into public.eng_drawings (company_id, title, item_id) values (co, 'Gate dwg', gate) returning id into drw;
  update public.bom_headers set drawing_id = drw where id = b_loop;
  perform pg_temp.refused('linked drawing must have an approved revision', pg_temp.fails(format('select public.bom_submit(%L)', b_loop)), 'no approved revision');
  select id into rev from public.eng_drawing_revisions where drawing_id = drw;
  perform pg_temp.as_('pg');
  update public.eng_drawing_revisions set status = 'approved' where id = rev;
  perform pg_temp.as_('eng');
  perform public.bom_submit(b_loop);
  perform pg_temp.ok('approved drawing revision is recorded on the BOM', (select drawing_revision_id from public.bom_headers where id = b_loop) = rev);
  perform pg_temp.as_('mgr');
  perform pg_temp.refused('a second approved BOM for one product is refused', pg_temp.fails(format('select public.bom_decide(%L, ''approved'')', b_loop)), 'already has an approved');
  perform pg_temp.ok('first frame BOM stays approved', (select status from public.bom_headers where id = b_frame) = 'approved');

  -- revision
  perform pg_temp.as_('eng');
  b2 := public.bom_revise(b_gate);
  perform pg_temp.ok('revision copies lines', pg_temp.n(format('select count(*) from public.bom_lines where bom_id = %L', b2)) = 3 and (select revision_no from public.bom_headers where id = b2) = 2);
  perform pg_temp.refused('one open revision', pg_temp.fails(format('select public.bom_revise(%L)', b_gate)), 'already exists');

  -- visibility
  perform pg_temp.as_('qc');
  perform pg_temp.ok('qc sees approved BOMs and lines only', pg_temp.n('select count(*) from public.bom_headers where status <> ''approved''') = 0 and pg_temp.n('select count(*) from public.bom_lines') >= 4);
  perform pg_temp.as_('sales');
  perform pg_temp.ok('sales manager sees no BOMs', pg_temp.n('select count(*) from public.bom_headers') = 0 and pg_temp.n('select count(*) from public.bom_lines') = 0 and pg_temp.n('select count(*) from public.bom_operations') = 0);
  perform pg_temp.refused('sales manager cannot approve', pg_temp.fails(format('select public.bom_decide(%L, ''approved'')', b2)), 'not allowed');
  raise notice 'C2 CHECKS PASSED';
end $$;
rollback;
