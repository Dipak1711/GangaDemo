-- Files 23 onwards, for a project where files 01 to 22 already ran. Run once. All or nothing.

begin;

set local check_function_bodies = off;

-- ===== 23_setup_part2.sql =====
-- Shared helpers for master data, documents, tasks and approvals. Run before files 24 onwards.
set check_function_bodies = off;

-- For records shared by all companies: holding the permission in any company is enough.
create function private.has_anywhere(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_system_admin() or (private.is_active_user() and exists (
    select 1 from public.user_role_assignments ura
    join public.role_permissions rp on rp.role_id = ura.role_id
    where ura.user_id = auth.uid() and rp.permission_key = p_permission and ura.revoked_at is null
      and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)
  ))
$$;

create function private.user_in_company(p_user uuid, p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_profiles p where p.id = p_user and p.status = 'active' and (
    exists (select 1 from public.system_admins s where s.user_id = p_user)
    or exists (select 1 from public.user_role_assignments u where u.user_id = p_user and u.company_id = p_company and u.revoked_at is null
               and u.valid_from <= current_date and (u.valid_to is null or u.valid_to >= current_date))))
$$;

create function private.notify(p_user uuid, p_company uuid, p_title text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, company_id, title, link)
  select p_user, p_company, p_title, p_link where p_user is not null and p_user is distinct from auth.uid()
$$;

-- Columns named in the trigger keep the value they were created with.
create function private.keep_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin
  new := jsonb_populate_record(new, (select jsonb_object_agg(k, to_jsonb(old) -> k) from unnest(tg_argv) as k));
  return new;
end $$;

create function private.master_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code(tg_table_name, tg_argv[0] || '-', 4);
  return new;
end $$;

revoke execute on function private.has_anywhere(text), private.user_in_company(uuid, uuid),
  private.notify(uuid, uuid, text, text), private.master_code(), private.keep_fixed() from public;
grant execute on function private.has_anywhere(text), private.user_in_company(uuid, uuid) to authenticated;

insert into public.permissions (key, description) values
  ('master.read', 'View master data'),
  ('master.manage', 'Add and edit master data'),
  ('document.read', 'View documents'),
  ('document.upload', 'Add documents and versions'),
  ('document.confidential', 'View confidential documents'),
  ('task.create', 'Create tasks'),
  ('task.read', 'View other people''s tasks'),
  ('workflow.manage', 'Set up approval workflows');

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company' from public.roles r cross join public.permissions p
where r.name = 'ERP Administrator' and not exists (select 1 from public.role_permissions x where x.role_id = r.id and x.permission_key = p.key);

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.permission_key, g.scope::public.access_scope
from (values
  ('Management', 'master.read', 'company'),
  ('Management', 'document.read', 'company'),
  ('Management', 'task.read', 'company'),
  ('Management', 'task.create', 'company'),
  ('HR Officer', 'master.read', 'company'),
  ('HR Officer', 'document.read', 'company'),
  ('HR Officer', 'document.upload', 'company'),
  ('HR Officer', 'document.confidential', 'company'),
  ('HR Officer', 'task.create', 'company'),
  ('Department Manager', 'master.read', 'company'),
  ('Department Manager', 'document.read', 'department'),
  ('Department Manager', 'document.upload', 'department'),
  ('Department Manager', 'task.read', 'department'),
  ('Department Manager', 'task.create', 'company'),
  ('Department Employee', 'master.read', 'company'),
  ('Department Employee', 'document.read', 'department'),
  ('Department Employee', 'task.create', 'company')
) as g (role_name, permission_key, scope)
join public.roles r on r.name = g.role_name;

-- ===== 24_countries.sql =====
-- Table: countries (shared by all companies)

create table public.countries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  iso_code text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.countries (lower(name));

create trigger touch before insert or update on public.countries for each row execute function private.touch();

alter table public.countries enable row level security;
revoke all on public.countries from anon, authenticated;
grant select, insert, update on public.countries to authenticated;

create policy read on public.countries for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.countries for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.countries for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.countries (name, iso_code) values ('India', 'IN'), ('United Arab Emirates', 'AE'), ('United States', 'US'), ('Kenya', 'KE'), ('Nepal', 'NP');

create trigger audit after insert or update or delete on public.countries for each row execute function private.audit();

-- ===== 25_states.sql =====
-- Table: states (shared by all companies)

