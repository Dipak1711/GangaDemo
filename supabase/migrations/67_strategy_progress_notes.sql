-- A3: progress notes on objectives, initiatives and milestones. Added by mgmt_add_progress only, never changed.
create table public.mgmt_progress_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  entity_type text not null check (entity_type in ('objective', 'initiative', 'milestone')),
  entity_id uuid not null,
  status text not null check (status in ('not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled')),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index on public.mgmt_progress_notes (entity_type, entity_id);
create trigger zz_append_only before update or delete on public.mgmt_progress_notes for each row execute function private.strategy_append_only();

alter table public.mgmt_progress_notes enable row level security;
revoke all on public.mgmt_progress_notes from anon, authenticated;
grant select on public.mgmt_progress_notes to authenticated;
-- A note is visible with the thing it is about.
create policy read on public.mgmt_progress_notes for select to authenticated using (
  private.authorize('strategy.read', company_id) and (
    (entity_type = 'objective' and exists (select 1 from public.mgmt_plan_objectives x where x.id = entity_id))
    or (entity_type = 'initiative' and exists (select 1 from public.mgmt_initiatives x where x.id = entity_id))
    or (entity_type = 'milestone' and exists (select 1 from public.mgmt_milestones x where x.id = entity_id)))
);

create trigger audit after insert on public.mgmt_progress_notes for each row execute function private.audit();
