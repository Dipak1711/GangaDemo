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