create table public.states (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null references public.countries (id),
  name text not null check (btrim(name) <> ''),
  gst_code text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.states (country_id, lower(name));

create trigger touch before insert or update on public.states for each row execute function private.touch();

alter table public.states enable row level security;
revoke all on public.states from anon, authenticated;
grant select, insert, update on public.states to authenticated;

create policy read on public.states for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.states for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.states for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.states (country_id, name, gst_code)
select c.id, s.name, s.gst from public.countries c, (values
  ('Andhra Pradesh','37'),('Arunachal Pradesh','12'),('Assam','18'),('Bihar','10'),('Chhattisgarh','22'),('Goa','30'),('Gujarat','24'),
  ('Haryana','06'),('Himachal Pradesh','02'),('Jharkhand','20'),('Karnataka','29'),('Kerala','32'),('Madhya Pradesh','23'),
  ('Maharashtra','27'),('Manipur','14'),('Meghalaya','17'),('Mizoram','15'),('Nagaland','13'),('Odisha','21'),('Punjab','03'),
  ('Rajasthan','08'),('Sikkim','11'),('Tamil Nadu','33'),('Telangana','36'),('Tripura','16'),('Uttar Pradesh','09'),
  ('Uttarakhand','05'),('West Bengal','19'),('Delhi','07')) as s (name, gst)
where c.name = 'India';

create trigger audit after insert or update or delete on public.states for each row execute function private.audit();

-- ===== 26_currencies.sql =====
-- Table: currencies (shared by all companies)

create table public.currencies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  symbol text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.currencies for each row execute function private.touch();

alter table public.currencies enable row level security;
revoke all on public.currencies from anon, authenticated;
grant select, insert, update on public.currencies to authenticated;

create policy read on public.currencies for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.currencies for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.currencies for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.currencies (code, name, symbol) values ('INR', 'Indian Rupee', '₹'), ('USD', 'US Dollar', '$'), ('EUR', 'Euro', '€'), ('AED', 'UAE Dirham', 'AED');

create trigger audit after insert or update or delete on public.currencies for each row execute function private.audit();

-- ===== 27_tax_codes.sql =====
-- Table: tax_codes (shared by all companies)

create table public.tax_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null check (btrim(name) <> ''),
  rate numeric(5, 2) not null default 0 check (rate between 0 and 100),
  effective_from date not null default current_date,
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.tax_codes (lower(code), effective_from);

create trigger touch before insert or update on public.tax_codes for each row execute function private.touch();

alter table public.tax_codes enable row level security;
revoke all on public.tax_codes from anon, authenticated;
grant select, insert, update on public.tax_codes to authenticated;

create policy read on public.tax_codes for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.tax_codes for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.tax_codes for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.tax_codes for each row execute function private.audit();

-- ===== 28_units.sql =====
-- Table: units (shared by all companies)

create table public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.units (lower(code));

create trigger touch before insert or update on public.units for each row execute function private.touch();

alter table public.units enable row level security;
revoke all on public.units from anon, authenticated;
grant select, insert, update on public.units to authenticated;

create policy read on public.units for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.units for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.units for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.units (code, name) values ('NOS', 'Numbers'), ('KG', 'Kilogram'), ('MT', 'Metric tonne'), ('MTR', 'Metre'), ('LTR', 'Litre'), ('SET', 'Set'), ('BOX', 'Box');

create trigger audit after insert or update or delete on public.units for each row execute function private.audit();

-- ===== 29_unit_conversions.sql =====
-- Table: unit_conversions (shared by all companies)

create table public.unit_conversions (
  id uuid primary key default gen_random_uuid(),
  from_unit_id uuid not null references public.units (id),
  to_unit_id uuid not null references public.units (id),
  factor numeric(18, 6) not null check (factor > 0),
  unique (from_unit_id, to_unit_id),
  check (from_unit_id <> to_unit_id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.unit_conversions for each row execute function private.touch();

alter table public.unit_conversions enable row level security;
revoke all on public.unit_conversions from anon, authenticated;
grant select, insert, update on public.unit_conversions to authenticated;

create policy read on public.unit_conversions for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.unit_conversions for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.unit_conversions for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.unit_conversions for each row execute function private.audit();

-- ===== 30_item_categories.sql =====
-- Table: item_categories (shared by all companies)

create table public.item_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  item_type text not null default 'product' check (item_type in ('product', 'raw_material', 'packing_material', 'consumable')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.item_categories (item_type, lower(name));

create trigger touch before insert or update on public.item_categories for each row execute function private.touch();

alter table public.item_categories enable row level security;
revoke all on public.item_categories from anon, authenticated;
grant select, insert, update on public.item_categories to authenticated;

create policy read on public.item_categories for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.item_categories for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.item_categories for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.item_categories for each row execute function private.audit();

-- ===== 31_items.sql =====
-- Table: items (shared by all companies)

create table public.items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  item_type text not null default 'product' check (item_type in ('product', 'raw_material', 'packing_material', 'consumable')),
  category_id uuid references public.item_categories (id),
  unit_id uuid references public.units (id),
  tax_code_id uuid references public.tax_codes (id),
  description text not null default '',
  tracking text not null default 'none' check (tracking in ('none', 'batch', 'serial')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.items (lower(name));

create trigger master_code before insert on public.items for each row execute function private.master_code('ITM');

create trigger touch before insert or update on public.items for each row execute function private.touch();

alter table public.items enable row level security;
revoke all on public.items from anon, authenticated;
grant select, insert, update on public.items to authenticated;

create policy read on public.items for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.items for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.items for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.items for each row execute function private.audit();

-- ===== 32_customers.sql =====
-- Table: customers (shared by all companies)

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  category text not null default '',
  gstin text not null default '',
  pan text not null default '',
  email text not null default '',
  phone text not null default '',
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  city text not null default '',
  address text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.customers (lower(name), lower(city));

create unique index on public.customers (upper(gstin)) where gstin <> '';

create trigger master_code before insert on public.customers for each row execute function private.master_code('CUS');

create trigger touch before insert or update on public.customers for each row execute function private.touch();

alter table public.customers enable row level security;
revoke all on public.customers from anon, authenticated;
grant select, insert, update on public.customers to authenticated;

create policy read on public.customers for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customers for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customers for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customers for each row execute function private.audit();

-- ===== 33_customer_contacts.sql =====
-- Table: customer_contacts

create table public.customer_contacts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  name text not null check (btrim(name) <> ''),
  designation text not null default '',
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.customer_contacts (customer_id);

create trigger touch before insert or update on public.customer_contacts for each row execute function private.touch();

alter table public.customer_contacts enable row level security;
revoke all on public.customer_contacts from anon, authenticated;
grant select, insert, update, delete on public.customer_contacts to authenticated;

create policy read on public.customer_contacts for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customer_contacts for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customer_contacts for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.customer_contacts for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customer_contacts for each row execute function private.audit();

-- ===== 34_customer_addresses.sql =====
-- Table: customer_addresses

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id),
  label text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default '',
  country text not null default '',
  pin text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.customer_addresses (customer_id);

create trigger touch before insert or update on public.customer_addresses for each row execute function private.touch();

alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from anon, authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;

create policy read on public.customer_addresses for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.customer_addresses for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.customer_addresses for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.customer_addresses for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.customer_addresses for each row execute function private.audit();

-- ===== 35_vendors.sql =====
-- Table: vendors (shared by all companies)

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  category text not null default '',
  gstin text not null default '',
  pan text not null default '',
  email text not null default '',
  phone text not null default '',
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  city text not null default '',
  address text not null default '',
  payment_terms text not null default '',
  qualification text not null default 'pending' check (qualification in ('pending', 'approved', 'rejected')),
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.vendors (lower(name), lower(city));

create unique index on public.vendors (upper(gstin)) where gstin <> '';

create trigger master_code before insert on public.vendors for each row execute function private.master_code('VEN');

create trigger touch before insert or update on public.vendors for each row execute function private.touch();

alter table public.vendors enable row level security;
revoke all on public.vendors from anon, authenticated;
grant select, insert, update on public.vendors to authenticated;

create policy read on public.vendors for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendors for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendors for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendors for each row execute function private.audit();

-- ===== 36_vendor_contacts.sql =====
-- Table: vendor_contacts

create table public.vendor_contacts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  name text not null check (btrim(name) <> ''),
  designation text not null default '',
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.vendor_contacts (vendor_id);

create trigger touch before insert or update on public.vendor_contacts for each row execute function private.touch();

alter table public.vendor_contacts enable row level security;
revoke all on public.vendor_contacts from anon, authenticated;
grant select, insert, update, delete on public.vendor_contacts to authenticated;

create policy read on public.vendor_contacts for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendor_contacts for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendor_contacts for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.vendor_contacts for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendor_contacts for each row execute function private.audit();

-- ===== 37_vendor_addresses.sql =====
-- Table: vendor_addresses

create table public.vendor_addresses (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  label text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default '',
  country text not null default '',
  pin text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create index on public.vendor_addresses (vendor_id);

create trigger touch before insert or update on public.vendor_addresses for each row execute function private.touch();

alter table public.vendor_addresses enable row level security;
revoke all on public.vendor_addresses from anon, authenticated;
grant select, insert, update, delete on public.vendor_addresses to authenticated;

create policy read on public.vendor_addresses for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.vendor_addresses for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.vendor_addresses for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));
create policy remove on public.vendor_addresses for delete to authenticated using (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.vendor_addresses for each row execute function private.audit();

-- ===== 38_transporters.sql =====
-- Table: transporters (shared by all companies)

create table public.transporters (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (btrim(name) <> ''),
  gstin text not null default '',
  contact_person text not null default '',
  phone text not null default '',
  email text not null default '',
  city text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.transporters (lower(name));

create trigger master_code before insert on public.transporters for each row execute function private.master_code('TRN');

create trigger touch before insert or update on public.transporters for each row execute function private.touch();

alter table public.transporters enable row level security;
revoke all on public.transporters from anon, authenticated;
grant select, insert, update on public.transporters to authenticated;

create policy read on public.transporters for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.transporters for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.transporters for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.transporters for each row execute function private.audit();

-- ===== 39_warehouses.sql =====
-- Table: warehouses (each belongs to a company)

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  branch_id uuid,
  code text not null,
  name text not null check (btrim(name) <> ''),
  address text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);

create unique index on public.warehouses (company_id, lower(code));

create trigger touch before insert or update on public.warehouses for each row execute function private.touch();

create trigger keep_fixed before update on public.warehouses for each row execute function private.keep_fixed('company_id');

alter table public.warehouses enable row level security;
revoke all on public.warehouses from anon, authenticated;
grant select, insert, update on public.warehouses to authenticated;

create policy read on public.warehouses for select to authenticated using (private.is_member(company_id));
create policy add on public.warehouses for insert to authenticated with check (private.authorize('master.manage', company_id));
create policy change on public.warehouses for update to authenticated using (private.authorize('master.manage', company_id)) with check (private.authorize('master.manage', company_id));

create trigger audit after insert or update or delete on public.warehouses for each row execute function private.audit();

-- ===== 40_storage_locations.sql =====
-- Table: storage_locations

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  warehouse_id uuid not null,
  code text not null,
  rack text not null default '',
  bin text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (warehouse_id, company_id) references public.warehouses (id, company_id)
);

create unique index on public.storage_locations (warehouse_id, lower(code));

create trigger touch before insert or update on public.storage_locations for each row execute function private.touch();

alter table public.storage_locations enable row level security;
revoke all on public.storage_locations from anon, authenticated;
grant select, insert, update on public.storage_locations to authenticated;

create policy read on public.storage_locations for select to authenticated using (private.is_member(company_id));
create policy add on public.storage_locations for insert to authenticated with check (private.authorize('master.manage', company_id));
create policy change on public.storage_locations for update to authenticated using (private.authorize('master.manage', company_id)) with check (private.authorize('master.manage', company_id));

create trigger audit after insert or update or delete on public.storage_locations for each row execute function private.audit();

-- ===== 41_documents.sql =====
-- Table: documents (the record; the files are in document_versions)
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  title text not null check (btrim(title) <> ''),
  category text not null default '',
  number text not null default '',
  department_id uuid,
  entity_type text not null default 'company' check (entity_type in ('company', 'branch', 'employee', 'customer', 'vendor')),
  entity_id uuid,
  confidentiality text not null default 'internal' check (confidentiality in ('internal', 'confidential')),
  expiry_date date,
  owner_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.documents (company_id);
create index on public.documents (entity_type, entity_id);

create function private.document_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('document:' || new.company_id, 'DOC-', 4);
  new.owner_id := auth.uid();
  return new;
end $$;
revoke execute on function private.document_code() from public;
create trigger document_code before insert on public.documents for each row execute function private.document_code();
create trigger touch before insert or update on public.documents for each row execute function private.touch();
create trigger keep_fixed before update on public.documents for each row execute function private.keep_fixed('company_id', 'code', 'owner_id', 'entity_type', 'entity_id');

-- Who may see a document: confidential ones need their own permission. People always see their own papers.
create function private.document_visible(p_company uuid, p_department uuid, p_confidentiality text, p_owner uuid, p_entity_type text, p_entity uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and (
    p_owner = auth.uid()
    or (p_entity_type = 'employee' and exists (select 1 from public.employees e where e.id = p_entity and e.user_id = auth.uid()))
    or (private.authorize('document.read', p_company, null, p_department)
        and (p_confidentiality = 'internal' or private.authorize('document.confidential', p_company)))
  )
$$;
create function private.document_writable(p_company uuid, p_department uuid, p_confidentiality text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.authorize('document.upload', p_company, null, p_department)
     and (p_confidentiality = 'internal' or private.authorize('document.confidential', p_company))
$$;
revoke execute on function private.document_visible(uuid, uuid, text, uuid, text, uuid), private.document_writable(uuid, uuid, text) from public;
grant execute on function private.document_visible(uuid, uuid, text, uuid, text, uuid), private.document_writable(uuid, uuid, text) to authenticated;

alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, insert, update on public.documents to authenticated;
create policy read on public.documents for select to authenticated
  using (private.document_visible(company_id, department_id, confidentiality, owner_id, entity_type, entity_id));
create policy add on public.documents for insert to authenticated
  with check (private.document_writable(company_id, department_id, confidentiality));
create policy change on public.documents for update to authenticated
  using (private.document_writable(company_id, department_id, confidentiality))
  with check (private.document_writable(company_id, department_id, confidentiality));

create trigger audit after insert or update or delete on public.documents for each row execute function private.audit();

-- ===== 42_document_versions.sql =====
-- Table: document_versions (never changed or removed), with the private file bucket
create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id),
  company_id uuid not null,
  version_no int not null,
  storage_path text not null unique,
  file_name text not null,
  mime text not null default '',
  size int not null default 0 check (size between 0 and 5242880),
  note text not null default '',
  uploaded_by uuid,
  uploaded_at timestamptz not null default now(),
  unique (document_id, version_no)
);

create function public.add_document_version(p_document uuid, p_path text, p_file_name text, p_mime text, p_size int, p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.documents; v_id uuid;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or not private.document_writable(d.company_id, d.department_id, d.confidentiality) then
    raise exception 'You are not allowed to add to this document.' using errcode = '42501';
  end if;
  if p_path not like d.company_id || '/' || d.id || '/%' then
    raise exception 'The file is not stored with this document.';
  end if;
  insert into public.document_versions (document_id, company_id, version_no, storage_path, file_name, mime, size, note, uploaded_by)
  values (d.id, d.company_id, coalesce((select max(version_no) from public.document_versions where document_id = d.id), 0) + 1,
          p_path, p_file_name, coalesce(p_mime, ''), p_size, coalesce(p_note, ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.add_document_version(uuid, text, text, text, int, text) from public, anon;
grant execute on function public.add_document_version(uuid, text, text, text, int, text) to authenticated;

alter table public.document_versions enable row level security;
revoke all on public.document_versions from anon, authenticated;
grant select on public.document_versions to authenticated;
-- Visible exactly when the document is.
create policy read on public.document_versions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array[
  'application/pdf', 'image/jpeg', 'image/png', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

-- Paths are company/document/file. No update or delete rules, so files are never overwritten.
create function private.can_store(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.documents d
    where d.id::text = split_part(p_path, '/', 2) and d.company_id::text = split_part(p_path, '/', 1)
      and private.document_writable(d.company_id, d.department_id, d.confidentiality))
$$;
revoke execute on function private.can_store(text) from public;
grant execute on function private.can_store(text) to authenticated;

create policy ganga_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and exists (select 1 from public.document_versions v where v.storage_path = objects.name));
create policy ganga_documents_add on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and private.can_store(objects.name));

create trigger audit after insert or update or delete on public.document_versions for each row execute function private.audit();

-- ===== 43_document_access_events.sql =====
-- Table: document_access_events (who opened what)
create table public.document_access_events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id),
  company_id uuid not null,
  user_id uuid not null,
  action text not null check (action in ('view', 'download')),
  at timestamptz not null default now()
);

create function public.log_document_access(p_document uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or not private.document_visible(d.company_id, d.department_id, d.confidentiality, d.owner_id, d.entity_type, d.entity_id) then
    raise exception 'You are not allowed to open this document.' using errcode = '42501';
  end if;
  insert into public.document_access_events (document_id, company_id, user_id, action) values (d.id, d.company_id, auth.uid(), p_action);
end $$;
revoke execute on function public.log_document_access(uuid, text) from public, anon;
grant execute on function public.log_document_access(uuid, text) to authenticated;

alter table public.document_access_events enable row level security;
revoke all on public.document_access_events from anon, authenticated;
grant select on public.document_access_events to authenticated;
create policy read on public.document_access_events for select to authenticated using (private.authorize('audit.read', company_id));

-- ===== 44_notifications.sql =====
-- Table: notifications (written by the database, read by their owner)
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  company_id uuid references public.companies (id),
  title text not null,
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, read_at);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy read on public.notifications for select to authenticated using (user_id = auth.uid() and private.is_active_user());
create policy change on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== 45_tasks.sql =====
-- Table: tasks
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  department_id uuid,
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'blocked', 'completed', 'cancelled')),
  due_date date,
  assigned_to uuid references public.user_profiles (id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.tasks (company_id, status);
create index on public.tasks (assigned_to);

create function private.on_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not private.user_in_company(new.assigned_to, new.company_id) then
    raise exception 'That person has no access to this company.';
  end if;
  new.completed_at := case when new.status = 'completed' then coalesce(new.completed_at, now()) end;
  if tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to then
    perform private.notify(new.assigned_to, new.company_id, 'Task assigned: ' || new.title, '/tasks?id=' || new.id);
  elsif new.status is distinct from old.status then
    perform private.notify(new.created_by, new.company_id, 'Task ' || replace(new.status, '_', ' ') || ': ' || new.title, '/tasks?id=' || new.id);
  end if;
  return new;
end $$;
revoke execute on function private.on_task() from public;
create trigger touch before insert or update on public.tasks for each row execute function private.touch();
create trigger keep_fixed before update on public.tasks for each row execute function private.keep_fixed('company_id');
create trigger zz_on_task before insert or update on public.tasks for each row execute function private.on_task();

alter table public.tasks enable row level security;
revoke all on public.tasks from anon, authenticated;
grant select, insert, update on public.tasks to authenticated;
create policy read on public.tasks for select to authenticated using (
  private.is_member(company_id) and (created_by = auth.uid() or assigned_to = auth.uid() or private.authorize('task.read', company_id, null, department_id)));
create policy add on public.tasks for insert to authenticated with check (private.authorize('task.create', company_id));
create policy change on public.tasks for update to authenticated
  using (private.is_member(company_id) and (created_by = auth.uid() or assigned_to = auth.uid() or private.is_system_admin()))
  with check (private.is_member(company_id));

create trigger audit after insert or update or delete on public.tasks for each row execute function private.audit();

-- ===== 46_task_comments.sql =====
-- Table: task_comments
create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  company_id uuid not null,
  body text not null check (btrim(body) <> ''),
  author_name text not null default '',
  created_by uuid,
  created_at timestamptz not null default now()
);
create index on public.task_comments (task_id);

create function private.on_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.company_id := (select company_id from public.tasks where id = new.task_id);
  new.author_name := coalesce((select display_name from public.user_profiles where id = auth.uid()), '');
  return new;
end $$;
revoke execute on function private.on_comment() from public;
create trigger on_comment before insert on public.task_comments for each row execute function private.on_comment();

alter table public.task_comments enable row level security;
revoke all on public.task_comments from anon, authenticated;
grant select, insert on public.task_comments to authenticated;
create policy read on public.task_comments for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy add on public.task_comments for insert to authenticated with check (exists (select 1 from public.tasks t where t.id = task_id));

-- ===== 47_workflows.sql =====
-- Table: workflows (an approval route)
create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id)
);
create unique index on public.workflows (company_id, lower(name));
create trigger touch before insert or update on public.workflows for each row execute function private.touch();
create trigger keep_fixed before update on public.workflows for each row execute function private.keep_fixed('company_id');
alter table public.workflows enable row level security;
revoke all on public.workflows from anon, authenticated;
grant select, insert, update on public.workflows to authenticated;
create policy read on public.workflows for select to authenticated using (private.is_member(company_id));
create policy add on public.workflows for insert to authenticated with check (private.authorize('workflow.manage', company_id));
create policy change on public.workflows for update to authenticated using (private.authorize('workflow.manage', company_id)) with check (private.authorize('workflow.manage', company_id));
create trigger audit after insert or update or delete on public.workflows for each row execute function private.audit();

