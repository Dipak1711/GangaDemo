-- Table: workflow_instance_steps (a copy of the route when the request was made, so later edits do not change it)
create table public.workflow_instance_steps (
  instance_id uuid not null references public.workflow_instances (id),
  company_id uuid not null,
  step_no int not null check (step_no > 0),
  name text not null check (btrim(name) <> ''),
  approver_type text not null check (approver_type in ('role', 'user', 'manager')),
  role_id uuid references public.roles (id),
  user_id uuid references public.user_profiles (id),
  primary key (instance_id, step_no)
);
