-- Demo data, module 1: company profile, branches, people, master data (vendors, transporters, warehouses, taxes), tasks, announcements.
-- Everything is tagged "[Demo]" (clear with demo/01_clear.sql). Safe to run once; it stops if the demo is already there.
do $d$
declare
  c uuid := (select id from public.companies order by created_at limit 1);
  u uuid[] := array(select distinct a.user_id from public.user_role_assignments a join public.user_profiles p on p.id = a.user_id where a.company_id = (select id from public.companies order by created_at limit 1) and a.revoked_at is null and p.status = 'active' limit 3);
  dep uuid[]; br uuid[] := '{}'; des uuid[] := '{}'; emp uuid[] := '{}'; wh uuid[] := '{}'; x uuid; i int; names text[]; first_names text[]; last_names text[];
  dept_codes text[] := array['A', 'B', 'C', 'D', 'E', 'F'];
begin
  if c is null or cardinality(u) = 0 then raise exception 'There is no company yet.'; end if;
  if exists (select 1 from public.branches where name like '%[Demo]') then raise exception 'Demo data is already there. Run demo/01_clear.sql first.'; end if;
  dep := array(select id from public.departments where company_id = c and parent_id is null order by code limit 6);

  -- company profile
  insert into public.company_owners (company_id, salutation, name, designation, mobile, email, share_pct, profit_pct, loss_pct) values
    (c, 'Mr.', 'Rajesh Patel [Demo]', 'Managing Director', '9820000001', 'rajesh@demo.example', 60, 60, 60),
    (c, 'Mrs.', 'Meena Patel [Demo]', 'Director', '9820000002', 'meena@demo.example', 40, 40, 40);
  insert into public.company_contacts (company_id, department, label, email, mobile, whatsapp, sort_order) values
    (c, 'Sales', 'Sales desk [Demo]', 'sales@demo.example', '9820000010', '9820000010', 1), (c, 'Service', 'Service desk [Demo]', 'service@demo.example', '9820000011', '9820000011', 2);
  insert into public.company_social_links (company_id, platform, url) values (c, 'LinkedIn [Demo]', 'https://example.com/demo-linkedin'), (c, 'Facebook [Demo]', 'https://example.com/demo-facebook');

  -- branches
  names := array['Rajkot Head Office', 'Ahmedabad Sales Office', 'Pune Service Centre'];
  for i in 1..3 loop
    insert into public.branches (company_id, code, name, description, status, telephone, address1, city, district, state, pin)
    values (c, 'DEMO-BR' || i, names[i] || ' [Demo]', 'Demo branch', 'open', '0281-200000' || i, 'Plot ' || (10 * i) || ', Industrial Area', (array['Rajkot', 'Ahmedabad', 'Pune'])[i], (array['Rajkot', 'Ahmedabad', 'Pune'])[i], (array['Gujarat', 'Gujarat', 'Maharashtra'])[i], (array['360003', '380001', '411001'])[i]) returning id into x;
    br := br || x;
    insert into public.branch_contacts (company_id, branch_id, name, mobile, email) values (c, x, 'Branch contact ' || i, '98200001' || i || '0', 'branch' || i || '@demo.example');
    insert into public.branch_departments (company_id, branch_id, department_id) select c, x, d from unnest(dep[1:4]) d;
  end loop;

  -- designations and employees
  names := array['General Manager', 'Sales Manager', 'Accounts Officer', 'Store Keeper', 'Service Engineer'];
  for i in 1..5 loop
    insert into public.designations (company_id, name, level) values (c, names[i] || ' [Demo]', 6 - i) returning id into x; des := des || x;
  end loop;
  first_names := array['Amit', 'Neha', 'Vikram', 'Pooja', 'Sandeep', 'Kavita', 'Rohan', 'Divya'];
  last_names := array['Shah', 'Mehta', 'Desai', 'Joshi', 'Patil', 'Trivedi', 'Kulkarni', 'Bhatt'];
  for i in 1..8 loop
    insert into public.employees (company_id, code, first_name, last_name, work_email, work_phone, joining_date, status)
    values (c, 'DEMO-E' || i, first_names[i], last_names[i] || ' [Demo]', lower(first_names[i]) || '@demo.example', '98200002' || lpad(i::text, 2, '0'), current_date - (i * 150), case when i = 8 then 'on_leave' else 'active' end) returning id into x;
    emp := emp || x;
    insert into public.employee_private (employee_id, company_id, personal_email, personal_phone, home_address) values (x, c, lower(first_names[i]) || '@personal.example', '97200003' || lpad(i::text, 2, '0'), 'Demo address ' || i);
    insert into public.employee_assignments (company_id, employee_id, branch_id, department_id, designation_id, reporting_manager_id, is_primary, effective_from, reason)
    values (c, x, br[1 + i % 3], dep[1 + i % least(cardinality(dep), 4)], des[1 + i % 5], case when i > 1 then emp[1] else null end, true, current_date - (i * 150), 'Joined');
  end loop;

  -- master data
  insert into public.tax_codes (code, name, rate, effective_from) values ('GST5-DEMO', 'GST 5% [Demo]', 5, current_date - 365), ('GST12-DEMO', 'GST 12% [Demo]', 12, current_date - 365), ('GST18-DEMO', 'GST 18% [Demo]', 18, current_date - 365);
  insert into public.vendors (name, category, gstin, pan, email, phone, city, address, payment_terms, qualification) values
    ('Shakti Steel Works [Demo]', 'Raw material', '24AAAAA0001A1Z5', 'AAAAA0001A', 'steel@demo.example', '9830000001', 'Rajkot', 'GIDC Phase 2', '30 days', 'approved'),
    ('Bharat Bearings [Demo]', 'Components', '27AAAAA0002A1Z5', 'AAAAA0002A', 'bearings@demo.example', '9830000002', 'Pune', 'Chakan MIDC', '45 days', 'approved'),
    ('Om Packaging [Demo]', 'Packing material', '24AAAAA0003A1Z5', 'AAAAA0003A', 'pack@demo.example', '9830000003', 'Ahmedabad', 'Naroda', '15 days', 'pending'),
    ('Quick Paints [Demo]', 'Consumables', '24AAAAA0004A1Z5', 'AAAAA0004A', 'paint@demo.example', '9830000004', 'Surat', 'Sachin', '30 days', 'rejected');
  insert into public.vendor_contacts (vendor_id, name, designation, email, phone) select id, 'Contact of ' || name, 'Sales', email, phone from public.vendors where name like '%[Demo]';
  insert into public.vendor_addresses (vendor_id, label, address, city, state, country, pin) select id, 'Works', address, city, 'India', 'India', '360001' from public.vendors where name like '%[Demo]';
  insert into public.transporters (name, gstin, contact_person, phone, city) values ('Gati Roadways [Demo]', '24BBBBB0001B1Z5', 'Dispatch desk', '9840000001', 'Rajkot'), ('Safe Express [Demo]', '24BBBBB0002B1Z5', 'Booking desk', '9840000002', 'Ahmedabad');
  insert into public.customer_addresses (customer_id, label, address, city, state, country, pin)
  select id, 'Delivery', address || 'Main road', city, 'Gujarat', 'India', '360001' from public.customers where name like '%[Demo]';
  for i in 1..2 loop
    insert into public.warehouses (company_id, code, name, address) values (c, 'DEMO-WH' || i, (array['Finished goods store', 'Raw material store'])[i] || ' [Demo]', 'Rajkot works') returning id into x; wh := wh || x;
    insert into public.storage_locations (company_id, warehouse_id, code, rack, bin) values (c, x, 'DEMO-L' || i || 'A', 'R1', 'B1'), (c, x, 'DEMO-L' || i || 'B', 'R2', 'B3');
  end loop;

  -- tasks and notices
  insert into public.tasks (company_id, department_id, title, description, priority, status, due_date, assigned_to, completed_at) values
    (c, dep[2], 'Send revised price list to dealers [Demo]', 'Use the new discount slabs', 'high', 'in_progress', current_date + 2, u[1], null),
    (c, dep[2], 'Follow up on pending tender documents [Demo]', '', 'urgent', 'open', current_date + 1, u[1], null),
    (c, dep[1], 'Prepare monthly review pack [Demo]', 'Sales, production and finance figures', 'normal', 'open', current_date + 7, coalesce(u[2], u[1]), null),
    (c, dep[3], 'Renew trade licence [Demo]', '', 'normal', 'blocked', current_date - 3, coalesce(u[2], u[1]), null),
    (c, dep[1], 'Update vendor qualification list [Demo]', '', 'low', 'completed', current_date - 10, u[1], now() - interval '8 days');
  insert into public.task_comments (task_id, company_id, body, author_name) select id, c, 'Started working on this.', 'Demo user' from public.tasks where title like '%[Demo]' and status = 'in_progress';
  insert into public.mgmt_announcements (company_id, code, kind, title, body, status, published_at, expires_on) values
    (c, 'DEMO-AN1', 'announcement', 'Annual sales meet on the first Saturday [Demo]', 'All sales staff to attend at the Rajkot head office.', 'published', now() - interval '2 days', current_date + 20),
    (c, 'DEMO-AN2', 'circular', 'New expense claim format [Demo]', 'Use the new format from next month.', 'published', now() - interval '6 days', null),
    (c, 'DEMO-AN3', 'announcement', 'Diwali holiday schedule [Demo]', 'Draft for approval.', 'draft', null, null);
  insert into public.notifications (user_id, company_id, title, link) select u[1], c, 'Demo: a task is due tomorrow', '/tasks';
end
$d$;
