-- Department C, slice C1 checks: specifications, drawings, approval, visibility, freezing.
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
do $$
declare spec uuid; spec2 uuid; drw uuid; rev uuid; rev2 uuid; doc uuid; co constant uuid := '00000000-0000-0000-0000-00000000c0c0'; item constant uuid := '00000000-0000-0000-0000-00000000f001';
begin
  -- ---- specification
  perform pg_temp.as_('eng');
  insert into public.eng_specifications (company_id, item_id, title) values (co, item, 'Gate spec') returning id into spec;
  perform pg_temp.ok('spec gets a code', (select code from public.eng_specifications where id = spec) = 'SPC-0001');
  perform pg_temp.refused('status cannot be written by the client', pg_temp.fails(format('update public.eng_specifications set status = ''approved'' where id = %L', spec)), 'permission denied');
  perform pg_temp.refused('cannot submit without parameters', pg_temp.fails(format('select public.eng_spec_submit(%L)', spec)), 'at least one parameter');
  insert into public.eng_spec_parameters (company_id, spec_id, parameter, value, unit, inspect) values (co, spec, 'Thickness', '2', 'mm', true);
  perform public.eng_spec_submit(spec);
  perform pg_temp.ok('submitted', (select status from public.eng_specifications where id = spec) = 'submitted');
  perform pg_temp.refused('engineer cannot approve', pg_temp.fails(format('select public.eng_spec_decide(%L, ''approved'')', spec)), 'not allowed');
  perform pg_temp.refused('submitted spec is locked for edits', coalesce(pg_temp.fails(format('insert into public.eng_spec_parameters (company_id, spec_id, parameter) values (%L, %L, ''x'')', co, spec)), null), 'draft');
  perform pg_temp.as_('qc');
  perform pg_temp.ok('qc cannot see an unapproved spec', pg_temp.n('select count(*) from public.eng_specifications') = 0);
  perform pg_temp.as_('mgr');
  perform pg_temp.refused('rejecting needs a reason', pg_temp.fails(format('select public.eng_spec_decide(%L, ''rejected'', '''')', spec)), 'reason');
  perform public.eng_spec_decide(spec, 'approved', 'ok');
  perform pg_temp.ok('approved', (select status from public.eng_specifications where id = spec) = 'approved');
  perform pg_temp.as_('qc');
  perform pg_temp.ok('qc sees the approved spec', pg_temp.n('select count(*) from public.eng_specifications') = 1);
  perform pg_temp.as_('sales');
  perform pg_temp.ok('sales manager sees nothing', pg_temp.n('select count(*) from public.eng_specifications') = 0 and pg_temp.n('select count(*) from public.eng_spec_parameters') = 0);
  perform pg_temp.as_('eng');
  perform pg_temp.refused('approved spec parameters are frozen', pg_temp.fails(format('update public.eng_spec_parameters set value = ''3'' where spec_id = %L', spec)), 'draft');
  update public.eng_specifications set title = 'changed' where id = spec;
  perform pg_temp.ok('approved spec title did not change', (select title from public.eng_specifications where id = spec) = 'Gate spec');
  -- ---- revision
  spec2 := public.eng_spec_revise(spec);
  perform pg_temp.ok('revision 2 is a draft with copied parameters', (select revision_no from public.eng_specifications where id = spec2) = 2 and pg_temp.n(format('select count(*) from public.eng_spec_parameters where spec_id = %L', spec2)) = 1);
  perform pg_temp.refused('only one open revision', pg_temp.fails(format('select public.eng_spec_revise(%L)', spec)), 'already exists');
  perform pg_temp.ok('same code across revisions', (select code from public.eng_specifications where id = spec2) = 'SPC-0001');
  perform public.eng_spec_submit(spec2);
  perform pg_temp.as_('adm');
  perform pg_temp.ok('approvers exist besides admin, history is visible', pg_temp.n(format('select count(*) from public.mgmt_approval_events where entity_id = %L', spec2)) >= 2);
  perform pg_temp.as_('mgr');
  perform public.eng_spec_decide(spec2, 'approved', '');
  perform pg_temp.ok('previous revision superseded', (select status from public.eng_specifications where id = spec) = 'superseded');
  perform pg_temp.as_('adm');
  perform pg_temp.ok('the other approver is notified', pg_temp.n('select count(*) from public.notifications') >= 1);
  -- ---- self approval
  perform pg_temp.as_('pg');
  perform pg_temp.as_('adm');
  insert into public.eng_specifications (company_id, item_id, title) values (co, item, 'Admin spec') returning id into spec;
  insert into public.eng_spec_parameters (company_id, spec_id, parameter) values (co, spec, 'P');
  perform public.eng_spec_submit(spec);
  perform pg_temp.refused('submitter cannot approve own record when others can', pg_temp.fails(format('select public.eng_spec_decide(%L, ''approved'')', spec)), 'Someone other');

  -- ---- drawing
  perform pg_temp.as_('eng');
  insert into public.eng_drawings (company_id, title, drawing_type, item_id) values (co, 'Gate assembly', 'assembly', item) returning id into drw;
  select id into rev from public.eng_drawing_revisions where drawing_id = drw;
  perform pg_temp.ok('drawing code and revision 1 draft exist', (select code from public.eng_drawings where id = drw) = 'DRG-0001' and (select status from public.eng_drawing_revisions where id = rev) = 'draft');
  perform pg_temp.refused('cannot submit without a file', pg_temp.fails(format('select public.eng_drawing_submit(%L)', rev)), 'Attach');
  insert into public.documents (company_id, title, entity_type, entity_id, confidentiality) values (co, 'Gate drawing', 'drawing_revision', rev, 'confidential') returning id into doc;
  perform pg_temp.as_('pg');
  insert into public.document_versions (document_id, company_id, version_no, storage_path, file_name) values (doc, co, 1, co || '/' || doc || '/a.pdf', 'a.pdf');
  perform pg_temp.as_('eng');
  perform public.eng_drawing_submit(rev);
  perform pg_temp.as_('mgr');
  perform public.eng_drawing_decide(rev, 'approved', 'good');
  perform pg_temp.ok('drawing revision approved', (select status from public.eng_drawing_revisions where id = rev) = 'approved');
  perform pg_temp.as_('pg');
  perform pg_temp.refused('file of an approved revision is frozen', pg_temp.fails(format('insert into public.document_versions (document_id, company_id, version_no, storage_path, file_name) values (%L, %L, 2, %L, ''b.pdf'')', doc, co, co || '/' || doc || '/b.pdf')), 'no longer a draft');
  perform pg_temp.as_('qc');
  perform pg_temp.ok('qc can read the approved drawing and its document', pg_temp.n('select count(*) from public.eng_drawing_revisions') = 1 and pg_temp.n('select count(*) from public.documents') = 1);
  perform pg_temp.as_('sales');
  perform pg_temp.ok('sales manager cannot see drawings or their documents', pg_temp.n('select count(*) from public.eng_drawings') = 0 and pg_temp.n('select count(*) from public.documents') = 0);
  perform pg_temp.as_('eng');
  perform pg_temp.refused('revision needs a reason', pg_temp.fails(format('select public.eng_drawing_revise(%L, '''')', drw)), 'what will change');
  rev2 := public.eng_drawing_revise(drw, 'Wider gap');
  perform pg_temp.refused('revision 2 needs its own file', pg_temp.fails(format('select public.eng_drawing_submit(%L)', rev2)), 'Attach');
  perform pg_temp.ok('revision 2 is a draft', (select revision_no from public.eng_drawing_revisions where id = rev2) = 2);
  raise notice 'C1 CHECKS PASSED';
end $$;
rollback;
