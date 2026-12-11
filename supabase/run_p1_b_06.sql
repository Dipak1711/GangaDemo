-- Department B (p1_b_06_channels.sql). Run once.
begin;
-- Department B (Person 1), B4-B8: the sales channels. International, Domestic and Government use the shared customer, enquiry,
-- quotation and order tables filtered by vertical. Dealers (with territories) and Tenders need their own records, built here.
-- Tender documents and results live here; the tender engine in Department J (when built) reads these rows, nothing is copied.

insert into public.permissions (key, description) values
  ('crm.dealer.read', 'View dealers, territories and dealer pricing'),
  ('crm.dealer.manage', 'Register dealers and distributors, manage territories and dealer pricing'),
  ('crm.dealer.approve', 'Approve, reject, suspend or end a dealer'),
  ('crm.tender.read', 'View tenders and projects'),
  ('crm.tender.manage', 'Register tenders, prepare and submit bids, record results'),
  ('crm.tender.approve', 'Approve or reject a bid before it is submitted');
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company'::public.access_scope
from public.roles r cross join public.permissions p
where r.name in ('Administrator', 'Sales Manager', 'Accountant', 'Store Keeper', 'Director') and (p.key like 'crm.dealer.%' or p.key like 'crm.tender.%')
on conflict (role_id, permission_key) do nothing;

-- Documents can belong to a dealer, a tender or an order (agreements, tender papers, purchase orders). Widening a list of allowed values only.
alter table public.documents drop constraint documents_entity_type_check;
alter table public.documents add constraint documents_entity_type_check
  check (entity_type in ('company', 'branch', 'employee', 'customer', 'vendor', 'dealer', 'tender', 'order'));

alter table public.dropdown_items drop constraint dropdown_items_list_key_check;
alter table public.dropdown_items add constraint dropdown_items_list_key_check
  check (list_key in ('documentTypes', 'companyTypes', 'salutations', 'customerTypes', 'leadSources', 'lostReasons', 'contactMethods', 'dealerCategories', 'tenderTypes'));
insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select l.list_key, t.label, t.ord, false
from (values
  ('dealerCategories', array['Authorised dealer', 'Distributor', 'Stockist', 'Sub-dealer', 'Service partner']),
  ('tenderTypes', array['Open tender', 'Limited tender', 'Single tender', 'Rate contract', 'Project', 'Empanelment'])
) as l (list_key, labels)
cross join lateral unnest(l.labels) with ordinality as t (label, ord)
on conflict do nothing;

-- ------------------------------------------------------------ territories
create table public.sales_territories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  notes text not null default '',
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.sales_territories (company_id, lower(name));

