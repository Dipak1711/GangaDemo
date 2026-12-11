-- Restores Department C document types after Department B migrations (migration 98). Run once, in order, after run_part12.sql.
begin;

-- ===== 98_person2_deptC_rewiden_documents_entity_types.sql =====
-- Department C stores drawing files as documents of type drawing_revision (and product files as item).
-- Department B's migrations (p1_b_06, p1_b_07) replace the allowed document types with a fixed list,
-- which would drop those two. This keeps every existing type and adds ours back. Safe to run any number of times,
-- and it must be run again if a Department B migration is applied afterwards.
select private.prod_widen_check('public.documents', 'entity_type', array['drawing_revision', 'item']);

commit;
