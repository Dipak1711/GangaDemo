-- A8 Policies and SOPs: permissions, the policy record, and its versions.
insert into public.permissions (key, description) values
  ('policy.read', 'View published policies and SOPs'),
  ('policy.manage', 'Draft policies and SOPs and see who has acknowledged them'),
  ('policy.approve', 'Approve or reject policy and SOP versions');

insert into public.role_permissions (role_id, permission_key, scope)
select rp.role_id, k.key, rp.scope
from public.role_permissions rp
cross join (values ('policy.read'), ('policy.manage'), ('policy.approve')) as k (key)
where rp.permission_key = 'management.manage'
on conflict do nothing;

-- Is the signed-in person the owner of a record?
create function private.owns(p_employee uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return p_employee is not null and exists (select 1 from public.employees e where e.id = p_employee and e.user_id = auth.uid());
end $$;
revoke execute on function private.owns(uuid) from public;
grant execute on function private.owns(uuid) to authenticated;

create table public.mgmt_policies (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  kind text not null check (kind in ('policy', 'sop')),
  title text not null check (btrim(title) <> ''),
  category text not null default '',
  owner_department_id uuid,
  audience_department_id uuid,
  review_every_months int check (review_every_months is null or review_every_months between 1 and 60),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (owner_department_id, company_id) references public.departments (id, company_id),
  foreign key (audience_department_id, company_id) references public.departments (id, company_id)
);

create function private.policy_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('policy:' || new.kind || ':' || new.company_id, case new.kind when 'sop' then 'SOP-' else 'POL-' end, 4);
  return new;
end $$;
revoke execute on function private.policy_code() from public;
grant execute on function private.policy_code() to authenticated;

create trigger touch before insert or update on public.mgmt_policies for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_policies for each row execute function private.keep_fixed('company_id', 'code', 'kind');
create trigger zz_code before insert on public.mgmt_policies for each row execute function private.policy_code();

alter table public.mgmt_policies enable row level security;
revoke all on public.mgmt_policies from anon, authenticated;
grant select on public.mgmt_policies to authenticated;
grant insert (company_id, kind, title, category, owner_department_id, audience_department_id, review_every_months) on public.mgmt_policies to authenticated;
grant update (title, category, owner_department_id, audience_department_id, review_every_months, archived_at) on public.mgmt_policies to authenticated;
create policy read on public.mgmt_policies for select to authenticated using (private.authorize('policy.read', company_id) or private.authorize('policy.manage', company_id));
create policy add on public.mgmt_policies for insert to authenticated with check (private.authorize('policy.manage', company_id));
create policy change on public.mgmt_policies for update to authenticated using (private.authorize('policy.manage', company_id)) with check (private.authorize('policy.manage', company_id));
create trigger audit after insert or update or delete on public.mgmt_policies for each row execute function private.audit();

create table public.mgmt_policy_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  policy_id uuid not null,
  version_no int not null,
  summary text not null default '',
  body text not null default '',
  document_id uuid references public.documents (id),
  effective_from date,
  review_due date,
  change_note text not null default '',
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived')),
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
  unique (policy_id, version_no),
  unique (id, company_id),
  foreign key (policy_id, company_id) references public.mgmt_policies (id, company_id)
);
create unique index one_approved_policy_version on public.mgmt_policy_versions (policy_id) where status = 'approved';
create unique index one_open_policy_version on public.mgmt_policy_versions (policy_id) where status in ('draft', 'submitted');

create function private.on_policy_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version_no := coalesce((select max(version_no) from public.mgmt_policy_versions where policy_id = new.policy_id), 0) + 1;
  end if;
  if new.document_id is not null and not exists (select 1 from public.documents d where d.id = new.document_id and d.company_id = new.company_id) then
    raise exception 'That document belongs to another company.';
  end if;
  return new;
end $$;
revoke execute on function private.on_policy_version() from public;
grant execute on function private.on_policy_version() to authenticated;

create trigger touch before insert or update on public.mgmt_policy_versions for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_policy_versions for each row execute function private.keep_fixed('company_id', 'policy_id', 'version_no');
create trigger zz_version before insert or update on public.mgmt_policy_versions for each row execute function private.on_policy_version();
create trigger zz_guard before update on public.mgmt_policy_versions for each row execute function private.strategy_root_guard();

alter table public.mgmt_policy_versions enable row level security;
revoke all on public.mgmt_policy_versions from anon, authenticated;
grant select on public.mgmt_policy_versions to authenticated;
grant update (summary, body, document_id, effective_from, change_note) on public.mgmt_policy_versions to authenticated;
create policy read on public.mgmt_policy_versions for select to authenticated
  using ((private.authorize('policy.read', company_id) and status in ('approved', 'superseded')) or private.authorize('policy.manage', company_id) or private.authorize('policy.approve', company_id));
create policy change on public.mgmt_policy_versions for update to authenticated
  using (private.authorize('policy.manage', company_id)) with check (private.authorize('policy.manage', company_id));
create trigger audit after insert or update or delete on public.mgmt_policy_versions for each row execute function private.audit();