-- ------------------------------------------------------------ dealers and distributors
create table public.dealer_profiles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  customer_id uuid not null references public.customers (id),
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  category text not null default '',
  territory_id uuid,
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  credit_limit numeric(14, 2) check (credit_limit is null or credit_limit >= 0),
  agreement_start date,
  agreement_end date,
  status text not null default 'applied' check (status in ('applied', 'under_review', 'approved', 'active', 'suspended', 'terminated', 'rejected')),
  status_note text not null default '',
  decided_at timestamptz,
  decided_by uuid,
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (agreement_end is null or agreement_start is null or agreement_end >= agreement_start),
  unique (company_id, code),
  unique (id, company_id),
  unique (company_id, customer_id),
  foreign key (territory_id, company_id) references public.sales_territories (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create index on public.dealer_profiles (company_id, status);
create index on public.dealer_profiles (territory_id);

-- ------------------------------------------------------------ tenders and projects
create table public.tenders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  title text not null check (btrim(title) <> ''),
  customer_id uuid references public.customers (id),
  authority text not null default '',
  reference_no text not null default '',
  tender_type text not null default '',
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  published_on date,
  submission_deadline date,
  opening_date date,
  currency_id uuid references public.currencies (id),
  estimated_value numeric(16, 2) check (estimated_value is null or estimated_value >= 0),
  emd_amount numeric(14, 2) check (emd_amount is null or emd_amount >= 0),
  eligibility text not null default '',
  technical_requirements text not null default '',
  bid_value numeric(16, 2) check (bid_value is null or bid_value >= 0),
  quotation_id uuid,
  status text not null default 'identified' check (status in ('identified', 'registered', 'preparing', 'pending_approval', 'approved', 'submitted', 'won', 'lost', 'no_bid', 'cancelled')),
  submitted_by uuid,
  submitted_on date,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  result_notes text not null default '',
  department_ref text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (quotation_id, company_id) references public.sales_quotations (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create index on public.tenders (company_id, status);
create index on public.tenders (submission_deadline);

create table public.tender_requirements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  tender_id uuid not null,
  kind text not null default 'document' check (kind in ('eligibility', 'technical', 'document', 'financial')),
  description text not null check (btrim(description) <> ''),
  responsible_user_id uuid references public.user_profiles (id),
  due_date date,
  status text not null default 'pending' check (status in ('pending', 'met', 'not_met', 'not_applicable')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (tender_id, company_id) references public.tenders (id, company_id)
);
create index on public.tender_requirements (tender_id);

alter table public.crm_activities add column dealer_id uuid;
alter table public.crm_activities add column tender_id uuid;
alter table public.crm_activities add foreign key (dealer_id, company_id) references public.dealer_profiles (id, company_id);
alter table public.crm_activities add foreign key (tender_id, company_id) references public.tenders (id, company_id);
create index on public.crm_activities (dealer_id);
create index on public.crm_activities (tender_id);
alter table public.crm_activities drop constraint crm_activities_check;
alter table public.crm_activities add check (customer_id is not null or lead_id is not null or enquiry_id is not null or quotation_id is not null or order_id is not null or dealer_id is not null or tender_id is not null);

-- ------------------------------------------------------------ helpers
create function private.dealer_vertical(p_dealer uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select vertical_id from public.dealer_profiles where id = p_dealer $$;
create function private.tender_vertical(p_tender uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select vertical_id from public.tenders where id = p_tender $$;
create function private.tender_owner(p_tender uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select owner_user_id from public.tenders where id = p_tender $$;
create function private.tender_status(p_tender uuid) returns text
language sql stable security definer set search_path = '' as $$ select status from public.tenders where id = p_tender $$;
revoke execute on function private.dealer_vertical(uuid), private.tender_vertical(uuid), private.tender_owner(uuid), private.tender_status(uuid) from public, anon;
grant execute on function private.dealer_vertical(uuid), private.tender_vertical(uuid), private.tender_owner(uuid), private.tender_status(uuid) to authenticated;

create function private.on_channel_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'dealer_profiles' then new.code := private.next_code('dealer:' || new.company_id, 'DL-', 4);
  else new.code := private.next_code('tender:' || new.company_id, 'TN-', 4); end if;
  return new;
end $$;
revoke execute on function private.on_channel_code() from public;
grant execute on function private.on_channel_code() to authenticated;

create function private.dealer_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  if tg_op = 'INSERT' and not private.customer_is_active(new.customer_id) then raise exception 'The customer must be active.'; end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' and new.owner_user_id is distinct from old.owner_user_id and not private.authorize('crm.assign', new.company_id) then
    raise exception 'You are not allowed to assign this to another person.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.dealer_guard() from public;
grant execute on function private.dealer_guard() to authenticated;

create function private.tender_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' then
    if old.status in ('won', 'lost', 'no_bid', 'cancelled') then raise exception 'This tender is closed and cannot be changed.'; end if;
    if old.status in ('pending_approval', 'approved', 'submitted') and (new.bid_value is distinct from old.bid_value or new.quotation_id is distinct from old.quotation_id) then
      raise exception 'The bid cannot be changed after it has gone for approval.';
    end if;
    if new.owner_user_id is distinct from old.owner_user_id and not private.authorize('crm.assign', new.company_id) then
      raise exception 'You are not allowed to assign this to another person.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.tender_guard() from public;
grant execute on function private.tender_guard() to authenticated;

create function private.tender_req_guard() returns trigger
language plpgsql set search_path = '' as $$
declare tid uuid := case when tg_op = 'DELETE' then old.tender_id else new.tender_id end;
begin
  if current_user = 'authenticated' and private.tender_status(tid) in ('won', 'lost', 'no_bid', 'cancelled') then raise exception 'This tender is closed and cannot be changed.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.tender_req_guard() from public;
grant execute on function private.tender_req_guard() to authenticated;

create trigger touch before insert or update on public.sales_territories for each row execute function private.touch();
create trigger keep_fixed before update on public.sales_territories for each row execute function private.keep_fixed('company_id');
create trigger aa_code before insert on public.dealer_profiles for each row execute function private.on_channel_code();
create trigger touch before insert or update on public.dealer_profiles for each row execute function private.touch();
create trigger keep_fixed before update on public.dealer_profiles for each row execute function private.keep_fixed('company_id', 'code', 'customer_id');
create trigger zz_guard before insert or update on public.dealer_profiles for each row execute function private.dealer_guard();
create trigger aa_code before insert on public.tenders for each row execute function private.on_channel_code();
create trigger touch before insert or update on public.tenders for each row execute function private.touch();
create trigger keep_fixed before update on public.tenders for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_guard before insert or update on public.tenders for each row execute function private.tender_guard();
create trigger touch before insert or update on public.tender_requirements for each row execute function private.touch();
create trigger keep_fixed before update on public.tender_requirements for each row execute function private.keep_fixed('company_id', 'tender_id');
create trigger zz_guard before insert or update or delete on public.tender_requirements for each row execute function private.tender_req_guard();

-- ------------------------------------------------------------ access
alter table public.sales_territories enable row level security;
alter table public.dealer_profiles enable row level security;
alter table public.tenders enable row level security;
alter table public.tender_requirements enable row level security;
revoke all on public.sales_territories, public.dealer_profiles, public.tenders, public.tender_requirements from anon, authenticated;

grant select on public.sales_territories to authenticated;
grant insert (company_id, name, country_id, state_id, notes) on public.sales_territories to authenticated;
grant update (name, country_id, state_id, notes, status) on public.sales_territories to authenticated;
create policy read on public.sales_territories for select to authenticated using (private.authorize('crm.dealer.read', company_id) or private.authorize('crm.dealer.manage', company_id));
create policy add on public.sales_territories for insert to authenticated with check (private.authorize('crm.dealer.manage', company_id));
create policy change on public.sales_territories for update to authenticated using (private.authorize('crm.dealer.manage', company_id)) with check (private.authorize('crm.dealer.manage', company_id));

grant select on public.dealer_profiles to authenticated;
grant insert (company_id, customer_id, vertical_id, owner_user_id, category, territory_id, discount_percent, credit_limit, agreement_start, agreement_end, notes) on public.dealer_profiles to authenticated;
grant update (vertical_id, owner_user_id, category, territory_id, discount_percent, credit_limit, agreement_start, agreement_end, notes) on public.dealer_profiles to authenticated;
create policy read on public.dealer_profiles for select to authenticated
  using (private.authorize('crm.dealer.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.dealer.manage', company_id, null, vertical_id, owner_user_id)
    or private.authorize('crm.dealer.approve', company_id, null, vertical_id, owner_user_id));
create policy add on public.dealer_profiles for insert to authenticated with check (private.authorize('crm.dealer.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.dealer_profiles for update to authenticated
  using (private.authorize('crm.dealer.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.dealer.manage', company_id, null, vertical_id, owner_user_id));

grant select on public.tenders to authenticated;
grant insert (company_id, title, customer_id, authority, reference_no, tender_type, vertical_id, owner_user_id, published_on, submission_deadline, opening_date, currency_id, estimated_value, emd_amount, eligibility, technical_requirements, bid_value, quotation_id, department_ref) on public.tenders to authenticated;
grant update (title, customer_id, authority, reference_no, tender_type, vertical_id, owner_user_id, published_on, submission_deadline, opening_date, currency_id, estimated_value, emd_amount, eligibility, technical_requirements, bid_value, quotation_id, result_notes, department_ref) on public.tenders to authenticated;
create policy read on public.tenders for select to authenticated
  using (private.authorize('crm.tender.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.tender.manage', company_id, null, vertical_id, owner_user_id)
    or private.authorize('crm.tender.approve', company_id, null, vertical_id, owner_user_id));
create policy add on public.tenders for insert to authenticated with check (private.authorize('crm.tender.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.tenders for update to authenticated
  using (private.authorize('crm.tender.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.tender.manage', company_id, null, vertical_id, owner_user_id));

grant select, delete on public.tender_requirements to authenticated;
grant insert (company_id, tender_id, kind, description, responsible_user_id, due_date, status, notes) on public.tender_requirements to authenticated;
grant update (kind, description, responsible_user_id, due_date, status, notes) on public.tender_requirements to authenticated;
create policy read on public.tender_requirements for select to authenticated using (exists (select 1 from public.tenders t where t.id = tender_id));
create policy add on public.tender_requirements for insert to authenticated
  with check (private.authorize('crm.tender.manage', company_id, null, private.tender_vertical(tender_id), private.tender_owner(tender_id)));
create policy change on public.tender_requirements for update to authenticated
  using (private.authorize('crm.tender.manage', company_id, null, private.tender_vertical(tender_id), private.tender_owner(tender_id)))
  with check (private.authorize('crm.tender.manage', company_id, null, private.tender_vertical(tender_id), private.tender_owner(tender_id)));
create policy remove on public.tender_requirements for delete to authenticated
  using (private.authorize('crm.tender.manage', company_id, null, private.tender_vertical(tender_id), private.tender_owner(tender_id)));

drop policy read on public.crm_activities;
create policy read on public.crm_activities for select to authenticated
  using (assigned_user_id = auth.uid()
    or exists (select 1 from public.leads l where l.id = lead_id)
    or exists (select 1 from public.enquiries e where e.id = enquiry_id)
    or exists (select 1 from public.sales_quotations q where q.id = quotation_id)
    or exists (select 1 from public.sales_orders o where o.id = order_id)
    or exists (select 1 from public.dealer_profiles d where d.id = dealer_id)
    or exists (select 1 from public.tenders t where t.id = tender_id)
    or exists (select 1 from public.customer_accounts a where a.customer_id = crm_activities.customer_id and a.company_id = crm_activities.company_id));

create trigger audit after insert or update or delete on public.sales_territories for each row execute function private.audit();
create trigger audit after insert or update or delete on public.dealer_profiles for each row execute function private.audit();
create trigger audit after insert or update or delete on public.tenders for each row execute function private.audit();
create trigger audit after insert or update or delete on public.tender_requirements for each row execute function private.audit();

-- ------------------------------------------------------------ dealer status (approval is a separate right)
create function public.crm_dealer_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare d public.dealer_profiles; allowed text[]; needs_approval boolean;
begin
  select * into d from public.dealer_profiles where id = p_id for update;
  if d.id is null or not private.authorize('crm.dealer.manage', d.company_id, null, d.vertical_id, d.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  allowed := case d.status when 'applied' then array['under_review', 'rejected'] when 'under_review' then array['approved', 'rejected', 'applied'] when 'approved' then array['active', 'rejected']
    when 'active' then array['suspended', 'terminated'] when 'suspended' then array['active', 'terminated'] when 'rejected' then array['applied'] else array[]::text[] end;
  if not (p_status = any (allowed)) then raise exception 'A dealer cannot move from % to %.', replace(d.status, '_', ' '), replace(p_status, '_', ' '); end if;
  needs_approval := p_status in ('approved', 'rejected', 'suspended', 'terminated');
  if needs_approval and not private.authorize('crm.dealer.approve', d.company_id, null, d.vertical_id, d.owner_user_id) then raise exception 'Only an approver can do this.' using errcode = '42501'; end if;
  if p_status = 'approved' and d.created_by = auth.uid() and exists (select 1 from private.approvers(d.company_id, 'crm.dealer.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who registered the dealer must approve.' using errcode = '42501';
  end if;
  if p_status in ('rejected', 'suspended', 'terminated') and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  if p_status = 'active' and d.agreement_start is null then raise exception 'Enter the agreement start date before activating.'; end if;
  update public.dealer_profiles set status = p_status, status_note = coalesce(p_note, ''),
    decided_at = case when needs_approval then now() else decided_at end, decided_by = case when needs_approval then auth.uid() else decided_by end where id = d.id;
  insert into public.crm_activities (company_id, customer_id, dealer_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (d.company_id, d.customer_id, d.id, 'status', 'Dealer ' || replace(p_status, '_', ' '), coalesce(p_note, ''), 'done', now(), true, auth.uid());
end $$;
revoke execute on function public.crm_dealer_set_status(uuid, text, text) from public, anon;
grant execute on function public.crm_dealer_set_status(uuid, text, text) to authenticated;

-- ------------------------------------------------------------ tender status
create function public.crm_tender_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tenders; allowed text[]; a uuid;
begin
  select * into t from public.tenders where id = p_id for update;
  if t.id is null or not private.authorize('crm.tender.manage', t.company_id, null, t.vertical_id, t.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  allowed := case t.status when 'identified' then array['registered', 'no_bid', 'cancelled'] when 'registered' then array['preparing', 'no_bid', 'cancelled']
    when 'preparing' then array['pending_approval', 'no_bid', 'cancelled'] when 'pending_approval' then array['preparing'] when 'approved' then array['submitted', 'preparing', 'cancelled']
    when 'submitted' then array['won', 'lost', 'cancelled'] else array[]::text[] end;
  if not (p_status = any (allowed)) then raise exception 'A tender cannot move from % to %.', replace(t.status, '_', ' '), replace(p_status, '_', ' '); end if;
  if p_status in ('no_bid', 'cancelled', 'lost') and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  if p_status = 'pending_approval' then
    if coalesce(t.bid_value, 0) <= 0 then raise exception 'Enter the bid value before sending the bid for approval.'; end if;
    if exists (select 1 from public.tender_requirements where tender_id = t.id and status = 'pending') then raise exception 'Every requirement must be marked met, not met or not applicable first.'; end if;
  end if;
  update public.tenders set status = p_status,
    submitted_by = case when p_status = 'pending_approval' then auth.uid() else submitted_by end,
    submitted_on = case when p_status = 'submitted' then current_date else submitted_on end,
    result_notes = case when p_status in ('won', 'lost') and btrim(coalesce(p_note, '')) <> '' then p_note else result_notes end where id = t.id;
  insert into public.crm_activities (company_id, customer_id, tender_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (t.company_id, t.customer_id, t.id, 'status', 'Tender ' || replace(p_status, '_', ' '), coalesce(p_note, ''), 'done', now(), true, auth.uid());
  if p_status = 'pending_approval' then
    for a in select x from private.approvers(t.company_id, 'crm.tender.approve') x where x <> auth.uid() loop
      perform private.notify(a, t.company_id, 'Tender bid ' || t.code || ' needs approval', '/sales/tenders?id=' || t.id);
    end loop;
  end if;
end $$;
revoke execute on function public.crm_tender_set_status(uuid, text, text) from public, anon;
grant execute on function public.crm_tender_set_status(uuid, text, text) to authenticated;

create function public.crm_tender_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tenders;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into t from public.tenders where id = p_id for update;
  if t.id is null or not private.authorize('crm.tender.approve', t.company_id, null, t.vertical_id, t.owner_user_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if t.status <> 'pending_approval' then raise exception 'Only a bid waiting for approval can be decided.'; end if;
  if t.submitted_by = auth.uid() and exists (select 1 from private.approvers(t.company_id, 'crm.tender.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who sent it must approve or reject it.' using errcode = '42501';
  end if;
  update public.tenders set status = case when p_decision = 'approved' then 'approved' else 'preparing' end, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = t.id;
  insert into public.crm_activities (company_id, customer_id, tender_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (t.company_id, t.customer_id, t.id, 'status', case when p_decision = 'approved' then 'Bid approved' else 'Bid rejected, back to preparation' end, coalesce(p_comment, ''), 'done', now(), true, auth.uid());
  perform private.notify(t.submitted_by, t.company_id, initcap(p_decision) || ': tender bid ' || t.code, '/sales/tenders?id=' || t.id);
end $$;
revoke execute on function public.crm_tender_decide(uuid, text, text) from public, anon;
grant execute on function public.crm_tender_decide(uuid, text, text) to authenticated;

-- ------------------------------------------------------------ pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('sales-dealers', 'Sales and Marketing', 'Dealers and distributors', 120, 'crm.dealer.read'),
  ('sales-territories', 'Sales and Marketing', 'Territories', 121, 'crm.dealer.read'),
  ('sales-tenders', 'Sales and Marketing', 'Tenders and projects', 122, 'crm.tender.read'),
  ('sales-channels', 'Sales and Marketing', 'Sales channels and central operations', 123, 'crm.customer.read');
insert into public.page_permissions (page_key, permission_key) values
  ('sales-dealers', 'crm.dealer.read'), ('sales-dealers', 'crm.dealer.manage'), ('sales-dealers', 'crm.dealer.approve'),
  ('sales-territories', 'crm.dealer.read'), ('sales-territories', 'crm.dealer.manage'),
  ('sales-tenders', 'crm.tender.read'), ('sales-tenders', 'crm.tender.manage'), ('sales-tenders', 'crm.tender.approve'),
  ('sales-channels', 'crm.customer.read');
commit;
