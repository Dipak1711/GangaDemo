-- Table: workflow_steps (steps run one after another)
create table public.workflow_steps (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null,
  company_id uuid not null,
  step_no int not null check (step_no > 0),
  name text not null check (btrim(name) <> ''),
  approver_type text not null check (approver_type in ('role', 'user', 'manager')),
  role_id uuid references public.roles (id),
  user_id uuid references public.user_profiles (id),
  min_amount numeric(14, 2), -- the step applies only from this amount upwards
  unique (workflow_id, step_no),
  check ((approver_type = 'role' and role_id is not null) or (approver_type = 'user' and user_id is not null) or approver_type = 'manager'),
  foreign key (workflow_id, company_id) references public.workflows (id, company_id)
);
alter table public.workflow_steps enable row level security;
revoke all on public.workflow_steps from anon, authenticated;
grant select, insert, update, delete on public.workflow_steps to authenticated;
create policy read on public.workflow_steps for select to authenticated using (private.is_member(company_id));
create policy add on public.workflow_steps for insert to authenticated with check (private.authorize('workflow.manage', company_id));
create policy change on public.workflow_steps for update to authenticated using (private.authorize('workflow.manage', company_id)) with check (private.authorize('workflow.manage', company_id));
create policy remove on public.workflow_steps for delete to authenticated using (private.authorize('workflow.manage', company_id));
create trigger audit after insert or update or delete on public.workflow_steps for each row execute function private.audit();
