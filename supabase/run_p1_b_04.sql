-- Department B (p1_b_04_quotations.sql). Run once.
begin;
-- Department B (Person 1), B10: the common quotation engine for all six verticals.
-- Content is frozen after submission; revisions are copies; status changes only through the functions below.
-- Prices and discounts need crm.quotation.*; internal cost and margin sit in their own table behind crm.margin.read.

insert into public.permissions (key, description) values
  ('crm.quotation.read', 'View quotations'),
  ('crm.quotation.manage', 'Draft, revise and send quotations'),
  ('crm.quotation.approve', 'Approve or reject quotations with discounts above the limit'),
  ('crm.margin.read', 'View and enter internal cost and margin on quotations');
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'company'::public.access_scope
from public.roles r cross join public.permissions p
where r.name in ('Administrator', 'Sales Manager', 'Accountant', 'Store Keeper', 'Director') and p.key in ('crm.quotation.read', 'crm.quotation.manage', 'crm.quotation.approve', 'crm.margin.read')
on conflict (role_id, permission_key) do nothing;

-- The discount (percent on any line) above which a quotation needs approval. One setting for the whole ERP, changed by a System Administrator.
alter table public.app_settings add column sales_discount_limit numeric(5, 2) not null default 10 check (sales_discount_limit between 0 and 100);

