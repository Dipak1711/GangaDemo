-- Department B, B0b (file p1_b_02_customer_accounts.sql), for a project that already has file p1_b_01. Run once.
begin;
-- Department B (Person 1), B0b: which verticals of a company handle which customer, and the duplicate check.
-- Customers are shared by all companies, so a company's vertical and owner for a customer is its own relationship.
-- One customer can be handled by several verticals; one of them may be marked primary.

create table public.customer_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  customer_id uuid not null references public.customers (id),
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  status text not null default 'active' check (status in ('prospect', 'active', 'dormant', 'closed')),
  is_primary boolean not null default false,
  started_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (company_id, customer_id, vertical_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create unique index on public.customer_accounts (company_id, customer_id) where is_primary;
create index on public.customer_accounts (customer_id);
create index on public.customer_accounts (vertical_id);
create index on public.customer_accounts (owner_user_id);

-- The vertical must be one of the sales verticals (a sub-department of department B). Changing the owner or the vertical
-- is an assignment and needs crm.assign; the first owner may be the person adding the row.
create function private.customer_account_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.departments v join public.departments b on b.id = v.parent_id
    where v.id = new.vertical_id and v.company_id = new.company_id and b.code = 'B' and b.company_id = new.company_id
  ) then
    raise exception 'Choose one of the sales verticals.';
  end if;
  if current_user = 'authenticated' then
    if (tg_op = 'UPDATE' and (new.owner_user_id is distinct from old.owner_user_id or new.vertical_id <> old.vertical_id))
       or (tg_op = 'INSERT' and new.owner_user_id is not null and new.owner_user_id <> auth.uid()) then
      if not private.authorize('crm.assign', new.company_id) then
        raise exception 'You are not allowed to assign this customer to another vertical or person.' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.customer_account_guard() from public;
grant execute on function private.customer_account_guard() to authenticated;

create trigger touch before insert or update on public.customer_accounts for each row execute function private.touch();
create trigger keep_fixed before update on public.customer_accounts for each row execute function private.keep_fixed('company_id', 'customer_id');
create trigger zz_guard before insert or update on public.customer_accounts for each row execute function private.customer_account_guard();

alter table public.customer_accounts enable row level security;
revoke all on public.customer_accounts from anon, authenticated;
grant select, delete on public.customer_accounts to authenticated;
grant insert (company_id, customer_id, vertical_id, owner_user_id, status, is_primary, started_on) on public.customer_accounts to authenticated;
grant update (vertical_id, owner_user_id, status, is_primary, started_on) on public.customer_accounts to authenticated;
create policy read on public.customer_accounts for select to authenticated
  using (private.authorize('crm.customer.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.customer.manage', company_id, null, vertical_id, owner_user_id));
create policy add on public.customer_accounts for insert to authenticated
  with check (private.authorize('crm.customer.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.customer_accounts for update to authenticated
  using (private.authorize('crm.customer.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.customer.manage', company_id, null, vertical_id, owner_user_id));
create policy remove on public.customer_accounts for delete to authenticated using (private.authorize('crm.assign', company_id, null, vertical_id, owner_user_id));
create trigger audit after insert or update or delete on public.customer_accounts for each row execute function private.audit();

-- Duplicate warning while a customer is typed. It runs as the caller, so it only returns customers the caller may read.
create function public.crm_find_similar_customers(p_name text, p_phone text default '', p_email text default '', p_gstin text default '', p_exclude uuid default null)
returns table (id uuid, code text, name text, city text, phone text, email text, gstin text, reason text)
language sql stable set search_path = '' as $$
  with t as (
    select lower(btrim(coalesce(p_name, ''))) as n,
           right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10) as ph,
           lower(btrim(coalesce(p_email, ''))) as em,
           upper(btrim(coalesce(p_gstin, ''))) as gs
  )
  select c.id, c.code, c.name, c.city, c.phone, c.email, c.gstin,
    case
      when t.gs <> '' and upper(c.gstin) = t.gs then 'Same GSTIN'
      when t.em <> '' and lower(c.email) = t.em then 'Same email'
      when length(t.ph) >= 7 and right(regexp_replace(c.phone, '\D', '', 'g'), 10) = t.ph then 'Same phone'
      else 'Similar name'
    end
  from public.customers c, t
  where c.status <> 'archived' and c.id is distinct from p_exclude
    and ((t.gs <> '' and upper(c.gstin) = t.gs)
      or (t.em <> '' and lower(c.email) = t.em)
      or (length(t.ph) >= 7 and right(regexp_replace(c.phone, '\D', '', 'g'), 10) = t.ph)
      or (length(t.n) >= 4 and (lower(c.name) = t.n or lower(c.name) like '%' || t.n || '%' or t.n like '%' || lower(c.name) || '%')))
  order by 8, c.name
  limit 10
$$;
revoke execute on function public.crm_find_similar_customers(text, text, text, text, uuid) from public, anon;
grant execute on function public.crm_find_similar_customers(text, text, text, text, uuid) to authenticated;
commit;
