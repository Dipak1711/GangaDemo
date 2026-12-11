-- Demo data, module 4: approval workflows with requests in several states, and document records (details only, no files).
-- Tagged "[Demo]" (clear with demo/04_clear.sql).
do $d$
declare
  c uuid := (select id from public.companies order by created_at limit 1);
  u uuid[] := array(select distinct a.user_id from public.user_role_assignments a join public.user_profiles p on p.id = a.user_id where a.company_id = (select id from public.companies order by created_at limit 1) and a.revoked_at is null and p.status = 'active' limit 3);
  r_sales uuid := (select id from public.roles where name = 'Sales Manager');
  r_dir uuid := (select id from public.roles where name = 'Director');
  w1 uuid; w2 uuid; i1 uuid; i2 uuid; i3 uuid; n1 text := 'Demo user';
begin
  if c is null or cardinality(u) = 0 then raise exception 'There is no company or user yet.'; end if;
  if exists (select 1 from public.workflows where name like '%[Demo]') then raise exception 'Demo data is already there. Run demo/04_clear.sql first.'; end if;

  insert into public.workflows (company_id, name, description, active) values (c, 'Purchase approval [Demo]', 'Manager, then director for large amounts', true) returning id into w1;
  insert into public.workflow_steps (workflow_id, company_id, step_no, name, approver_type, role_id, min_amount) values (w1, c, 1, 'Sales Manager review', 'role', r_sales, 0), (w1, c, 2, 'Director approval', 'role', r_dir, 100000);
  insert into public.workflows (company_id, name, description, active) values (c, 'Expense claim [Demo]', 'Reporting manager approves', true) returning id into w2;
  insert into public.workflow_steps (workflow_id, company_id, step_no, name, approver_type) values (w2, c, 1, 'Reporting manager', 'manager');

  insert into public.workflow_instances (company_id, workflow_id, workflow_name, title, details, amount, status, current_step, requested_by, requested_by_name)
  values (c, w1, 'Purchase approval [Demo]', 'Buy a welding machine [Demo]', 'Replace the old welding set in bay 2', 185000, 'pending', 2, u[1], n1) returning id into i1;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id) values (i1, c, 1, 'Sales Manager review', 'role', r_sales), (i1, c, 2, 'Director approval', 'role', r_dir);
  insert into public.approval_actions (instance_id, company_id, step_no, action, comment, user_id, user_name) values (i1, c, 1, 'submitted', 'Needed urgently', u[1], n1), (i1, c, 1, 'approved', 'Looks right', coalesce(u[2], u[1]), 'Demo approver');

  insert into public.workflow_instances (company_id, workflow_id, workflow_name, title, details, amount, status, current_step, requested_by, requested_by_name)
  values (c, w2, 'Expense claim [Demo]', 'Exhibition travel claim [Demo]', 'Travel and stay for Rajkot expo', 18400, 'approved', 1, u[1], n1) returning id into i2;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type) values (i2, c, 1, 'Reporting manager', 'manager');
  insert into public.approval_actions (instance_id, company_id, step_no, action, comment, user_id, user_name) values (i2, c, 1, 'submitted', '', u[1], n1), (i2, c, 1, 'approved', 'Approved', coalesce(u[2], u[1]), 'Demo approver');

  insert into public.workflow_instances (company_id, workflow_id, workflow_name, title, details, amount, status, current_step, requested_by, requested_by_name)
  values (c, w1, 'Purchase approval [Demo]', 'Bulk paint order [Demo]', 'Order from a vendor that failed qualification', 60000, 'rejected', 1, u[1], n1) returning id into i3;
  insert into public.workflow_instance_steps (instance_id, company_id, step_no, name, approver_type, role_id) values (i3, c, 1, 'Sales Manager review', 'role', r_sales);
  insert into public.approval_actions (instance_id, company_id, step_no, action, comment, user_id, user_name) values (i3, c, 1, 'submitted', '', u[1], n1), (i3, c, 1, 'rejected', 'Vendor is not qualified', coalesce(u[2], u[1]), 'Demo approver');

  insert into public.documents (company_id, code, title, category, number, department_id, entity_type, entity_id, confidentiality, expiry_date, owner_id) values
    (c, 'DEMO-DOC1', 'GST registration certificate [Demo]', 'GST No Certificate', '24AAAAA0000A1Z5', null, 'company', c, 'internal', current_date + 400, u[1]),
    (c, 'DEMO-DOC2', 'Factory licence [Demo]', 'Firm Document', 'FL/2026/118', null, 'company', c, 'internal', current_date + 25, u[1]),
    (c, 'DEMO-DOC3', 'Bank guarantee letter [Demo]', 'Firm Document', 'BG-9921', null, 'company', c, 'confidential', current_date + 200, u[1]);
  insert into public.documents (company_id, code, title, category, number, entity_type, entity_id, confidentiality, expiry_date, owner_id)
  select c, 'DEMO-DOC4', 'Distributor agreement [Demo]', 'Agreement', 'AGR-001', 'dealer', d.id, 'internal', current_date + 160, u[1] from public.dealer_profiles d where d.company_id = c order by d.created_at limit 1;
  insert into public.documents (company_id, code, title, category, number, entity_type, entity_id, confidentiality, owner_id)
  select c, 'DEMO-DOC5', 'Tender notice [Demo]', 'Tender', 'AGRI/2026/TL/17', 'tender', t.id, 'internal', u[1] from public.tenders t where t.company_id = c order by t.created_at limit 1;
end
$d$;
