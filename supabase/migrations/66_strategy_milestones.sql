-- A3: milestones of an initiative.
create table public.mgmt_milestones (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  initiative_id uuid not null,
  title text not null check (btrim(title) <> ''),
  due_date date not null,
  progress_status text not null default 'not_started' check (progress_status in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled')),
  completed_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (initiative_id, company_id) references public.mgmt_initiatives (id, company_id)
);
create index on public.mgmt_milestones (initiative_id);

create trigger touch before insert or update on public.mgmt_milestones for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_milestones for each row execute function private.keep_fixed('company_id', 'initiative_id');
create trigger zz_guard before insert or update or delete on public.mgmt_milestones for each row execute function private.strategy_guard();

alter table public.mgmt_milestones enable row level security;
revoke all on public.mgmt_milestones from anon, authenticated;
grant select, delete on public.mgmt_milestones to authenticated;
grant insert (company_id, initiative_id, title, due_date) on public.mgmt_milestones to authenticated;
grant update (title, due_date) on public.mgmt_milestones to authenticated;
create policy read on public.mgmt_milestones for select to authenticated using (exists (select 1 from public.mgmt_initiatives i where i.id = initiative_id));
create policy add on public.mgmt_milestones for insert to authenticated with check (private.authorize('strategy.manage', company_id));
create policy change on public.mgmt_milestones for update to authenticated using (private.authorize('strategy.manage', company_id)) with check (private.authorize('strategy.manage', company_id));
create policy remove on public.mgmt_milestones for delete to authenticated using (private.authorize('strategy.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_milestones for each row execute function private.audit();