-- Anyone who may approve for a permission in a company (used to notify approvers and to let a sole approver approve their own).
create function private.approvers(p_company uuid, p_permission text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.user_profiles u
  where u.status = 'active' and (
    exists (select 1 from public.system_admins s where s.user_id = u.id)
    or exists (
      select 1 from public.user_role_assignments ura
      join public.role_permissions rp on rp.role_id = ura.role_id and rp.permission_key = p_permission
      where ura.user_id = u.id and ura.company_id = p_company and ura.revoked_at is null
        and ura.valid_from <= current_date and (ura.valid_to is null or ura.valid_to >= current_date)))
$$;
revoke execute on function private.approvers(uuid, text) from public, anon;
grant execute on function private.approvers(uuid, text) to authenticated;

-- ------------------------------------------------------------ quotations
create table public.sales_quotations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  quote_group_id uuid not null default gen_random_uuid(),
  revision_no int not null default 1,
  code text not null default '',
  customer_id uuid not null references public.customers (id),
  enquiry_id uuid,
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  currency_id uuid not null references public.currencies (id),
  exchange_rate numeric(14, 6) not null default 1 check (exchange_rate > 0),
  quote_date date not null default current_date,
  valid_until date,
  delivery_terms text not null default '',
  payment_terms text not null default '',
  terms text not null default '',
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'sent', 'accepted', 'declined', 'expired', 'cancelled', 'superseded')),
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  sent_at timestamptz,
  response_note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (valid_until is null or valid_until >= quote_date),
  unique (quote_group_id, revision_no),
  unique (id, company_id),
  foreign key (enquiry_id, company_id) references public.enquiries (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create unique index one_open_quote on public.sales_quotations (quote_group_id) where status in ('draft', 'pending_approval');
create index on public.sales_quotations (company_id, status);
create index on public.sales_quotations (customer_id);
create index on public.sales_quotations (enquiry_id);
create index on public.sales_quotations (vertical_id);

create table public.sales_quotation_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  quotation_id uuid not null,
  sort_order int not null default 0,
  item_id uuid references public.items (id),
  description text not null default '',
  quantity numeric(14, 3) not null default 1 check (quantity > 0),
  unit_id uuid references public.units (id),
  unit_price numeric(14, 2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  tax_percent numeric(5, 2) not null default 0 check (tax_percent between 0 and 100),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  unique (id, company_id),
  foreign key (quotation_id, company_id) references public.sales_quotations (id, company_id)
);
create index on public.sales_quotation_lines (quotation_id);

-- Internal cost per line: only people with crm.margin.read can see or enter it.
create table public.sales_quotation_line_costs (
  line_id uuid primary key,
  company_id uuid not null references public.companies (id),
  unit_cost numeric(14, 2) not null check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  foreign key (line_id, company_id) references public.sales_quotation_lines (id, company_id) on delete cascade
);

-- The timeline also carries quotation history.
alter table public.crm_activities add column quotation_id uuid;
alter table public.crm_activities add foreign key (quotation_id, company_id) references public.sales_quotations (id, company_id);
create index on public.crm_activities (quotation_id);
alter table public.crm_activities drop constraint crm_activities_check;
alter table public.crm_activities add check (customer_id is not null or lead_id is not null or enquiry_id is not null or quotation_id is not null);

-- ------------------------------------------------------------ helpers
create function private.quote_vertical(p_quote uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select vertical_id from public.sales_quotations where id = p_quote $$;
create function private.quote_owner(p_quote uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select owner_user_id from public.sales_quotations where id = p_quote $$;
revoke execute on function private.quote_vertical(uuid), private.quote_owner(uuid) from public, anon;
grant execute on function private.quote_vertical(uuid), private.quote_owner(uuid) to authenticated;

create function private.on_quote_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_no = 1 and not exists (select 1 from public.sales_quotations where quote_group_id = new.quote_group_id) then
    new.code := private.next_code('quote:' || new.company_id, 'QT-', 4);
  end if;
  return new;
end $$;
revoke execute on function private.on_quote_code() from public;
grant execute on function private.on_quote_code() to authenticated;

create function private.customer_is_active(p_customer uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.customers where id = p_customer and status = 'active') $$;
revoke execute on function private.customer_is_active(uuid) from public, anon;
grant execute on function private.customer_is_active(uuid) to authenticated;

create function private.quote_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  if tg_op = 'INSERT' and not private.customer_is_active(new.customer_id) then
    raise exception 'The customer must be active.';
  end if;
  if current_user = 'authenticated' then
    if tg_op = 'UPDATE' and old.status <> 'draft' then raise exception 'Submitted quotations cannot be changed. Create a revision instead.'; end if;
    if (tg_op = 'UPDATE' and (new.owner_user_id is distinct from old.owner_user_id or new.vertical_id <> old.vertical_id))
       or (tg_op = 'INSERT' and new.owner_user_id <> auth.uid()) then
      if not private.authorize('crm.assign', new.company_id) then raise exception 'You are not allowed to assign this to another vertical or person.' using errcode = '42501'; end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.quote_guard() from public;
grant execute on function private.quote_guard() to authenticated;

create function private.quote_line_guard() returns trigger
language plpgsql set search_path = '' as $$
declare qid uuid := case when tg_op = 'DELETE' then old.quotation_id else new.quotation_id end;
begin
  if current_user = 'authenticated' and (select status from public.sales_quotations where id = qid) <> 'draft' then
    raise exception 'Submitted quotations cannot be changed. Create a revision instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.quote_line_guard() from public;
grant execute on function private.quote_line_guard() to authenticated;

create function private.quote_cost_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and (select q.status from public.sales_quotation_lines l join public.sales_quotations q on q.id = l.quotation_id where l.id = coalesce(new.line_id, old.line_id)) <> 'draft' then
    raise exception 'Submitted quotations cannot be changed. Create a revision instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.quote_cost_guard() from public;
grant execute on function private.quote_cost_guard() to authenticated;

create trigger aa_code before insert on public.sales_quotations for each row execute function private.on_quote_code();
create trigger touch before insert or update on public.sales_quotations for each row execute function private.touch();
create trigger keep_fixed before update on public.sales_quotations for each row execute function private.keep_fixed('company_id', 'quote_group_id', 'revision_no', 'code', 'customer_id');
create trigger zz_guard before insert or update on public.sales_quotations for each row execute function private.quote_guard();
create trigger touch before insert or update on public.sales_quotation_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.sales_quotation_lines for each row execute function private.keep_fixed('company_id', 'quotation_id');
create trigger zz_guard before insert or update or delete on public.sales_quotation_lines for each row execute function private.quote_line_guard();
create trigger touch before insert or update on public.sales_quotation_line_costs for each row execute function private.touch();
create trigger keep_fixed before update on public.sales_quotation_line_costs for each row execute function private.keep_fixed('company_id', 'line_id');
create trigger zz_guard before insert or update or delete on public.sales_quotation_line_costs for each row execute function private.quote_cost_guard();

-- ------------------------------------------------------------ access
alter table public.sales_quotations enable row level security;
alter table public.sales_quotation_lines enable row level security;
alter table public.sales_quotation_line_costs enable row level security;
revoke all on public.sales_quotations, public.sales_quotation_lines, public.sales_quotation_line_costs from anon, authenticated;

grant select on public.sales_quotations to authenticated;
grant insert (company_id, customer_id, enquiry_id, vertical_id, owner_user_id, currency_id, exchange_rate, quote_date, valid_until, delivery_terms, payment_terms, terms) on public.sales_quotations to authenticated;
grant update (enquiry_id, vertical_id, owner_user_id, currency_id, exchange_rate, quote_date, valid_until, delivery_terms, payment_terms, terms) on public.sales_quotations to authenticated;
create policy read on public.sales_quotations for select to authenticated
  using (private.authorize('crm.quotation.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.quotation.manage', company_id, null, vertical_id, owner_user_id)
    or private.authorize('crm.quotation.approve', company_id, null, vertical_id, owner_user_id));
create policy add on public.sales_quotations for insert to authenticated with check (private.authorize('crm.quotation.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.sales_quotations for update to authenticated
  using (private.authorize('crm.quotation.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.quotation.manage', company_id, null, vertical_id, owner_user_id));

grant select, delete on public.sales_quotation_lines to authenticated;
grant insert (company_id, quotation_id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent) on public.sales_quotation_lines to authenticated;
grant update (sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent) on public.sales_quotation_lines to authenticated;
create policy read on public.sales_quotation_lines for select to authenticated using (exists (select 1 from public.sales_quotations q where q.id = quotation_id));
create policy add on public.sales_quotation_lines for insert to authenticated
  with check (private.authorize('crm.quotation.manage', company_id, null, private.quote_vertical(quotation_id), private.quote_owner(quotation_id)));
create policy change on public.sales_quotation_lines for update to authenticated
  using (private.authorize('crm.quotation.manage', company_id, null, private.quote_vertical(quotation_id), private.quote_owner(quotation_id)))
  with check (private.authorize('crm.quotation.manage', company_id, null, private.quote_vertical(quotation_id), private.quote_owner(quotation_id)));
create policy remove on public.sales_quotation_lines for delete to authenticated
  using (private.authorize('crm.quotation.manage', company_id, null, private.quote_vertical(quotation_id), private.quote_owner(quotation_id)));

grant select, insert, update, delete on public.sales_quotation_line_costs to authenticated;
create policy read on public.sales_quotation_line_costs for select to authenticated using (private.authorize('crm.margin.read', company_id));
create policy add on public.sales_quotation_line_costs for insert to authenticated with check (private.authorize('crm.margin.read', company_id));
create policy change on public.sales_quotation_line_costs for update to authenticated using (private.authorize('crm.margin.read', company_id)) with check (private.authorize('crm.margin.read', company_id));
create policy remove on public.sales_quotation_line_costs for delete to authenticated using (private.authorize('crm.margin.read', company_id));

-- The timeline shows quotation history to whoever sees the quotation.
drop policy read on public.crm_activities;
create policy read on public.crm_activities for select to authenticated
  using (assigned_user_id = auth.uid()
    or exists (select 1 from public.leads l where l.id = lead_id)
    or exists (select 1 from public.enquiries e where e.id = enquiry_id)
    or exists (select 1 from public.sales_quotations q where q.id = quotation_id)
    or exists (select 1 from public.customer_accounts a where a.customer_id = crm_activities.customer_id and a.company_id = crm_activities.company_id));

create trigger audit after insert or update or delete on public.sales_quotations for each row execute function private.audit();
create trigger audit after insert or update or delete on public.sales_quotation_lines for each row execute function private.audit();
create trigger audit after insert or update or delete on public.sales_quotation_line_costs for each row execute function private.audit();

-- ------------------------------------------------------------ history entry
create function private.quote_log(p_quote public.sales_quotations, p_subject text, p_notes text) returns void
language sql security definer set search_path = '' as $$
  insert into public.crm_activities (company_id, customer_id, enquiry_id, quotation_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (p_quote.company_id, p_quote.customer_id, p_quote.enquiry_id, p_quote.id, 'status', p_subject, coalesce(p_notes, ''), 'done', now(), true, auth.uid())
$$;
revoke execute on function private.quote_log(public.sales_quotations, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ submit for approval (or approve at once within the discount limit)
create function public.crm_quote_submit(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare q public.sales_quotations; lim numeric; top numeric; n int; nxt text; a uuid;
begin
  select * into q from public.sales_quotations where id = p_id for update;
  if q.id is null or not private.authorize('crm.quotation.manage', q.company_id, null, q.vertical_id, q.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if q.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  select count(*), coalesce(max(discount_percent), 0) into n, top from public.sales_quotation_lines where quotation_id = q.id;
  if n = 0 then raise exception 'Add at least one product line.'; end if;
  if exists (select 1 from public.sales_quotation_lines where quotation_id = q.id and unit_price = 0) then raise exception 'Every line needs a price.'; end if;
  select sales_discount_limit into lim from public.app_settings;
  nxt := case when top > coalesce(lim, 10) then 'pending_approval' else 'approved' end;
  update public.sales_quotations set status = nxt, submitted_at = now(), submitted_by = auth.uid(),
    decided_at = case when nxt = 'approved' then now() end, decided_by = case when nxt = 'approved' then auth.uid() end,
    decision_comment = case when nxt = 'approved' then 'Within the discount limit' end where id = q.id;
  perform private.quote_log(q, case when nxt = 'approved' then 'Approved (discount within the limit)' else 'Submitted for approval (discount ' || top || '%)' end, '');
  if nxt = 'pending_approval' then
    for a in select x from private.approvers(q.company_id, 'crm.quotation.approve') x where x <> auth.uid() loop
      perform private.notify(a, q.company_id, 'Quotation ' || q.code || ' needs approval', '/sales/approvals?id=' || q.id);
    end loop;
  end if;
  return nxt;
end $$;
revoke execute on function public.crm_quote_submit(uuid) from public, anon;
grant execute on function public.crm_quote_submit(uuid) to authenticated;

create function public.crm_quote_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare q public.sales_quotations;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into q from public.sales_quotations where id = p_id for update;
  if q.id is null or not private.authorize('crm.quotation.approve', q.company_id, null, q.vertical_id, q.owner_user_id) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if q.status <> 'pending_approval' then raise exception 'Only a quotation waiting for approval can be decided.'; end if;
  if q.submitted_by = auth.uid() and exists (select 1 from private.approvers(q.company_id, 'crm.quotation.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  update public.sales_quotations set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = q.id;
  perform private.quote_log(q, initcap(p_decision), p_comment);
  perform private.notify(q.submitted_by, q.company_id, initcap(p_decision) || ': quotation ' || q.code, '/sales/quotations?id=' || q.id);
end $$;
revoke execute on function public.crm_quote_decide(uuid, text, text) from public, anon;
grant execute on function public.crm_quote_decide(uuid, text, text) to authenticated;

-- ------------------------------------------------------------ after approval: sent, accepted, declined, expired, cancelled
create function public.crm_quote_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare q public.sales_quotations; allowed text[];
begin
  select * into q from public.sales_quotations where id = p_id for update;
  if q.id is null or not private.authorize('crm.quotation.manage', q.company_id, null, q.vertical_id, q.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  allowed := case q.status when 'draft' then array['cancelled'] when 'approved' then array['sent', 'cancelled'] when 'sent' then array['accepted', 'declined', 'expired', 'cancelled']
                           when 'rejected' then array['cancelled'] else array[]::text[] end;
  if not (p_status = any (allowed)) then raise exception 'A quotation cannot move from % to %.', replace(q.status, '_', ' '), replace(p_status, '_', ' '); end if;
  if p_status in ('declined', 'cancelled') and btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  update public.sales_quotations set status = p_status, sent_at = case when p_status = 'sent' then now() else sent_at end, response_note = case when p_status in ('accepted', 'declined', 'cancelled') then coalesce(p_note, '') else response_note end where id = q.id;
  if p_status = 'sent' and q.enquiry_id is not null then
    update public.enquiries set status = 'quoted' where id = q.enquiry_id and status in ('new', 'in_review');
  end if;
  perform private.quote_log(q, 'Quotation ' || replace(p_status, '_', ' '), p_note);
end $$;
revoke execute on function public.crm_quote_set_status(uuid, text, text) from public, anon;
grant execute on function public.crm_quote_set_status(uuid, text, text) to authenticated;

-- ------------------------------------------------------------ a revision is a copy; the earlier one is marked superseded
create function public.crm_quote_revise(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare q public.sales_quotations; nid uuid; l record; nl uuid;
begin
  select * into q from public.sales_quotations where id = p_id for update;
  if q.id is null or not private.authorize('crm.quotation.manage', q.company_id, null, q.vertical_id, q.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if q.status not in ('approved', 'sent', 'declined', 'expired', 'rejected') then raise exception 'Only an approved, sent, declined, expired or rejected quotation can be revised.'; end if;
  if exists (select 1 from public.sales_quotations where quote_group_id = q.quote_group_id and status in ('draft', 'pending_approval')) then raise exception 'A draft or a revision waiting for approval already exists.'; end if;
  insert into public.sales_quotations (company_id, quote_group_id, revision_no, code, customer_id, enquiry_id, vertical_id, owner_user_id, currency_id, exchange_rate, quote_date, valid_until, delivery_terms, payment_terms, terms)
  values (q.company_id, q.quote_group_id, (select max(revision_no) + 1 from public.sales_quotations where quote_group_id = q.quote_group_id), q.code, q.customer_id, q.enquiry_id, q.vertical_id, q.owner_user_id, q.currency_id, q.exchange_rate, current_date, null, q.delivery_terms, q.payment_terms, q.terms)
  returning id into nid;
  for l in select * from public.sales_quotation_lines where quotation_id = q.id order by sort_order, created_at loop
    insert into public.sales_quotation_lines (company_id, quotation_id, sort_order, item_id, description, quantity, unit_id, unit_price, discount_percent, tax_percent)
    values (l.company_id, nid, l.sort_order, l.item_id, l.description, l.quantity, l.unit_id, l.unit_price, l.discount_percent, l.tax_percent) returning id into nl;
    insert into public.sales_quotation_line_costs (line_id, company_id, unit_cost) select nl, company_id, unit_cost from public.sales_quotation_line_costs where line_id = l.id;
  end loop;
  update public.sales_quotations set status = 'superseded' where id = q.id and status in ('approved', 'sent', 'declined', 'expired', 'rejected');
  perform private.quote_log(q, 'Revised: revision ' || q.revision_no || ' replaced by a new draft', '');
  return nid;
end $$;
revoke execute on function public.crm_quote_revise(uuid) from public, anon;
grant execute on function public.crm_quote_revise(uuid) to authenticated;

-- ------------------------------------------------------------ totals, always calculated from the lines (runs as the caller)
create function public.crm_quote_totals(p_company uuid) returns table (quotation_id uuid, subtotal numeric, discount numeric, tax numeric, total numeric, max_discount numeric, line_count bigint)
language sql stable set search_path = '' as $$
  select l.quotation_id,
    round(sum(l.quantity * l.unit_price), 2),
    round(sum(l.quantity * l.unit_price * l.discount_percent / 100), 2),
    round(sum(l.quantity * l.unit_price * (1 - l.discount_percent / 100) * l.tax_percent / 100), 2),
    round(sum(l.quantity * l.unit_price * (1 - l.discount_percent / 100) * (1 + l.tax_percent / 100)), 2),
    max(l.discount_percent), count(*)
  from public.sales_quotation_lines l where l.company_id = p_company group by l.quotation_id
$$;
revoke execute on function public.crm_quote_totals(uuid) from public, anon;
grant execute on function public.crm_quote_totals(uuid) to authenticated;

-- ------------------------------------------------------------ pages
insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('sales-quotations', 'Sales and Marketing', 'Quotations', 110, 'crm.quotation.read'),
  ('sales-approvals', 'Sales and Marketing', 'Pricing and approvals', 111, null);
insert into public.page_permissions (page_key, permission_key) values
  ('sales-quotations', 'crm.quotation.read'), ('sales-quotations', 'crm.quotation.manage'), ('sales-quotations', 'crm.margin.read'),
  ('sales-approvals', 'crm.quotation.approve');
commit;
