-- Files 72 to 75 (A5 Department Performance), for a project that already has files 01 to 71. Run once.
begin;

-- ===== 72_perf_indicators.sql =====
-- A5 Department Performance: permissions and indicators. A department's indicators are measured regularly against an optional A4 target.
insert into public.permissions (key, description) values
  ('perf.read', 'View department performance'),
  ('perf.manage', 'Define performance indicators'),
  ('perf.enter', 'Enter readings and write performance reviews'),
  ('perf.acknowledge', 'Acknowledge or return performance reviews');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('perf.read'), ('perf.manage'), ('perf.enter'), ('perf.acknowledge')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

create table public.mgmt_perf_indicators (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  department_id uuid not null,
  name text not null check (btrim(name) <> ''),
  unit text not null check (btrim(unit) <> ''),
  frequency text not null check (frequency in ('monthly', 'quarterly')),
  direction text not null default 'higher_is_better' check (direction in ('higher_is_better', 'lower_is_better')),
  target_id uuid,
  source_key text references public.mgmt_data_sources (key),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (target_id, company_id) references public.mgmt_targets (id, company_id)
);
create index on public.mgmt_perf_indicators (company_id, department_id);

create function private.on_indicator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('indicator:' || new.company_id, 'IND-', 4);
  return new;
end $$;
revoke execute on function private.on_indicator() from public;
grant execute on function private.on_indicator() to authenticated;

create trigger touch before insert or update on public.mgmt_perf_indicators for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_perf_indicators for each row execute function private.keep_fixed('company_id', 'code', 'department_id', 'frequency');
create trigger zz_new_indicator before insert on public.mgmt_perf_indicators for each row execute function private.on_indicator();

alter table public.mgmt_perf_indicators enable row level security;
revoke all on public.mgmt_perf_indicators from anon, authenticated;
grant select on public.mgmt_perf_indicators to authenticated;
grant insert (company_id, department_id, name, unit, frequency, direction, target_id, source_key) on public.mgmt_perf_indicators to authenticated;
grant update (name, unit, direction, target_id, source_key, archived_at) on public.mgmt_perf_indicators to authenticated;
create policy read on public.mgmt_perf_indicators for select to authenticated using (private.authorize('perf.read', company_id, null, department_id));
create policy add on public.mgmt_perf_indicators for insert to authenticated with check (private.authorize('perf.manage', company_id, null, department_id));
create policy change on public.mgmt_perf_indicators for update to authenticated
  using (private.authorize('perf.manage', company_id, null, department_id)) with check (private.authorize('perf.manage', company_id, null, department_id));

create trigger audit after insert or update or delete on public.mgmt_perf_indicators for each row execute function private.audit();

-- ===== 73_perf_readings.sql =====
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

-- ===== 74_perf_reviews.sql =====
-- A5: periodic reviews of a department, written by its head and acknowledged by management.
create table public.mgmt_perf_reviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  department_id uuid not null,
  period_start date not null,
  period_end date not null,
  summary text not null default '',
  issues text not null default '',
  actions text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'acknowledged', 'returned')),
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (period_end >= period_start),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.mgmt_perf_reviews (company_id, department_id);

create function private.on_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.code := private.next_code('review:' || new.company_id, 'REV-', 4); end if;
  if exists (select 1 from public.mgmt_perf_reviews r where r.company_id = new.company_id and r.department_id = new.department_id
             and r.id is distinct from new.id and r.period_start <= new.period_end and r.period_end >= new.period_start) then
    raise exception 'This department already has a review that overlaps these dates.';
  end if;
  return new;
end $$;
create function private.review_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if old.status not in ('draft', 'returned') then raise exception 'A submitted review cannot be changed.'; end if;
    if new.status is distinct from old.status then raise exception 'That change of status is not allowed.'; end if;
  end if;
  return new;
end $$;
create function private.on_review_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.strategy_event(new.company_id, 'perf_review', new.id, 'created', '');
  return new;
end $$;
revoke execute on function private.on_review(), private.review_guard(), private.on_review_created() from public;
grant execute on function private.on_review(), private.review_guard(), private.on_review_created() to authenticated;

create trigger touch before insert or update on public.mgmt_perf_reviews for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_perf_reviews for each row execute function private.keep_fixed('company_id', 'code', 'department_id');
create trigger zz_review before insert or update of period_start, period_end on public.mgmt_perf_reviews for each row execute function private.on_review();
create trigger zz_guard before update on public.mgmt_perf_reviews for each row execute function private.review_guard();
create trigger zz_created after insert on public.mgmt_perf_reviews for each row execute function private.on_review_created();

