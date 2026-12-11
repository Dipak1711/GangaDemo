-- Department B (p1_b_07_marketing_service.sql). Run once.
begin;
-- Department B (Person 1), B13-B14: marketing (campaigns and exhibitions) and customer service (complaints, returns, replacements, feedback).
-- Campaign materials and service evidence are documents. Leads gain a campaign link so performance comes from real leads and orders.

insert into public.permissions (key, description) values
  ('crm.campaign.read', 'View campaigns, exhibitions and their results'),
  ('crm.campaign.manage', 'Plan and run campaigns and exhibitions, set budgets'),
  ('crm.case.read', 'View complaints, returns and service cases'),
  ('crm.case.manage', 'Log, progress and close complaints, returns and service cases');
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company'::public.access_scope
from public.roles r cross join public.permissions p
where r.name in ('Administrator', 'Sales Manager', 'Accountant', 'Store Keeper', 'Director') and (p.key like 'crm.campaign.%' or p.key like 'crm.case.%')
on conflict (role_id, permission_key) do nothing;

alter table public.documents drop constraint documents_entity_type_check;
alter table public.documents add constraint documents_entity_type_check
  check (entity_type in ('company', 'branch', 'employee', 'customer', 'vendor', 'dealer', 'tender', 'order', 'campaign', 'case'));

