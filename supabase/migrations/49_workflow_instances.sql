-- Table: workflow_instances (one request going through a route)
create table public.workflow_instances (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  workflow_id uuid not null references public.workflows (id),
  workflow_name text not null,
  title text not null check (btrim(title) <> ''),
  details text not null default '',
  amount numeric(14, 2),
  status text not null default 'pending' check (status in ('pending', 'returned', 'approved', 'rejected', 'cancelled')),
  current_step int not null default 1,
  requested_by uuid not null,
  requested_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.workflow_instances (company_id, status);