alter table public.mgmt_perf_reviews enable row level security;
revoke all on public.mgmt_perf_reviews from anon, authenticated;
grant select on public.mgmt_perf_reviews to authenticated;
grant insert (company_id, department_id, period_start, period_end, summary, issues, actions) on public.mgmt_perf_reviews to authenticated;
grant update (period_start, period_end, summary, issues, actions) on public.mgmt_perf_reviews to authenticated;
-- Drafts are seen by people who write or acknowledge; submitted ones by anyone who can read the department.
create policy read on public.mgmt_perf_reviews for select to authenticated using (
  private.authorize('perf.enter', company_id, null, department_id) or private.authorize('perf.acknowledge', company_id, null, department_id)
  or private.authorize('perf.manage', company_id, null, department_id)
  or (private.authorize('perf.read', company_id, null, department_id) and status in ('submitted', 'acknowledged')));
create policy add on public.mgmt_perf_reviews for insert to authenticated with check (private.authorize('perf.enter', company_id, null, department_id));
create policy change on public.mgmt_perf_reviews for update to authenticated
  using (private.authorize('perf.enter', company_id, null, department_id)) with check (private.authorize('perf.enter', company_id, null, department_id));

create trigger audit after insert or update or delete on public.mgmt_perf_reviews for each row execute function private.audit();

-- ===== 75_perf_workflow.sql =====
-- A5: submitting and acknowledging reviews, history visibility, and the Access control pages.
create function public.mgmt_review_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.mgmt_perf_reviews; u uuid;
begin
  select * into r from public.mgmt_perf_reviews where id = p_id for update;
  if r.id is null or not private.authorize('perf.enter', r.company_id, null, r.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status not in ('draft', 'returned') then raise exception 'Only a draft or a returned review can be submitted.'; end if;
  if btrim(r.summary) = '' then raise exception 'Write the summary first.'; end if;
  update public.mgmt_perf_reviews set status = 'submitted', submitted_at = now(), submitted_by = auth.uid(), decided_at = null, decided_by = null where id = r.id;
  perform private.strategy_event(r.company_id, 'perf_review', r.id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(r.company_id, 'perf.acknowledge') loop
    perform private.notify(u, r.company_id, 'Performance review to acknowledge: ' || r.code, '/management/reviews?id=' || r.id);
  end loop;
end $$;

create function public.mgmt_review_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.mgmt_perf_reviews;
begin
  if p_decision not in ('acknowledged', 'returned') then raise exception 'The decision must be acknowledged or returned.'; end if;
  if p_decision = 'returned' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Say what needs to change.'; end if;
  select * into r from public.mgmt_perf_reviews where id = p_id for update;
  if r.id is null or not private.authorize('perf.acknowledge', r.company_id, null, r.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'submitted' then raise exception 'Only a submitted review can be decided.'; end if;
  if r.submitted_by = auth.uid() and exists (select 1 from private.mgmt_approvers(r.company_id, 'perf.acknowledge') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must acknowledge or return it.' using errcode = '42501';
  end if;
  update public.mgmt_perf_reviews set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = r.id;
  perform private.strategy_event(r.company_id, 'perf_review', r.id, p_decision, p_comment);
  perform private.notify(r.submitted_by, r.company_id, initcap(p_decision) || ': performance review ' || r.code, '/management/reviews?id=' || r.id);
end $$;
revoke execute on function public.mgmt_review_submit(uuid, text), public.mgmt_review_decide(uuid, text, text) from public, anon;
grant execute on function public.mgmt_review_submit(uuid, text), public.mgmt_review_decide(uuid, text, text) to authenticated;

create or replace function private.mgmt_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'vision_version' then exists (select 1 from public.mgmt_vision_versions where id = p_id)
    when 'strategic_plan' then exists (select 1 from public.mgmt_strategic_plans where id = p_id)
    when 'goal' then exists (select 1 from public.mgmt_goals where id = p_id)
    when 'perf_review' then exists (select 1 from public.mgmt_perf_reviews where id = p_id)
    else false end;
end $$;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('performance', 'Management', 'Department performance', 25, 'perf.read'),
  ('performance-acknowledgement', 'Management', 'Performance review acknowledgement', 26, null);
insert into public.page_permissions (page_key, permission_key) values
  ('performance', 'perf.read'), ('performance', 'perf.manage'), ('performance', 'perf.enter'),
  ('performance-acknowledgement', 'perf.acknowledge');

commit;