-- ------------------------------------------------------------ campaigns and exhibitions
create table public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  name text not null check (btrim(name) <> ''),
  kind text not null default 'campaign' check (kind in ('campaign', 'exhibition')),
  vertical_id uuid,
  owner_user_id uuid references public.user_profiles (id),
  venue text not null default '',
  start_date date,
  end_date date,
  budget numeric(14, 2) not null default 0 check (budget >= 0),
  actual_spend numeric(14, 2) not null default 0 check (actual_spend >= 0),
  objective text not null default '',
  result_notes text not null default '',
  status text not null default 'planned' check (status in ('planned', 'active', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (end_date is null or start_date is null or end_date >= start_date),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create index on public.marketing_campaigns (company_id, status);

alter table public.leads add column campaign_id uuid;
alter table public.leads add foreign key (campaign_id, company_id) references public.marketing_campaigns (id, company_id);
create index on public.leads (campaign_id);
grant insert (campaign_id) on public.leads to authenticated;
grant update (campaign_id) on public.leads to authenticated;

-- ------------------------------------------------------------ customer service cases
create table public.service_cases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  kind text not null default 'complaint' check (kind in ('complaint', 'service_request', 'return', 'replacement', 'feedback')),
  customer_id uuid not null references public.customers (id),
  order_id uuid,
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  subject text not null check (btrim(subject) <> ''),
  description text not null default '',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  item_id uuid references public.items (id),
  quantity numeric(14, 3) check (quantity is null or quantity > 0),
  under_warranty boolean not null default false,
  warranty_ref text not null default '',
  opened_on date not null default current_date,
  due_on date,
  status text not null default 'open' check (status in ('open', 'in_progress', 'awaiting_customer', 'resolved', 'closed', 'cancelled')),
  resolution_type text check (resolution_type in ('repair', 'replace', 'refund', 'credit_note', 'advice', 'no_action')),
  resolution text not null default '',
  resolved_at timestamptz,
  satisfaction_rating int check (satisfaction_rating between 1 and 5),
  satisfaction_comment text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (due_on is null or due_on >= opened_on),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (order_id, company_id) references public.sales_orders (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create index on public.service_cases (company_id, status);
create index on public.service_cases (customer_id);

alter table public.crm_activities add column case_id uuid;
alter table public.crm_activities add foreign key (case_id, company_id) references public.service_cases (id, company_id);
create index on public.crm_activities (case_id);
alter table public.crm_activities drop constraint crm_activities_check;
alter table public.crm_activities add check (customer_id is not null or lead_id is not null or enquiry_id is not null or quotation_id is not null or order_id is not null or dealer_id is not null or tender_id is not null or case_id is not null);

-- ------------------------------------------------------------ guards and codes
create function private.on_service_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'marketing_campaigns' then new.code := private.next_code('campaign:' || new.company_id, 'MK-', 4);
  else new.code := private.next_code('case:' || new.company_id, 'CS-', 4); end if;
  return new;
end $$;
revoke execute on function private.on_service_code() from public;
grant execute on function private.on_service_code() to authenticated;

create function private.order_customer(p_order uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select customer_id from public.sales_orders where id = p_order $$;
revoke execute on function private.order_customer(uuid) from public, anon;
grant execute on function private.order_customer(uuid) to authenticated;

create function private.campaign_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.vertical_id is not null and not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  return new;
end $$;
revoke execute on function private.campaign_guard() from public;
grant execute on function private.campaign_guard() to authenticated;

create function private.case_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  if new.order_id is not null and private.order_customer(new.order_id) <> new.customer_id then raise exception 'The order belongs to a different customer.'; end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' then
    if old.status in ('closed', 'cancelled') then raise exception 'This case is closed and cannot be changed.'; end if;
    if new.owner_user_id is distinct from old.owner_user_id and not private.authorize('crm.assign', new.company_id) then
      raise exception 'You are not allowed to assign this to another person.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.case_guard() from public;
grant execute on function private.case_guard() to authenticated;

create trigger aa_code before insert on public.marketing_campaigns for each row execute function private.on_service_code();
create trigger touch before insert or update on public.marketing_campaigns for each row execute function private.touch();
create trigger keep_fixed before update on public.marketing_campaigns for each row execute function private.keep_fixed('company_id', 'code', 'kind');
create trigger zz_guard before insert or update on public.marketing_campaigns for each row execute function private.campaign_guard();
create trigger aa_code before insert on public.service_cases for each row execute function private.on_service_code();
create trigger touch before insert or update on public.service_cases for each row execute function private.touch();
create trigger keep_fixed before update on public.service_cases for each row execute function private.keep_fixed('company_id', 'code', 'customer_id', 'kind');
create trigger zz_guard before insert or update on public.service_cases for each row execute function private.case_guard();

-- ------------------------------------------------------------ access
alter table public.marketing_campaigns enable row level security;
alter table public.service_cases enable row level security;
revoke all on public.marketing_campaigns, public.service_cases from anon, authenticated;

grant select on public.marketing_campaigns to authenticated;
grant insert (company_id, name, kind, vertical_id, owner_user_id, venue, start_date, end_date, budget, actual_spend, objective) on public.marketing_campaigns to authenticated;
grant update (name, vertical_id, owner_user_id, venue, start_date, end_date, budget, actual_spend, objective, result_notes, status) on public.marketing_campaigns to authenticated;
create policy read on public.marketing_campaigns for select to authenticated
  using (private.authorize('crm.campaign.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.campaign.manage', company_id, null, vertical_id, owner_user_id));
create policy add on public.marketing_campaigns for insert to authenticated with check (private.authorize('crm.campaign.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.marketing_campaigns for update to authenticated
  using (private.authorize('crm.campaign.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.campaign.manage', company_id, null, vertical_id, owner_user_id));

grant select on public.service_cases to authenticated;
grant insert (company_id, kind, customer_id, order_id, vertical_id, owner_user_id, subject, description, priority, item_id, quantity, under_warranty, warranty_ref, opened_on, due_on) on public.service_cases to authenticated;
grant update (order_id, vertical_id, owner_user_id, subject, description, priority, item_id, quantity, under_warranty, warranty_ref, due_on) on public.service_cases to authenticated;
create policy read on public.service_cases for select to authenticated
  using (private.authorize('crm.case.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.case.manage', company_id, null, vertical_id, owner_user_id));
create policy add on public.service_cases for insert to authenticated with check (private.authorize('crm.case.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.service_cases for update to authenticated
  using (private.authorize('crm.case.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.case.manage', company_id, null, vertical_id, owner_user_id));

drop policy read on public.crm_activities;
create policy read on public.crm_activities for select to authenticated
  using (assigned_user_id = auth.uid()
    or exists (select 1 from public.leads l where l.id = lead_id)
    or exists (select 1 from public.enquiries e where e.id = enquiry_id)
    or exists (select 1 from public.sales_quotations q where q.id = quotation_id)
    or exists (select 1 from public.sales_orders o where o.id = order_id)
    or exists (select 1 from public.dealer_profiles d where d.id = dealer_id)
    or exists (select 1 from public.tenders t where t.id = tender_id)
    or exists (select 1 from public.service_cases s where s.id = case_id)
    or exists (select 1 from public.customer_accounts a where a.customer_id = crm_activities.customer_id and a.company_id = crm_activities.company_id));

create trigger audit after insert or update or delete on public.marketing_campaigns for each row execute function private.audit();
create trigger audit after insert or update or delete on public.service_cases for each row execute function private.audit();

-- ------------------------------------------------------------ case status and customer feedback
create function public.crm_case_set_status(p_id uuid, p_status text, p_note text default '', p_resolution_type text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.service_cases; allowed text[];
begin
  select * into c from public.service_cases where id = p_id for update;
  if c.id is null or not private.authorize('crm.case.manage', c.company_id, null, c.vertical_id, c.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  allowed := case c.status when 'open' then array['in_progress', 'cancelled'] when 'in_progress' then array['awaiting_customer', 'resolved', 'cancelled']
    when 'awaiting_customer' then array['in_progress', 'resolved', 'cancelled'] when 'resolved' then array['closed', 'in_progress'] else array[]::text[] end;
  if not (p_status = any (allowed)) then raise exception 'A case cannot move from % to %.', replace(c.status, '_', ' '), replace(p_status, '_', ' '); end if;
  if p_status = 'cancelled' and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  if p_status = 'resolved' and (btrim(coalesce(p_note, '')) = '' or p_resolution_type is null) then raise exception 'Say how it was resolved and what was done.'; end if;
  update public.service_cases set status = p_status,
    resolution = case when p_status = 'resolved' then p_note else resolution end,
    resolution_type = case when p_status = 'resolved' then p_resolution_type else resolution_type end,
    resolved_at = case when p_status = 'resolved' then now() when p_status = 'in_progress' and c.status = 'resolved' then null else resolved_at end where id = c.id;
  insert into public.crm_activities (company_id, customer_id, case_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (c.company_id, c.customer_id, c.id, 'status', 'Case ' || replace(p_status, '_', ' '), coalesce(p_note, ''), 'done', now(), true, auth.uid());
end $$;
revoke execute on function public.crm_case_set_status(uuid, text, text, text) from public, anon;
grant execute on function public.crm_case_set_status(uuid, text, text, text) to authenticated;

create function public.crm_case_feedback(p_id uuid, p_rating int, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare c public.service_cases;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'The rating must be from 1 to 5.'; end if;
  select * into c from public.service_cases where id = p_id for update;
  if c.id is null or not private.authorize('crm.case.manage', c.company_id, null, c.vertical_id, c.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if c.status not in ('resolved', 'closed') then raise exception 'Record satisfaction once the case is resolved.'; end if;
  if c.satisfaction_rating is not null then raise exception 'The customer''s satisfaction has already been recorded.'; end if;
  update public.service_cases set satisfaction_rating = p_rating, satisfaction_comment = coalesce(p_comment, '') where id = c.id;
  insert into public.crm_activities (company_id, customer_id, case_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (c.company_id, c.customer_id, c.id, 'status', 'Customer satisfaction ' || p_rating || ' of 5', coalesce(p_comment, ''), 'done', now(), true, auth.uid());
end $$;
revoke execute on function public.crm_case_feedback(uuid, int, text) from public, anon;
grant execute on function public.crm_case_feedback(uuid, int, text) to authenticated;

-- ------------------------------------------------------------ pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('sales-campaigns', 'Sales and Marketing', 'Campaigns and exhibitions', 130, 'crm.campaign.read'),
  ('sales-cases', 'Sales and Marketing', 'Complaints, returns and service', 140, 'crm.case.read');
insert into public.page_permissions (page_key, permission_key) values
  ('sales-campaigns', 'crm.campaign.read'), ('sales-campaigns', 'crm.campaign.manage'),
  ('sales-cases', 'crm.case.read'), ('sales-cases', 'crm.case.manage');
commit;
