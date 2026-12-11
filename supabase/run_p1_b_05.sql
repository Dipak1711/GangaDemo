-- Department B (p1_b_05_sales_orders.sql). Run once.
begin;
-- Department B (Person 1), B11: sales orders for all six verticals, from an approved quotation or direct.
-- Content is frozen once confirmed; an amendment reopens it with a reason; status changes only through the functions below.

insert into public.permissions (key, description) values
  ('crm.order.read', 'View sales orders'),
  ('crm.order.manage', 'Create, amend, progress and cancel sales orders'),
  ('crm.order.approve', 'Approve or reject sales orders that have no approved quotation');
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company'::public.access_scope
from public.roles r cross join public.permissions p
where r.name in ('Administrator', 'Sales Manager', 'Accountant', 'Store Keeper', 'Director') and p.key in ('crm.order.read', 'crm.order.manage', 'crm.order.approve')
on conflict (role_id, permission_key) do nothing;

create table public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  customer_id uuid not null references public.customers (id),
  quotation_id uuid,
  enquiry_id uuid,
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  currency_id uuid not null references public.currencies (id),
  exchange_rate numeric(14, 6) not null default 1 check (exchange_rate > 0),
  order_date date not null default current_date,
  customer_po_no text not null default '',
  customer_po_date date,
  delivery_date date,
  delivery_terms text not null default '',
  payment_terms text not null default '',
  terms text not null default '',
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'confirmed', 'amending', 'in_progress', 'delivered', 'closed', 'cancelled')),
  amendment_no int not null default 0,
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  confirmed_at timestamptz,
  cancel_reason text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (delivery_date is null or delivery_date >= order_date),
  unique (company_id, code),
  unique (id, company_id),
  foreign key (quotation_id, company_id) references public.sales_quotations (id, company_id),
  foreign key (enquiry_id, company_id) references public.enquiries (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create unique index on public.sales_orders (quotation_id) where quotation_id is not null and status <> 'cancelled';
create index on public.sales_orders (company_id, status);
create index on public.sales_orders (customer_id);
create index on public.sales_orders (vertical_id);

create table public.sales_order_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  order_id uuid not null,
  sort_order int not null default 0,
  item_id uuid references public.items (id),
  description text not null default '',
  quantity numeric(14, 3) not null default 1 check (quantity > 0),
  unit_id uuid references public.units (id),
  unit_price numeric(14, 2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  tax_percent numeric(5, 2) not null default 0 check (tax_percent between 0 and 100),
  delivery_date date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  unique (id, company_id),
  foreign key (order_id, company_id) references public.sales_orders (id, company_id)
);
create index on public.sales_order_lines (order_id);

alter table public.crm_activities add column order_id uuid;
alter table public.crm_activities add foreign key (order_id, company_id) references public.sales_orders (id, company_id);
create index on public.crm_activities (order_id);
alter table public.crm_activities drop constraint crm_activities_check;
alter table public.crm_activities add check (customer_id is not null or lead_id is not null or enquiry_id is not null or quotation_id is not null or order_id is not null);

-- ------------------------------------------------------------ helpers
create function private.order_vertical(p_order uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select vertical_id from public.sales_orders where id = p_order $$;
create function private.order_owner(p_order uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select owner_user_id from public.sales_orders where id = p_order $$;
revoke execute on function private.order_vertical(uuid), private.order_owner(uuid) from public, anon;
grant execute on function private.order_vertical(uuid), private.order_owner(uuid) to authenticated;

create function private.on_order_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('order:' || new.company_id, 'SO-', 4);
  return new;
end $$;
revoke execute on function private.on_order_code() from public;
grant execute on function private.on_order_code() to authenticated;

create function private.order_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  if tg_op = 'INSERT' and not private.customer_is_active(new.customer_id) then raise exception 'The customer must be active.'; end if;
  if current_user = 'authenticated' then
    if tg_op = 'UPDATE' and old.status not in ('draft', 'amending') then raise exception 'Confirmed orders cannot be edited. Start an amendment first.'; end if;
    if (tg_op = 'UPDATE' and (new.owner_user_id is distinct from old.owner_user_id or new.vertical_id <> old.vertical_id))
       or (tg_op = 'INSERT' and new.owner_user_id <> auth.uid()) then
      if not private.authorize('crm.assign', new.company_id) then raise exception 'You are not allowed to assign this to another vertical or person.' using errcode = '42501'; end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.order_guard() from public;
grant execute on function private.order_guard() to authenticated;

create function private.order_line_guard() returns trigger
language plpgsql set search_path = '' as $$
declare oid uuid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
begin
  if current_user = 'authenticated' and (select status from public.sales_orders where id = oid) not in ('draft', 'amending') then
    raise exception 'Confirmed orders cannot be edited. Start an amendment first.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.order_line_guard() from public;
grant execute on function private.order_line_guard() to authenticated;

create trigger aa_code before insert on public.sales_orders for each row execute function private.on_order_code();
create trigger touch before insert or update on public.sales_orders for each row execute function private.touch();
create trigger keep_fixed before update on public.sales_orders for each row execute function private.keep_fixed('company_id', 'code', 'customer_id', 'quotation_id');
create trigger zz_guard before insert or update on public.sales_orders for each row execute function private.order_guard();
create trigger touch before insert or update on public.sales_order_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.sales_order_lines for each row execute function private.keep_fixed('company_id', 'order_id');
create trigger zz_guard before insert or update or delete on public.sales_order_lines for each row execute function private.order_line_guard();

-- ------------------------------------------------------------ access
alter table public.sales_orders enable row level security;
alter table public.sales_order_lines enable row level security;
revoke all on public.sales_orders, public.sales_order_lines from anon, authenticated;

grant select on public.sales_orders to authenticated;
grant insert (company_id, customer_id, enquiry_id, vertical_id, owner_user_id, currency_id, exchange_rate, order_date, customer_po_no, customer_po_date, delivery_date, delivery_terms, payment_terms, terms) on public.sales_orders to authenticated;
grant update (enquiry_id, vertical_id, owner_user_id, currency_id, exchange_rate, order_date, customer_po_no, customer_po_date, delivery_date, delivery_terms, payment_terms, terms) on public.sales_orders to authenticated;
create policy read on public.sales_orders for select to authenticated
  using (private.authorize('crm.order.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.order.manage', company_id, null, vertical_id, owner_user_id)
    or private.authorize('crm.order.approve', company_id, null, vertical_id, owner_user_id));
create policy add on public.sales_orders for insert to authenticated with check (private.authorize('crm.order.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.sales_orders for update to authenticated
  using (private.authorize('crm.order.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.order.manage', company_id, null, vertical_id, owner_user_id));

grant select, delete on public.sales_order_lines to authenticated;
grant insert (company_id, order_id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent, delivery_date) on public.sales_order_lines to authenticated;
grant update (sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent, delivery_date) on public.sales_order_lines to authenticated;
create policy read on public.sales_order_lines for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = order_id));
create policy add on public.sales_order_lines for insert to authenticated
  with check (private.authorize('crm.order.manage', company_id, null, private.order_vertical(order_id), private.order_owner(order_id)));
create policy change on public.sales_order_lines for update to authenticated
  using (private.authorize('crm.order.manage', company_id, null, private.order_vertical(order_id), private.order_owner(order_id)))
  with check (private.authorize('crm.order.manage', company_id, null, private.order_vertical(order_id), private.order_owner(order_id)));
create policy remove on public.sales_order_lines for delete to authenticated
  using (private.authorize('crm.order.manage', company_id, null, private.order_vertical(order_id), private.order_owner(order_id)));

drop policy read on public.crm_activities;
create policy read on public.crm_activities for select to authenticated
  using (assigned_user_id = auth.uid()
    or exists (select 1 from public.leads l where l.id = lead_id)
    or exists (select 1 from public.enquiries e where e.id = enquiry_id)
    or exists (select 1 from public.sales_quotations q where q.id = quotation_id)
    or exists (select 1 from public.sales_orders o where o.id = order_id)
    or exists (select 1 from public.customer_accounts a where a.customer_id = crm_activities.customer_id and a.company_id = crm_activities.company_id));

create trigger audit after insert or update or delete on public.sales_orders for each row execute function private.audit();
create trigger audit after insert or update or delete on public.sales_order_lines for each row execute function private.audit();

-- ------------------------------------------------------------ history entry
create function private.order_log(p_order public.sales_orders, p_subject text, p_notes text) returns void
language sql security definer set search_path = '' as $$
  insert into public.crm_activities (company_id, customer_id, enquiry_id, quotation_id, order_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (p_order.company_id, p_order.customer_id, p_order.enquiry_id, p_order.quotation_id, p_order.id, 'status', p_subject, coalesce(p_notes, ''), 'done', now(), true, auth.uid())
$$;
revoke execute on function private.order_log(public.sales_orders, text, text) from public, anon, authenticated;

-- The enquiry is won once an order is confirmed.
create function private.order_confirmed(p_order public.sales_orders) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.sales_orders set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now()) where id = p_order.id;
  if p_order.enquiry_id is not null then
    update public.enquiries set status = 'won' where id = p_order.enquiry_id and status in ('new', 'in_review', 'quoted');
  end if;
  if p_order.quotation_id is not null then
    update public.sales_quotations set status = 'accepted', response_note = 'Order ' || p_order.code where id = p_order.quotation_id and status in ('approved', 'sent');
  end if;
end $$;
revoke execute on function private.order_confirmed(public.sales_orders) from public, anon, authenticated;

-- ------------------------------------------------------------ order from an approved quotation (a copy; prices stay as quoted)
create function public.crm_order_from_quote(p_quote uuid, p_po_no text default '', p_po_date date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare q public.sales_quotations; o public.sales_orders; nid uuid;
begin
  select * into q from public.sales_quotations where id = p_quote for update;
  if q.id is null or not private.authorize('crm.order.manage', q.company_id, null, q.vertical_id, q.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if q.status not in ('approved', 'sent', 'accepted') then raise exception 'Only an approved quotation can become an order.'; end if;
  if exists (select 1 from public.sales_orders where quotation_id = q.id and status <> 'cancelled') then raise exception 'This quotation already has an order.'; end if;
  insert into public.sales_orders (company_id, customer_id, quotation_id, enquiry_id, vertical_id, owner_user_id, currency_id, exchange_rate, customer_po_no, customer_po_date, delivery_terms, payment_terms, terms, created_by)
  values (q.company_id, q.customer_id, q.id, q.enquiry_id, q.vertical_id, q.owner_user_id, q.currency_id, q.exchange_rate, coalesce(p_po_no, ''), p_po_date, q.delivery_terms, q.payment_terms, q.terms, auth.uid())
  returning * into o;
  insert into public.sales_order_lines (company_id, order_id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent)
  select company_id, o.id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent from public.sales_quotation_lines where quotation_id = q.id;
  perform private.order_log(o, 'Order created from quotation ' || q.code, '');
  perform private.order_confirmed(o);
  select * into o from public.sales_orders where id = o.id;
  perform private.order_log(o, 'Order confirmed', 'Quotation already approved');
  return o.id;
end $$;
revoke execute on function public.crm_order_from_quote(uuid, text, date) from public, anon;
grant execute on function public.crm_order_from_quote(uuid, text, date) to authenticated;

-- ------------------------------------------------------------ confirm a draft or an amendment (orders with no approved quotation need approval)
create function public.crm_order_confirm(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.sales_orders; a uuid; nxt text;
begin
  select * into o from public.sales_orders where id = p_id for update;
  if o.id is null or not private.authorize('crm.order.manage', o.company_id, null, o.vertical_id, o.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('draft', 'amending') then raise exception 'Only a draft or an order being amended can be confirmed.'; end if;
  if not exists (select 1 from public.sales_order_lines where order_id = o.id) then raise exception 'Add at least one product line.'; end if;
  if exists (select 1 from public.sales_order_lines where order_id = o.id and unit_price = 0) then raise exception 'Every line needs a price.'; end if;
  if o.quotation_id is not null then
    perform private.order_confirmed(o);
    perform private.order_log(o, case when o.amendment_no > 0 then 'Amendment ' || o.amendment_no || ' confirmed' else 'Order confirmed' end, '');
    return 'confirmed';
  end if;
  nxt := 'pending_approval';
  update public.sales_orders set status = nxt, submitted_at = now(), submitted_by = auth.uid() where id = o.id;
  perform private.order_log(o, 'Submitted for approval', '');
  for a in select x from private.approvers(o.company_id, 'crm.order.approve') x where x <> auth.uid() loop
    perform private.notify(a, o.company_id, 'Order ' || o.code || ' needs approval', '/sales/orders?id=' || o.id);
  end loop;
  return nxt;
end $$;
revoke execute on function public.crm_order_confirm(uuid) from public, anon;
grant execute on function public.crm_order_confirm(uuid) to authenticated;

create function public.crm_order_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.sales_orders;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into o from public.sales_orders where id = p_id for update;
  if o.id is null or not private.authorize('crm.order.approve', o.company_id, null, o.vertical_id, o.owner_user_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if o.status <> 'pending_approval' then raise exception 'Only an order waiting for approval can be decided.'; end if;
  if o.submitted_by = auth.uid() and exists (select 1 from private.approvers(o.company_id, 'crm.order.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  update public.sales_orders set decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = o.id;
  if p_decision = 'approved' then perform private.order_confirmed(o); else update public.sales_orders set status = case when amendment_no > 0 then 'amending' else 'draft' end where id = o.id; end if;
  perform private.order_log(o, case when p_decision = 'approved' then 'Order approved' else 'Order rejected, returned for changes' end, p_comment);
  perform private.notify(o.submitted_by, o.company_id, initcap(p_decision) || ': order ' || o.code, '/sales/orders?id=' || o.id);
end $$;
revoke execute on function public.crm_order_decide(uuid, text, text) from public, anon;
grant execute on function public.crm_order_decide(uuid, text, text) to authenticated;

-- ------------------------------------------------------------ amendment: reopen a confirmed order, with a reason
create function public.crm_order_amend(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.sales_orders;
begin
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why the order is being amended.'; end if;
  select * into o from public.sales_orders where id = p_id for update;
  if o.id is null or not private.authorize('crm.order.manage', o.company_id, null, o.vertical_id, o.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if o.status not in ('confirmed', 'in_progress') then raise exception 'Only a confirmed order that is not yet delivered can be amended.'; end if;
  update public.sales_orders set status = 'amending', amendment_no = amendment_no + 1 where id = o.id;
  perform private.order_log(o, 'Amendment ' || (o.amendment_no + 1) || ' started', p_reason);
end $$;
revoke execute on function public.crm_order_amend(uuid, text) from public, anon;
grant execute on function public.crm_order_amend(uuid, text) to authenticated;

-- ------------------------------------------------------------ progress and cancellation
create function public.crm_order_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.sales_orders; allowed text[];
begin
  select * into o from public.sales_orders where id = p_id for update;
  if o.id is null or not private.authorize('crm.order.manage', o.company_id, null, o.vertical_id, o.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  allowed := case o.status when 'draft' then array['cancelled'] when 'pending_approval' then array['cancelled'] when 'amending' then array['cancelled']
    when 'confirmed' then array['in_progress', 'cancelled'] when 'in_progress' then array['delivered', 'cancelled'] when 'delivered' then array['closed'] else array[]::text[] end;
  if not (p_status = any (allowed)) then raise exception 'An order cannot move from % to %.', replace(o.status, '_', ' '), replace(p_status, '_', ' '); end if;
  if p_status = 'cancelled' and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why the order is cancelled.'; end if;
  update public.sales_orders set status = p_status, cancel_reason = case when p_status = 'cancelled' then p_note else cancel_reason end where id = o.id;
  perform private.order_log(o, 'Order ' || replace(p_status, '_', ' '), p_note);
end $$;
revoke execute on function public.crm_order_set_status(uuid, text, text) from public, anon;
grant execute on function public.crm_order_set_status(uuid, text, text) to authenticated;

-- ------------------------------------------------------------ totals, always calculated from the lines (runs as the caller)
create function public.crm_order_totals(p_company uuid) returns table (order_id uuid, subtotal numeric, discount numeric, tax numeric, total numeric, line_count bigint)
language sql stable set search_path = '' as $$
  select l.order_id,
    round(sum(l.quantity * l.unit_price), 2),
    round(sum(l.quantity * l.unit_price * l.discount_percent / 100), 2),
    round(sum(l.quantity * l.unit_price * (1 - l.discount_percent / 100) * l.tax_percent / 100), 2),
    round(sum(l.quantity * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)), 2),
    count(*)
  from public.sales_order_lines l where l.company_id = p_company group by l.order_id
$$;
revoke execute on function public.crm_order_totals(uuid) from public, anon;
grant execute on function public.crm_order_totals(uuid) to authenticated;

-- ------------------------------------------------------------ pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values ('sales-orders', 'Sales and Marketing', 'Sales orders', 112, 'crm.order.read');
insert into public.page_permissions (page_key, permission_key) values
  ('sales-orders', 'crm.order.read'), ('sales-orders', 'crm.order.manage'), ('sales-orders', 'crm.order.approve');
commit;
