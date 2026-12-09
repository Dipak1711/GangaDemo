-- A5: readings of an indicator. Added by mgmt_add_reading only, never changed; a correction is a newer reading for the same period.
create table public.mgmt_perf_readings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  indicator_id uuid not null,
  period_start date not null,
  period_end date not null,
  value numeric not null,
  origin text not null default 'manual' check (origin in ('manual', 'connected')),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (indicator_id, company_id) references public.mgmt_perf_indicators (id, company_id)
);
create index on public.mgmt_perf_readings (indicator_id, period_start, created_at);
create trigger zz_append_only before update or delete on public.mgmt_perf_readings for each row execute function private.strategy_append_only();

alter table public.mgmt_perf_readings enable row level security;
revoke all on public.mgmt_perf_readings from anon, authenticated;
grant select on public.mgmt_perf_readings to authenticated;
create policy read on public.mgmt_perf_readings for select to authenticated using (exists (select 1 from public.mgmt_perf_indicators i where i.id = indicator_id));
create trigger audit after insert on public.mgmt_perf_readings for each row execute function private.audit();

create function public.mgmt_add_reading(p_indicator uuid, p_period_start date, p_value numeric, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare i public.mgmt_perf_indicators; p_end date;
begin
  select * into i from public.mgmt_perf_indicators where id = p_indicator;
  if i.id is null or not private.authorize('perf.enter', i.company_id, null, i.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if i.archived_at is not null then raise exception 'This indicator is archived.'; end if;
  if i.source_key is not null then raise exception 'This indicator is fed by another module, so a value cannot be entered by hand.'; end if;
  if p_value is null then raise exception 'Enter the value.'; end if;
  if i.frequency = 'monthly' then
    if p_period_start is null or extract(day from p_period_start) <> 1 then raise exception 'A monthly reading starts on the first day of a month.'; end if;
    p_end := (p_period_start + interval '1 month' - interval '1 day')::date;
  else
    if p_period_start is null or extract(day from p_period_start) <> 1 or extract(month from p_period_start) not in (1, 4, 7, 10) then
      raise exception 'A quarterly reading starts on 1 April, 1 July, 1 October or 1 January.';
    end if;
    p_end := (p_period_start + interval '3 months' - interval '1 day')::date;
  end if;
  if p_period_start > current_date then raise exception 'The period cannot start in the future.'; end if;
  insert into public.mgmt_perf_readings (company_id, indicator_id, period_start, period_end, value, origin, note)
  values (i.company_id, i.id, p_period_start, p_end, p_value, 'manual', coalesce(p_note, ''));
end $$;
revoke execute on function public.mgmt_add_reading(uuid, date, numeric, text) from public, anon;
grant execute on function public.mgmt_add_reading(uuid, date, numeric, text) to authenticated;
