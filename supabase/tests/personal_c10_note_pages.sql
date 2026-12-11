-- Personal notes (many per user) checks (scratch database only).
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
select pg_temp.as_('eng');
insert into public.personal_note_pages (body) values ('Shopping list' || chr(10) || 'Steel rods');
insert into public.personal_note_pages (body, pinned) values ('Call bank', true);
select pg_temp.ok('two notes saved for the signed-in user', pg_temp.n($$select count(*) from public.personal_note_pages where user_id = '00000000-0000-0000-0000-0000000000e1'$$) = 2);
update public.personal_note_pages set body = 'Call bank — urgent' where body = 'Call bank';
select pg_temp.ok('note edited, version moves on', (select row_version from public.personal_note_pages where body like 'Call bank%') = 2);
update public.personal_note_pages set pinned = false where body like 'Call bank%';
select pg_temp.ok('note unpinned', not (select pinned from public.personal_note_pages where body like 'Call bank%'));
select pg_temp.refused('cannot write a note for another user', pg_temp.fails($$insert into public.personal_note_pages (user_id, body) values ('00000000-0000-0000-0000-0000000000c1', 'x')$$), 'permission');
select pg_temp.as_('qc');
select pg_temp.ok('another user sees none', pg_temp.n($$select count(*) from public.personal_note_pages$$) = 0);
select pg_temp.ok('another user cannot change', pg_temp.n($$with u as (update public.personal_note_pages set body = 'x' returning 1) select count(*) from u$$) = 0);
select pg_temp.ok('another user cannot delete', pg_temp.n($$with d as (delete from public.personal_note_pages returning 1) select count(*) from d$$) = 0);
select pg_temp.as_('adm');
select pg_temp.ok('not even an admin can read them', pg_temp.n($$select count(*) from public.personal_note_pages$$) = 0);
select pg_temp.as_('eng');
delete from public.personal_note_pages where body like 'Shopping%';
select pg_temp.ok('owner deletes own note', pg_temp.n($$select count(*) from public.personal_note_pages$$) = 1);
rollback;
\echo C10 NOTE PAGES CHECKS DONE
