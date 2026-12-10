-- Personal calendar reminders and personal note checks (scratch database only).
\set ON_ERROR_STOP on
\i supabase/tests/prod_fixture.sql
\i supabase/tests/prod_helpers.sql
begin;
select pg_temp.as_('eng');
insert into public.personal_reminders (title, kind, due_date, note) values ('Order #5 customer delivery', 'delivery', current_date, 'Call before dispatch');
insert into public.personal_reminders (title, due_date, due_time) values ('Old follow-up', current_date - 2, '10:30');
select pg_temp.ok('reminder is saved for the signed-in user', (select user_id from public.personal_reminders where title = 'Order #5 customer delivery') = '00000000-0000-0000-0000-0000000000e1');
select pg_temp.ok('today + overdue open items are found', pg_temp.n($$select count(*) from public.personal_reminders where done_at is null and due_date <= current_date$$) = 2);
update public.personal_reminders set done_at = now() where title = 'Order #5 customer delivery';
select pg_temp.ok('ticking off clears it from the due list', pg_temp.n($$select count(*) from public.personal_reminders where done_at is null and due_date <= current_date$$) = 1);
select pg_temp.refused('cannot add a reminder for another user', pg_temp.fails($$insert into public.personal_reminders (user_id, title, due_date) values ('00000000-0000-0000-0000-0000000000c1', 'x', current_date)$$), 'permission');
select pg_temp.refused('blank title refused', pg_temp.fails($$insert into public.personal_reminders (title, due_date) values ('  ', current_date)$$), 'check');
select pg_temp.refused('unknown kind refused', pg_temp.fails($$insert into public.personal_reminders (title, kind, due_date) values ('x', 'party', current_date)$$), 'check');
insert into public.personal_notes (body) values ('Call bank about LC before Friday');
update public.personal_notes set body = 'Call bank about LC before Friday — urgent';
select pg_temp.ok('note saved and edited', (select body from public.personal_notes) like '%urgent');
select pg_temp.as_('qc');
select pg_temp.ok('another user cannot see the reminders', pg_temp.n($$select count(*) from public.personal_reminders$$) = 0);
select pg_temp.ok('another user cannot see the note', pg_temp.n($$select count(*) from public.personal_notes$$) = 0);
select pg_temp.ok('another user cannot change them', pg_temp.n($$with u as (update public.personal_reminders set title = 'hacked' returning 1) select count(*) from u$$) = 0);
select pg_temp.ok('another user cannot delete them', pg_temp.n($$with d as (delete from public.personal_reminders returning 1) select count(*) from d$$) = 0);
select pg_temp.as_('adm');
select pg_temp.ok('not even an admin can read them', pg_temp.n($$select count(*) from public.personal_reminders$$) = 0 and pg_temp.n($$select count(*) from public.personal_notes$$) = 0);
select pg_temp.as_('eng');
delete from public.personal_reminders where title = 'Old follow-up';
select pg_temp.ok('owner can delete own reminder', pg_temp.n($$select count(*) from public.personal_reminders$$) = 1);
rollback;
\echo C9 PERSONAL CHECKS DONE