-- ===== 48_workflow_steps.sql =====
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

-- ===== 49_workflow_instances.sql =====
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

-- ===== 50_workflow_instance_steps.sql =====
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

-- ===== 51_approval_actions.sql =====
-- Table: approval_actions (history, never edited), with the approval functions
create table public.approval_actions (
  id bigint generated always as identity primary key,
  instance_id uuid not null references public.workflow_instances (id),
  company_id uuid not null,
  step_no int not null,
  action text not null check (action in ('submitted', 'approved', 'rejected', 'returned', 'resubmitted', 'cancelled')),
  comment text not null default '',
  user_id uuid not null,
  user_name text not null default '',
  at timestamptz not null default now()
);
create index on public.approval_actions (instance_id);

-- Is this person an approver of this step? The requester never approves their own request.
create function private.approves(p_instance uuid, p_step int, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workflow_instances i
    join public.workflow_instance_steps s on s.instance_id = i.id and s.step_no = p_step
    where i.id = p_instance and i.requested_by <> p_user and private.user_in_company(p_user, i.company_id) and (
      (s.approver_type = 'user' and s.user_id = p_user)
      or (s.approver_type = 'role' and exists (
            select 1 from public.user_role_assignments u where u.user_id = p_user and u.role_id = s.role_id and u.company_id = i.company_id
              and u.revoked_at is null and u.valid_from <= current_date and (u.valid_to is null or u.valid_to >= current_date)))
      or (s.approver_type = 'manager' and exists (
            select 1 from public.employees me
            join public.employee_assignments a on a.employee_id = me.id and a.is_primary and a.effective_to is null
            join public.employees boss on boss.id = a.reporting_manager_id
            where me.user_id = i.requested_by and me.company_id = i.company_id and boss.user_id = p_user))
    ))
