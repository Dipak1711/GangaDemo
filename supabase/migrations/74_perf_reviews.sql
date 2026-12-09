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
