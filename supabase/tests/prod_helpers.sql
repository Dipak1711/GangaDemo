-- Helpers for the Department C checks (scratch database only).
create or replace function pg_temp.as_(u text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', case u when 'adm' then '00000000-0000-0000-0000-0000000000a1' when 'eng' then '00000000-0000-0000-0000-0000000000e1'
    when 'mgr' then '00000000-0000-0000-0000-0000000000b1' when 'qc' then '00000000-0000-0000-0000-0000000000c1' when 'sales' then '00000000-0000-0000-0000-0000000000d1' when 'br' then '00000000-0000-0000-0000-0000000000f1' else '' end, true);
  if u <> 'pg' then execute 'set local role authenticated'; end if;
end $$;
-- Runs a statement and returns the error message, or null when it worked.
create or replace function pg_temp.fails(q text) returns text language plpgsql as $$
begin execute q; return null; exception when others then return sqlerrm; end $$;
create or replace function pg_temp.n(q text) returns bigint language plpgsql as $$
declare r bigint; begin execute q into r; return r; end $$;
create or replace function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FAILED: %', label; end if; raise notice 'ok   %', label; end $$;
create or replace function pg_temp.refused(label text, msg text, expect text) returns void language plpgsql as $$
begin if msg is null then raise exception 'FAILED (was allowed): %', label; end if;
  if expect is not null and msg !~* expect then raise exception 'FAILED (wrong message "%"): %', msg, label; end if; raise notice 'ok   % [%]', label, left(msg, 60); end $$;