$$;

create function private.sees_approval(p_instance uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active_user() and exists (
    select 1 from public.workflow_instances i where i.id = p_instance and (
      i.requested_by = auth.uid()
      or private.authorize('workflow.manage', i.company_id)
      or exists (select 1 from public.workflow_instance_steps s where s.instance_id = i.id and private.approves(i.id, s.step_no, auth.uid()))))
$$;

create function private.tell_approvers(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; p record;
begin
  select * into i from public.workflow_instances where id = p_instance;
  for p in select id from public.user_profiles where private.approves(i.id, i.current_step, id) loop
    perform private.notify(p.id, i.company_id, 'Approval needed: ' || i.title, '/approvals?id=' || i.id);
  end loop;
end $$;

create function private.record_action(p_instance uuid, p_step int, p_action text, p_comment text) returns void
language sql security definer set search_path = '' as $$
  insert into public.approval_actions (instance_id, company_id, step_no, action, comment, user_id, user_name)
  select i.id, i.company_id, p_step, p_action, coalesce(p_comment, ''), auth.uid(),
         coalesce((select display_name from public.user_profiles where id = auth.uid()), '')
  from public.workflow_instances i where i.id = p_instance
$$;

-- Every step must have somebody able to act, otherwise the request would be stuck.
create function private.check_approvers(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  for s in select step_no, name from public.workflow_instance_steps where instance_id = p_instance order by step_no loop
    if not exists (select 1 from public.user_profiles u where private.approves(p_instance, s.step_no, u.id)) then
      raise exception 'Nobody can approve the step "%". Check the workflow, roles or reporting manager.', s.name;
    end if;
  end loop;
end $$;

create function public.submit_approval(p_workflow uuid, p_title text, p_details text default '', p_amount numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare w public.workflows; v_id uuid;
begin
  select * into w from public.workflows where id = p_workflow and active;
  if w.id is null or not private.is_member(w.company_id) then
    raise exception 'You cannot use this workflow.' using errcode = '42501';
  end if;
  insert into public.workflow_instances (company_id, workflow_id, workflow_name, title, details, amount, requested_by, requested_by_name)
  values (w.company_id, w.id, w.name, p_title, coalesce(p_details, ''), p_amount, auth.uid(),
          coalesce((select display_name from public.user_profiles where id = auth.uid()), ''))
  returning id into v_id;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id, user_id)
  select v_id, w.company_id, row_number() over (order by step_no), name, approver_type, role_id, user_id
  from public.workflow_steps where workflow_id = w.id and (min_amount is null or coalesce(p_amount, 0) >= min_amount);
  if not found then raise exception 'This workflow has no step that applies.'; end if;
  perform private.check_approvers(v_id);
  perform private.record_action(v_id, 1, 'submitted', '');
  perform private.tell_approvers(v_id);
  return v_id;
end $$;

-- p_step is the step the user was looking at, so a double click or a stale screen cannot act twice.
create function public.decide_approval(p_instance uuid, p_step int, p_action text, p_comment text default '')
returns text language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances; v_status text;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.status <> 'pending' or i.current_step <> p_step then
    raise exception 'This request has already moved on. Reload the page.';
  end if;
  if not private.approves(i.id, i.current_step, auth.uid()) then
    raise exception 'You are not an approver of this step.' using errcode = '42501';
  end if;
  if p_action not in ('approved', 'rejected', 'returned') then raise exception 'Unknown action.'; end if;
  if p_action <> 'approved' and btrim(coalesce(p_comment, '')) = '' then
    raise exception 'Give a reason when rejecting or returning.';
  end if;
  perform private.record_action(i.id, i.current_step, p_action, p_comment);
  if p_action = 'approved' and exists (select 1 from public.workflow_instance_steps where instance_id = i.id and step_no > i.current_step) then
    update public.workflow_instances set current_step = current_step + 1, updated_at = now() where id = i.id;
    perform private.tell_approvers(i.id);
    return 'pending';
  end if;
  v_status := p_action;
  update public.workflow_instances set status = v_status, updated_at = now() where id = i.id;
  perform private.notify(i.requested_by, i.company_id, 'Request ' || v_status || ': ' || i.title, '/approvals?id=' || i.id);
  return v_status;
end $$;

create function public.resubmit_approval(p_instance uuid, p_title text, p_details text, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.requested_by <> auth.uid() or i.status <> 'returned' or not private.is_member(i.company_id) then
    raise exception 'Only the requester can resubmit a returned request.' using errcode = '42501';
  end if;
  update public.workflow_instances
  set title = p_title, details = coalesce(p_details, ''), amount = p_amount, status = 'pending', current_step = 1, updated_at = now()
  where id = i.id;
  delete from public.workflow_instance_steps where instance_id = i.id;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id, user_id)
  select i.id, i.company_id, row_number() over (order by step_no), name, approver_type, role_id, user_id
  from public.workflow_steps where workflow_id = i.workflow_id and (min_amount is null or coalesce(p_amount, 0) >= min_amount);
  if not found then raise exception 'This workflow has no step that applies.'; end if;
  perform private.check_approvers(i.id);
  perform private.record_action(i.id, 1, 'resubmitted', '');
  perform private.tell_approvers(i.id);
end $$;

create function public.cancel_approval(p_instance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.workflow_instances;
begin
  select * into i from public.workflow_instances where id = p_instance for update;
  if i.id is null or i.requested_by <> auth.uid() or i.status not in ('pending', 'returned') then
    raise exception 'Only the requester can cancel an open request.' using errcode = '42501';
  end if;
  update public.workflow_instances set status = 'cancelled', updated_at = now() where id = i.id;
  perform private.record_action(i.id, i.current_step, 'cancelled', '');
end $$;

create function public.my_pending_approvals(p_company uuid) returns setof public.workflow_instances
language sql stable security definer set search_path = '' as $$
  select * from public.workflow_instances i
  where i.company_id = p_company and i.status = 'pending' and private.approves(i.id, i.current_step, auth.uid())
  order by i.created_at
$$;

revoke execute on function private.approves(uuid, int, uuid), private.sees_approval(uuid), private.tell_approvers(uuid),
  private.record_action(uuid, int, text, text), private.check_approvers(uuid) from public;
grant execute on function private.sees_approval(uuid) to authenticated;
revoke execute on function public.submit_approval(uuid, text, text, numeric), public.decide_approval(uuid, int, text, text),
  public.resubmit_approval(uuid, text, text, numeric), public.cancel_approval(uuid), public.my_pending_approvals(uuid) from public, anon;
grant execute on function public.submit_approval(uuid, text, text, numeric), public.decide_approval(uuid, int, text, text),
  public.resubmit_approval(uuid, text, text, numeric), public.cancel_approval(uuid), public.my_pending_approvals(uuid) to authenticated;

-- Requests and their history are changed only by the functions above.
alter table public.workflow_instances enable row level security;
revoke all on public.workflow_instances from anon, authenticated;
grant select on public.workflow_instances to authenticated;
create policy read on public.workflow_instances for select to authenticated using (private.sees_approval(id));
alter table public.workflow_instance_steps enable row level security;
revoke all on public.workflow_instance_steps from anon, authenticated;
grant select on public.workflow_instance_steps to authenticated;
create policy read on public.workflow_instance_steps for select to authenticated using (private.sees_approval(instance_id));
alter table public.approval_actions enable row level security;
revoke all on public.approval_actions from anon, authenticated;
grant select on public.approval_actions to authenticated;
create policy read on public.approval_actions for select to authenticated using (private.sees_approval(instance_id));

create trigger audit after insert or update or delete on public.workflow_instances for each row execute function private.audit();

-- ===== 52_search_and_lists.sql =====
-- Functions: names of people in a company, and search across what the caller may already see.
create function public.company_users(p_company uuid) returns table (user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.display_name, ''), p.email) from public.user_profiles p
  where private.is_member(p_company) and private.user_in_company(p.id, p_company)
  order by 2
$$;
revoke execute on function public.company_users(uuid) from public, anon;
grant execute on function public.company_users(uuid) to authenticated;

-- Runs with the caller's own rights, so Row Level Security filters every part.
create function public.search_all(p_company uuid, p_term text) returns table (kind text, id uuid, title text, detail text)
language sql stable security invoker set search_path = '' as $$
  with q as (select '%' || replace(replace(replace(btrim(p_term), '\', '\\'), '%', '\%'), '_', '\_') || '%' as t where length(btrim(p_term)) >= 2)
  (select 'employee', e.id, btrim(e.first_name || ' ' || e.last_name), e.code from public.employees e, q
     where e.company_id = p_company and (e.first_name || ' ' || e.last_name || ' ' || e.code) ilike q.t limit 8)
  union all (select 'customer', c.id, c.name, c.code from public.customers c, q where (c.name || ' ' || c.code || ' ' || c.gstin) ilike q.t limit 8)
  union all (select 'vendor', v.id, v.name, v.code from public.vendors v, q where (v.name || ' ' || v.code || ' ' || v.gstin) ilike q.t limit 8)
  union all (select 'item', i.id, i.name, i.code from public.items i, q where (i.name || ' ' || i.code) ilike q.t limit 8)
  union all (select 'document', d.id, d.title, d.code from public.documents d, q
     where d.company_id = p_company and d.archived_at is null and (d.title || ' ' || d.code || ' ' || d.number) ilike q.t limit 8)
  union all (select 'task', t.id, t.title, t.status from public.tasks t, q where t.company_id = p_company and t.title ilike q.t limit 8)
$$;
revoke execute on function public.search_all(uuid, text) from public, anon;
grant execute on function public.search_all(uuid, text) to authenticated;

commit;
