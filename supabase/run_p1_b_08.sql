-- Department B (p1_b_08_targets_reports.sql). Run once.
begin;
-- Department B (Person 1), B12 and B15: targets and reports.
-- Sales targets are Department A goals and targets (department = a sales vertical, or the whole of Sales), so nothing is duplicated.
-- Here the sales figures that feed them are calculated from the real records, and one summary function serves the dashboard and reports.

-- ------------------------------------------------------------ one summary by vertical and person, for any period (runs as the caller, so each person sees only their own scope)
create function public.crm_sales_summary(p_company uuid, p_from date, p_to date)
returns table (vertical_id uuid, owner_user_id uuid, leads bigint, leads_converted bigint, enquiries bigint, enquiries_won bigint, quotations bigint, quotations_accepted bigint, orders bigint, order_value numeric)
language sql stable set search_path = '' as $$
  with l as (
    select x.vertical_id, x.owner_user_id, count(*) n, count(*) filter (where x.status = 'converted') c
    from public.leads x where x.company_id = p_company and x.created_at::date between p_from and p_to group by 1, 2),
  e as (
    select x.vertical_id, x.owner_user_id, count(*) n, count(*) filter (where x.status = 'won') c
    from public.enquiries x where x.company_id = p_company and x.received_on between p_from and p_to group by 1, 2),
  q as (
    select x.vertical_id, x.owner_user_id, count(*) n, count(*) filter (where x.status = 'accepted') c
    from public.sales_quotations x where x.company_id = p_company and x.quote_date between p_from and p_to and x.status <> 'superseded' group by 1, 2),
  o as (
    select x.vertical_id, x.owner_user_id, count(*) n,
      coalesce(sum((select sum(ln.quantity * ln.unit_price * (1 - ln.discount_percent / 100) * (1 + ln.tax_percent / 100)) from public.sales_order_lines ln where ln.order_id = x.id)), 0) v
    from public.sales_orders x where x.company_id = p_company and x.order_date between p_from and p_to
      and x.status in ('confirmed', 'amending', 'in_progress', 'delivered', 'closed') group by 1, 2),
  k as (
    select vertical_id, owner_user_id from l union select vertical_id, owner_user_id from e union select vertical_id, owner_user_id from q union select vertical_id, owner_user_id from o)
  select k.vertical_id, k.owner_user_id,
    coalesce(l.n, 0), coalesce(l.c, 0), coalesce(e.n, 0), coalesce(e.c, 0), coalesce(q.n, 0), coalesce(q.c, 0), coalesce(o.n, 0), round(coalesce(o.v, 0), 2)
  from k
  left join l on l.vertical_id = k.vertical_id and l.owner_user_id is not distinct from k.owner_user_id
  left join e on e.vertical_id = k.vertical_id and e.owner_user_id is not distinct from k.owner_user_id
  left join q on q.vertical_id = k.vertical_id and q.owner_user_id is not distinct from k.owner_user_id
  left join o on o.vertical_id = k.vertical_id and o.owner_user_id is not distinct from k.owner_user_id
$$;
revoke execute on function public.crm_sales_summary(uuid, date, date) from public, anon;
grant execute on function public.crm_sales_summary(uuid, date, date) to authenticated;

-- ------------------------------------------------------------ feed the approved sales targets from the real records
-- Only targets whose source is one of the four sales sources, on an approved goal whose department is Sales or one of its verticals.
-- A value is added only when it differs from the latest one; nothing is invented when there is no data (a period with no records is a true zero).
create function public.sales_sync_targets(p_company uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare t record; ids uuid[]; a date; b date; val numeric; last_val numeric; added int := 0;
begin
  if not private.authorize('goals.update', p_company) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  for t in
    select tg.id, tg.company_id, tg.source_key, tg.period_start, tg.period_end, g.department_id
    from public.mgmt_targets tg join public.mgmt_goals g on g.id = tg.goal_id
    where tg.company_id = p_company and g.status = 'approved' and tg.source_key in ('sales.order_value', 'sales.enquiry_count', 'crm.leads_converted', 'crm.followups_done')
      and tg.period_start <= current_date
  loop
    ids := null;
    if t.department_id is not null then
      with recursive tree as (select id from public.departments where id = t.department_id union all select d.id from public.departments d join tree on d.parent_id = tree.id)
      select array_agg(id) into ids from tree;
      if not exists (select 1 from public.departments v where v.id = any (ids) and v.code ~ '^B[0-9]?$') then continue; end if;
    end if;
    a := t.period_start; b := least(t.period_end, current_date);
    if t.source_key = 'sales.order_value' then
      select coalesce(sum(ln.quantity * ln.unit_price * (1 - ln.discount_percent / 100) * (1 + ln.tax_percent / 100)), 0) into val
      from public.sales_order_lines ln join public.sales_orders o on o.id = ln.order_id
      where o.company_id = t.company_id and o.order_date between a and b and o.status in ('confirmed', 'amending', 'in_progress', 'delivered', 'closed') and (ids is null or o.vertical_id = any (ids));
    elsif t.source_key = 'sales.enquiry_count' then
      select count(*) into val from public.enquiries e where e.company_id = t.company_id and e.received_on between a and b and (ids is null or e.vertical_id = any (ids));
    elsif t.source_key = 'crm.leads_converted' then
      select count(*) into val from public.leads l where l.company_id = t.company_id and l.status = 'converted' and l.updated_at::date between a and b and (ids is null or l.vertical_id = any (ids));
    else
      select count(*) into val from public.crm_activities c
      where c.company_id = t.company_id and c.system_entry = false and c.status = 'done' and c.done_at::date between a and b
        and (ids is null or coalesce(
          (select l.vertical_id from public.leads l where l.id = c.lead_id), (select e.vertical_id from public.enquiries e where e.id = c.enquiry_id),
          (select q.vertical_id from public.sales_quotations q where q.id = c.quotation_id), (select o.vertical_id from public.sales_orders o where o.id = c.order_id)) = any (ids));
    end if;
    select u.actual into last_val from public.mgmt_target_updates u where u.target_id = t.id order by u.as_of desc, u.created_at desc limit 1;
    if last_val is distinct from round(val, 2) then
      insert into public.mgmt_target_updates (company_id, target_id, as_of, actual, origin, note)
      values (t.company_id, t.id, b, round(val, 2), 'connected', 'Calculated from sales records');
      added := added + 1;
    end if;
  end loop;
  return added;
end $$;
revoke execute on function public.sales_sync_targets(uuid) from public, anon;
grant execute on function public.sales_sync_targets(uuid) to authenticated;

-- These four sources are now really fed by Department B.
update public.mgmt_data_sources set connected = true where key in ('sales.order_value', 'sales.enquiry_count', 'crm.leads_converted', 'crm.followups_done');

-- ------------------------------------------------------------ pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('sales-targets', 'Sales and Marketing', 'Targets and performance', 150, 'sales.dashboard.read'),
  ('sales-reports', 'Sales and Marketing', 'Sales reports and analytics', 160, 'sales.dashboard.read');
insert into public.page_permissions (page_key, permission_key) values ('sales-targets', 'sales.dashboard.read'), ('sales-targets', 'goals.update'), ('sales-reports', 'sales.dashboard.read');
commit;
