-- Department B, B0a (file p1_b_01_sales_foundation.sql), for a project that already has files 01 to 88. Run once.
begin;
-- Department B (Person 1), B0a: Sales foundation.
-- Permissions, the six sales verticals under department B, controlled lists, customer columns, page list.
-- Runs once, after files 01 to 88. Nothing here changes or replaces an existing function.

-- ------------------------------------------------------------ permissions
insert into public.permissions (key, description) values
  ('crm.customer.read', 'View customers, their contacts and addresses'),
  ('crm.customer.manage', 'Add and edit customers, contacts, addresses and sales assignment'),
  ('crm.lead.read', 'View leads'),
  ('crm.lead.manage', 'Add and edit leads, change their status and convert them'),
  ('crm.enquiry.read', 'View enquiries'),
  ('crm.enquiry.manage', 'Add and edit enquiries and change their status'),
  ('crm.activity.manage', 'Record and complete follow-ups and interactions'),
  ('crm.assign', 'Change the vertical or owner of a customer, lead or enquiry'),
  ('sales.dashboard.read', 'View the sales dashboard and sales reports');

-- The same people who hold full access today (everyone except role.assign, which stays with the Administrator).
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company'::public.access_scope
from public.roles r cross join public.permissions p
where r.name in ('Administrator', 'Sales Manager', 'Accountant', 'Store Keeper', 'Director')
  and (p.key like 'crm.%' or p.key = 'sales.dashboard.read')
on conflict (role_id, permission_key) do nothing;

-- ------------------------------------------------------------ the six verticals: sub-departments of department B
create function private.add_sales_verticals(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  select id into b from public.departments where company_id = p_company and code = 'B' and parent_id is null limit 1;
  if b is null then return; end if;
  insert into public.departments (company_id, parent_id, code, name)
  select p_company, b, v.code, v.name
  from (values
    ('B1', 'International Sales'),
    ('B2', 'Domestic Sales'),
    ('B3', 'Dealer and Distributor Sales'),
    ('B4', 'Government and Institutional Sales'),
    ('B5', 'Tender and Project Sales'),
    ('B6', 'Central Sales Operations')
  ) as v (code, name)
  where not exists (select 1 from public.departments d where d.company_id = p_company and lower(d.name) = lower(v.name) and d.archived_at is null);
end $$;
revoke execute on function private.add_sales_verticals(uuid) from public, anon, authenticated;

-- A new company gets them too. This trigger sorts after the one that creates the standard departments, so department B exists first.
create function private.on_company_verticals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.add_sales_verticals(new.id);
  return new;
end $$;
revoke execute on function private.on_company_verticals() from public, anon, authenticated;
create trigger add_sales_verticals after insert on public.companies for each row execute function private.on_company_verticals();

-- Companies that already exist.
select private.add_sales_verticals(id) from public.companies;

-- ------------------------------------------------------------ controlled lists (rows in the existing table, no new tables)
alter table public.dropdown_items drop constraint dropdown_items_list_key_check;
alter table public.dropdown_items add constraint dropdown_items_list_key_check
  check (list_key in ('documentTypes', 'companyTypes', 'salutations', 'customerTypes', 'leadSources', 'lostReasons', 'contactMethods'));

insert into public.dropdown_items (list_key, label, sort_order, is_identity)
select l.list_key, t.label, t.ord, false
from (values
  ('customerTypes', array['Dealer', 'Distributor', 'Farmer', 'Government body', 'Institution', 'Corporate', 'Exporter or importer', 'Individual']),
  ('leadSources', array['Website', 'Phone', 'Referral', 'Exhibition', 'IndiaMART', 'Walk-in', 'Social media', 'Other']),
  ('lostReasons', array['Price', 'Competitor', 'No response', 'Requirement changed', 'Out of scope', 'Other']),
  ('contactMethods', array['Call', 'Meeting', 'Visit', 'Email', 'WhatsApp'])
) as l (list_key, labels)
cross join lateral unnest(l.labels) with ordinality as t (label, ord)
on conflict do nothing;

-- ------------------------------------------------------------ customers: type, WhatsApp, a primary contact
alter table public.customers add column party_type text not null default 'company' check (party_type in ('company', 'individual'));
alter table public.customer_contacts add column whatsapp text not null default '';
alter table public.customer_contacts add column is_primary boolean not null default false;
create unique index on public.customer_contacts (customer_id) where is_primary;

-- Sales roles reach customers through the CRM keys, in addition to the master-data keys that Accounts and Stores use.
drop policy read on public.customers;
drop policy add on public.customers;
drop policy change on public.customers;
create policy read on public.customers for select to authenticated using (private.has_anywhere('master.read') or private.has_anywhere('crm.customer.read'));
create policy add on public.customers for insert to authenticated with check (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));
create policy change on public.customers for update to authenticated
  using (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'))
  with check (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));

drop policy read on public.customer_contacts;
drop policy add on public.customer_contacts;
drop policy change on public.customer_contacts;
drop policy remove on public.customer_contacts;
create policy read on public.customer_contacts for select to authenticated using (private.has_anywhere('master.read') or private.has_anywhere('crm.customer.read'));
create policy add on public.customer_contacts for insert to authenticated with check (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));
create policy change on public.customer_contacts for update to authenticated
  using (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'))
  with check (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));
create policy remove on public.customer_contacts for delete to authenticated using (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));

drop policy read on public.customer_addresses;
drop policy add on public.customer_addresses;
drop policy change on public.customer_addresses;
drop policy remove on public.customer_addresses;
create policy read on public.customer_addresses for select to authenticated using (private.has_anywhere('master.read') or private.has_anywhere('crm.customer.read'));
create policy add on public.customer_addresses for insert to authenticated with check (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));
create policy change on public.customer_addresses for update to authenticated
  using (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'))
  with check (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));
create policy remove on public.customer_addresses for delete to authenticated using (private.has_anywhere('master.manage') or private.has_anywhere('crm.customer.manage'));

-- ------------------------------------------------------------ pages and Management data sources
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('sales-dashboard', 'Sales and Marketing', 'Sales dashboard', 100, 'sales.dashboard.read'),
  ('crm-customers', 'Sales and Marketing', 'Customers', 101, 'crm.customer.read'),
  ('crm-leads', 'Sales and Marketing', 'Leads', 102, 'crm.lead.read'),
  ('crm-enquiries', 'Sales and Marketing', 'Enquiries', 103, 'crm.enquiry.read'),
  ('crm-followups', 'Sales and Marketing', 'Follow-ups', 104, 'crm.activity.manage');
insert into public.page_permissions (page_key, permission_key) values
  ('sales-dashboard', 'sales.dashboard.read'),
  ('crm-customers', 'crm.customer.read'), ('crm-customers', 'crm.customer.manage'),
  ('crm-leads', 'crm.lead.read'), ('crm-leads', 'crm.lead.manage'),
  ('crm-enquiries', 'crm.enquiry.read'), ('crm-enquiries', 'crm.enquiry.manage'),
  ('crm-followups', 'crm.activity.manage');

insert into public.mgmt_data_sources (key, module, label, unit) values
  ('crm.leads_converted', 'Sales and CRM', 'Leads converted', 'count'),
  ('crm.followups_done', 'Sales and CRM', 'Follow-ups completed', 'count')
on conflict do nothing;
commit;
