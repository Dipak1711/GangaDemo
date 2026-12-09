-- Demo data for Department B (Sales and Marketing), for the first company. Every record is tagged "[Demo]" so
-- supabase/clear_sales_demo.sql can remove it again. Run once; it stops if demo data is already there.
do $seed$
declare
  c uuid := (select id from public.companies order by created_at limit 1);
  u uuid[] := array(select id from public.user_profiles where status = 'active' order by created_at limit 3);
  v1 uuid; v2 uuid; v3 uuid; v4 uuid; v5 uuid; vb uuid;
  inr uuid := (select id from public.currencies where code = 'INR' limit 1);
  usd uuid := coalesce((select id from public.currencies where code = 'USD' limit 1), (select id from public.currencies limit 1));
  unit uuid; tax uuid;
  it uuid[] := '{}'; cu uuid[] := '{}'; ld uuid[] := '{}'; en uuid[] := '{}'; q uuid[] := '{}'; o uuid[] := '{}'; tr uuid[] := '{}'; mk uuid[] := '{}'; cs uuid[] := '{}';
  x uuid; g uuid; i int; names text[]; cities text[]; fy int := case when extract(month from current_date) >= 4 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end;
  own uuid;
begin
  if c is null or cardinality(u) = 0 then raise exception 'There is no company or user yet.'; end if;
  if exists (select 1 from public.customers where name like '%[Demo]') then raise exception 'Demo data is already there. Run clear_sales_demo.sql first.'; end if;
  select id into v1 from public.departments where company_id = c and code = 'B1';
  select id into v2 from public.departments where company_id = c and code = 'B2';
  select id into v3 from public.departments where company_id = c and code = 'B3';
  select id into v4 from public.departments where company_id = c and code = 'B4';
  select id into v5 from public.departments where company_id = c and code = 'B5';
  select id into vb from public.departments where company_id = c and code = 'B';
  if v1 is null then raise exception 'The sales verticals are missing.'; end if;
  inr := coalesce(inr, usd);
  select id into unit from public.units order by code limit 1;
  if unit is null then insert into public.units (code, name) values ('NOS', 'Numbers [Demo]') returning id into unit; end if;
  select id into tax from public.tax_codes order by created_at limit 1;

  -- products
  names := array['Rotavator', 'Cultivator', 'Seed drill', 'Power sprayer', 'Thresher'];
  for i in 1..5 loop
    insert into public.items (name, unit_id, tax_code_id, item_type) values (names[i] || ' [Demo]', unit, tax, 'product') returning id into x; it := it || x;
  end loop;

  -- customers, contacts, sales assignments (vertical by position)
  names := array['Shree Krishna Agro', 'Patel Farm Equipment', 'Nile Agro Imports', 'Gulf Harvest Trading', 'Sahyadri Distributors', 'Kisan Seva Dealers', 'State Agriculture Dept', 'Krishi Vigyan Kendra'];
  cities := array['Rajkot', 'Anand', 'Cairo', 'Dubai', 'Pune', 'Nashik', 'Gandhinagar', 'Junagadh'];
  for i in 1..8 loop
    insert into public.customers (name, city, email, phone, category) values (names[i] || ' [Demo]', cities[i], 'contact' || i || '@demo.example', '98' || lpad((10000000 + i * 111111)::text, 8, '0'),
      case when i in (3, 4) then 'Exporter or importer' when i in (5, 6) then 'Distributor' when i in (7, 8) then 'Government body' else 'Corporate' end) returning id into x;
    cu := cu || x;
    insert into public.customer_contacts (customer_id, name, phone, is_primary) values (x, 'Contact ' || i, '97' || lpad((20000000 + i * 99999)::text, 8, '0'), true);
    insert into public.customer_accounts (company_id, customer_id, vertical_id, owner_user_id, status, is_primary, started_on)
    values (c, x, case i when 1 then v2 when 2 then v2 when 3 then v1 when 4 then v1 when 5 then v3 when 6 then v3 when 7 then v4 else v4 end, u[1 + i % cardinality(u)], 'active', true, current_date - (i * 20));
  end loop;

  -- campaigns and exhibitions
  insert into public.marketing_campaigns (company_id, name, kind, vertical_id, owner_user_id, venue, start_date, end_date, budget, actual_spend, objective, status)
  values (c, 'Krishi Mahotsav [Demo]', 'exhibition', v2, u[1], 'Rajkot', current_date - 60, current_date - 57, 150000, 132000, 'Meet farmers and dealers', 'completed') returning id into x; mk := mk || x;
  insert into public.marketing_campaigns (company_id, name, kind, vertical_id, owner_user_id, venue, start_date, end_date, budget, actual_spend, objective, status)
  values (c, 'Monsoon Offer Campaign [Demo]', 'campaign', v2, u[1], 'WhatsApp and radio', current_date - 20, current_date + 10, 60000, 24000, 'Generate dealer enquiries', 'active') returning id into x; mk := mk || x;
  insert into public.marketing_campaigns (company_id, name, kind, vertical_id, owner_user_id, venue, start_date, end_date, budget, objective, status)
  values (c, 'Gulfood Agri Show [Demo]', 'exhibition', v1, u[1], 'Dubai', current_date + 45, current_date + 48, 400000, 'Find importers', 'planned') returning id into x; mk := mk || x;

  -- leads
  insert into public.leads (company_id, name, contact_name, phone, city, source, vertical_id, owner_user_id, est_value, currency_id, status, campaign_id, notes) values
    (c, 'Bhavani Farms [Demo]', 'R. Bhavani', '9810000001', 'Surat', 'Exhibition', v2, u[1], 450000, inr, 'new', mk[1], 'Met at the expo'),
    (c, 'Sunrise Agro [Demo]', 'M. Shah', '9810000002', 'Vadodara', 'Exhibition', v2, u[1], 780000, inr, 'contacted', mk[1], ''),
    (c, 'Delta Farm Supplies [Demo]', 'A. Hassan', '+20100000003', 'Alexandria', 'Website', v1, u[1], 15000, usd, 'qualified', null, 'Wants cultivators'),
    (c, 'Green Valley Co-op [Demo]', 'S. Joshi', '9810000004', 'Nashik', 'Referral', v3, u[1], 1200000, inr, 'new', mk[2], ''),
    (c, 'District Collector Office [Demo]', 'Office', '9810000005', 'Amreli', 'Phone', v4, u[1], 2500000, inr, 'qualified', null, 'Subsidy scheme purchase'),
    (c, 'Raj Traders [Demo]', 'P. Raj', '9810000006', 'Bhuj', 'IndiaMART', v2, u[1], 90000, inr, 'new', mk[2], '');
  insert into public.leads (company_id, name, source, vertical_id, owner_user_id, status, lost_reason) values (c, 'Om Agro [Demo]', 'Social media', v2, u[1], 'lost', 'Price');
  insert into public.leads (company_id, name, source, vertical_id, owner_user_id, status, customer_id, campaign_id) values (c, 'Shree Krishna Agro [Demo] lead', 'Exhibition', v2, u[1], 'converted', cu[1], mk[1]);
  select array_agg(id order by created_at) into ld from public.leads where company_id = c and name like '%[Demo]%';
  insert into public.crm_item_lines (company_id, lead_id, item_id, quantity, unit_id) select c, l, it[1 + (row_number() over ())::int % 5], 2, unit from unnest(ld[1:6]) l;

  -- enquiries
  insert into public.enquiries (company_id, customer_id, vertical_id, owner_user_id, source, received_on, respond_by, requirements, status, lost_reason) values
    (c, cu[1], v2, u[1], 'Exhibition', current_date - 40, current_date - 35, '3 rotavators for the season', 'won', ''),
    (c, cu[2], v2, u[1], 'Phone', current_date - 25, current_date - 20, 'Price list for seed drills', 'quoted', ''),
    (c, cu[3], v1, u[1], 'Website', current_date - 15, current_date - 10, '20 cultivators, CIF Alexandria', 'quoted', ''),
    (c, cu[5], v3, u[1], 'Referral', current_date - 8, current_date - 3, 'Distributor terms for sprayers', 'in_review', ''),
    (c, cu[7], v4, u[1], 'Phone', current_date - 3, current_date + 4, 'Subsidised thresher supply, 10 units', 'new', ''),
    (c, cu[4], v1, u[1], 'Website', current_date - 30, null, 'Small trial order', 'lost', 'Competitor');
  select array_agg(id order by received_on) into en from public.enquiries where company_id = c and customer_id = any (cu);
  insert into public.crm_item_lines (company_id, enquiry_id, item_id, quantity, unit_id) select c, e, it[1 + (row_number() over ())::int % 5], 3, unit from unnest(en) e;

  -- quotations: approved, sent, accepted, pending approval, draft (lines first, then status)
  for i in 1..5 loop
    insert into public.sales_quotations (company_id, customer_id, enquiry_id, vertical_id, owner_user_id, currency_id, quote_date, valid_until, delivery_terms, payment_terms, terms)
    values (c, case i when 1 then cu[1] when 2 then cu[2] when 3 then cu[3] when 4 then cu[5] else cu[7] end,
      case i when 1 then en[2] when 2 then en[3] when 3 then en[4] when 4 then en[5] when 5 then en[6] end,
      case i when 3 then v1 when 4 then v3 when 5 then v4 else v2 end, u[1], case when i = 3 then usd else inr end,
      current_date - (50 - i * 8), current_date + 30, '4 weeks from order', '50% advance, balance on delivery', 'Prices exclude freight.') returning id into x;
    q := q || x;
    insert into public.sales_quotation_lines (company_id, quotation_id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent)
    values (c, x, 1, it[i], '', 2 + i, unit, 42000 + i * 3500, case i when 4 then 15 else 5 end, 18), (c, x, 2, it[1 + i % 5], '', 1, unit, 18000, 0, 18);
    insert into public.sales_quotation_line_costs (line_id, company_id, unit_cost)
    select l.id, c, round(l.unit_price * 0.72, 2) from public.sales_quotation_lines l where l.quotation_id = x;
  end loop;
  update public.sales_quotations set status = 'accepted', submitted_at = now() - interval '40 days', decided_at = now() - interval '39 days', sent_at = now() - interval '38 days', decision_comment = 'Within the discount limit' where id = q[1];
  update public.sales_quotations set status = 'sent', submitted_at = now() - interval '14 days', decided_at = now() - interval '14 days', sent_at = now() - interval '13 days', decision_comment = 'Within the discount limit' where id = q[2];
  update public.sales_quotations set status = 'approved', submitted_at = now() - interval '5 days', decided_at = now() - interval '5 days', decision_comment = 'Within the discount limit' where id = q[3];
  update public.sales_quotations set status = 'pending_approval', submitted_at = now() - interval '1 day', submitted_by = u[1] where id = q[4];

  -- orders: one from the accepted quotation, two direct
  insert into public.sales_orders (company_id, customer_id, quotation_id, enquiry_id, vertical_id, owner_user_id, currency_id, order_date, customer_po_no, delivery_date, status, confirmed_at)
  select c, customer_id, id, enquiry_id, vertical_id, owner_user_id, currency_id, current_date - 35, 'PO/2026/114', current_date + 10, 'in_progress', now() - interval '35 days' from public.sales_quotations where id = q[1] returning id into x;
  o := o || x;
  insert into public.sales_order_lines (company_id, order_id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent, delivery_date)
  select c, x, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent, current_date + 10 from public.sales_quotation_lines where quotation_id = q[1];
  insert into public.sales_orders (company_id, customer_id, vertical_id, owner_user_id, currency_id, order_date, customer_po_no, delivery_date, status, confirmed_at)
  values (c, cu[6], v3, u[1], inr, current_date - 70, 'DL-2201', current_date - 55, 'delivered', now() - interval '70 days') returning id into x; o := o || x;
  insert into public.sales_order_lines (company_id, order_id, item_id, quantity, unit_id, unit_price, tax_percent) values (c, x, it[4], 12, unit, 9500, 18), (c, x, it[2], 4, unit, 51000, 18);
  insert into public.sales_orders (company_id, customer_id, vertical_id, owner_user_id, currency_id, order_date, delivery_date, status)
  values (c, cu[8], v4, u[1], inr, current_date - 2, current_date + 30, 'pending_approval') returning id into x; o := o || x;
  insert into public.sales_order_lines (company_id, order_id, item_id, quantity, unit_id, unit_price, tax_percent) values (c, x, it[5], 6, unit, 87000, 18);
  update public.sales_orders set submitted_at = now() - interval '2 days', submitted_by = u[1] where id = x;

  -- territories, dealers
  insert into public.sales_territories (company_id, name, notes) values (c, 'Saurashtra [Demo]', 'Rajkot, Jamnagar, Junagadh'), (c, 'Central Gujarat [Demo]', 'Anand, Vadodara'), (c, 'Western Maharashtra [Demo]', 'Pune, Nashik');
  insert into public.dealer_profiles (company_id, customer_id, vertical_id, owner_user_id, category, territory_id, discount_percent, credit_limit, agreement_start, agreement_end, status)
  select c, cu[5], v3, u[1], 'Distributor', id, 12, 1500000, current_date - 200, current_date + 165, 'active' from public.sales_territories where company_id = c and name = 'Western Maharashtra [Demo]';
  insert into public.dealer_profiles (company_id, customer_id, vertical_id, owner_user_id, category, territory_id, discount_percent, credit_limit, status)
  select c, cu[6], v3, u[1], 'Authorised dealer', id, 8, 500000, 'under_review' from public.sales_territories where company_id = c and name = 'Western Maharashtra [Demo]';

  -- tenders with requirements
  insert into public.tenders (company_id, title, customer_id, authority, reference_no, tender_type, vertical_id, owner_user_id, published_on, submission_deadline, opening_date, currency_id, estimated_value, emd_amount, bid_value, eligibility, technical_requirements, status)
  values (c, 'Supply of 40 power tillers [Demo]', cu[7], 'Agriculture Department', 'AGRI/2026/TL/17', 'Open tender', v5, u[1], current_date - 12, current_date + 6, current_date + 8, inr, 6200000, 124000, null, 'Three years of supply experience', 'ISI-marked machines, one year warranty', 'preparing') returning id into x; tr := tr || x;
  insert into public.tender_requirements (company_id, tender_id, kind, description, responsible_user_id, due_date, status) values
    (c, x, 'eligibility', 'Turnover certificate of the last three years', u[1], current_date + 2, 'met'), (c, x, 'document', 'Earnest money deposit receipt', u[1], current_date + 4, 'pending'),
    (c, x, 'technical', 'Product test report', u[1], current_date + 3, 'pending');
  insert into public.tenders (company_id, title, customer_id, authority, reference_no, tender_type, vertical_id, owner_user_id, published_on, submission_deadline, currency_id, estimated_value, bid_value, status, submitted_on)
  values (c, 'Rate contract for sprayers [Demo]', cu[8], 'Krishi Vigyan Kendra', 'KVK/RC/09', 'Rate contract', v5, u[1], current_date - 40, current_date - 20, inr, 900000, 860000, 'submitted', current_date - 21) returning id into x; tr := tr || x;
  insert into public.tenders (company_id, title, authority, tender_type, vertical_id, owner_user_id, published_on, submission_deadline, currency_id, estimated_value, bid_value, status, submitted_on, result_notes)
  values (c, 'Seed drill empanelment [Demo]', 'State Seeds Corporation', 'Empanelment', v5, u[1], current_date - 90, current_date - 70, inr, 1500000, 1420000, 'won', current_date - 72, 'Awarded, L1') returning id into x; tr := tr || x;

  -- customer service cases
  insert into public.service_cases (company_id, kind, customer_id, order_id, vertical_id, owner_user_id, subject, description, priority, item_id, quantity, under_warranty, due_on, status)
  values (c, 'complaint', cu[1], o[1], v2, u[1], 'Gearbox noise on delivered rotavator [Demo]', 'Noise after two days of use', 'high', it[1], 1, true, current_date + 2, 'in_progress') returning id into x; cs := cs || x;
  insert into public.service_cases (company_id, kind, customer_id, order_id, vertical_id, owner_user_id, subject, priority, item_id, quantity, opened_on, due_on, status)
  values (c, 'return', cu[6], o[2], v3, u[1], 'Return of 2 sprayers, wrong model [Demo]', 'normal', it[4], 2, current_date - 12, current_date - 5, 'open') returning id into x; cs := cs || x;
  insert into public.service_cases (company_id, kind, customer_id, order_id, vertical_id, owner_user_id, subject, priority, item_id, quantity, under_warranty, status, resolution_type, resolution, resolved_at, satisfaction_rating, satisfaction_comment)
  values (c, 'replacement', cu[6], o[2], v3, u[1], 'Cultivator tine broken [Demo]', 'normal', it[2], 1, true, 'resolved', 'replace', 'Tine replaced free of charge', now() - interval '20 days', 4, 'Quick response') returning id into x; cs := cs || x;
  insert into public.service_cases (company_id, kind, customer_id, vertical_id, owner_user_id, subject, description, status, satisfaction_rating)
  values (c, 'feedback', cu[2], v2, u[1], 'Praise for the demo at the expo [Demo]', 'Customer liked the field demonstration', 'closed', 5);

  -- follow-ups and history
  insert into public.crm_activities (company_id, customer_id, lead_id, kind, subject, notes, due_at, status, assigned_user_id) values
    (c, null, ld[2], 'call', 'Call about rotavator price [Demo]', '', now() - interval '2 days', 'planned', u[1]),
    (c, null, ld[3], 'email', 'Send cultivator catalogue [Demo]', '', now() + interval '3 hours', 'planned', u[1]),
    (c, cu[5], null, 'meeting', 'Distributor review meeting [Demo]', 'At their Pune office', now() + interval '4 days', 'planned', u[1]);
  insert into public.crm_activities (company_id, customer_id, enquiry_id, kind, subject, notes, outcome, due_at, done_at, status, assigned_user_id)
  values (c, cu[2], en[3], 'call', 'Discussed seed drill specifications [Demo]', 'Needs 9 tines', 'Quotation to follow', now() - interval '24 days', now() - interval '24 days', 'done', u[1]);
  insert into public.crm_activities (company_id, customer_id, kind, subject, notes, outcome, due_at, done_at, status, assigned_user_id)
  values (c, cu[1], 'visit', 'Visited the farm and agreed the order [Demo]', '', 'Order confirmed', now() - interval '37 days', now() - interval '37 days', 'done', u[1]);

  -- one approved sales goal with targets, and the actuals calculated from the demo records (as the feeding function would)
  insert into public.mgmt_goals (company_id, plan_group_id, code, title, level, department_id, financial_year, status, decided_at, decision_comment)
  values (c, gen_random_uuid(), 'G-DEMO-S1', 'Grow domestic sales [Demo]', 'department', v2, fy, 'approved', now(), 'Demo') returning id into g;
  insert into public.mgmt_targets (company_id, goal_id, metric, unit, target_value, period_type, period_start, period_end, source_key)
  values (c, g, 'Order value', 'INR', 2500000, 'annual', make_date(fy, 4, 1), make_date(fy + 1, 3, 31), 'sales.order_value'),
         (c, g, 'Enquiries received', 'count', 40, 'annual', make_date(fy, 4, 1), make_date(fy + 1, 3, 31), 'sales.enquiry_count');
  insert into public.mgmt_target_updates (company_id, target_id, as_of, actual, origin, note)
  select c, t.id, current_date,
    case t.source_key when 'sales.order_value' then coalesce((select round(sum(l.quantity * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)), 2) from public.sales_order_lines l join public.sales_orders so on so.id = l.order_id
        where so.company_id = c and so.vertical_id = v2 and so.status in ('confirmed', 'amending', 'in_progress', 'delivered', 'closed') and so.order_date between t.period_start and current_date), 0)
      else (select count(*) from public.enquiries e where e.company_id = c and e.vertical_id = v2 and e.received_on between t.period_start and current_date) end, 'connected', 'Calculated from sales records'
  from public.mgmt_targets t where t.goal_id = g;
end
$seed$;
