-- Department D (p1_d_02_requisitions_rfq.sql). Run once.
begin;
-- Department D (Person 1), D1-D4: purchase requisitions, RFQs, vendor quotations, comparison and vendor selection.
-- Reuses: items, units, currencies, vendors, departments, branches, prod_orders (Department C), sales_orders (Department B), purchase_events.
-- Adds: purchase_requisitions(+lines), rfqs(+lines), vendor_quotations(+lines) and the functions that move them. Status changes only through functions.

-- ------------------------------------------------------------ requisitions
create table public.purchase_requisitions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  requirement_type text not null default '',
  purpose text not null default '',
  department_id uuid,
  branch_id uuid,
  requested_by uuid default auth.uid(),
  needed_by date,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  source text not null default 'manual' check (source in ('manual', 'production', 'reorder', 'sales')),
  direct_purchase boolean not null default false,
  prod_order_id uuid,
  sales_order_id uuid,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'partially_ordered', 'ordered', 'closed', 'cancelled')),
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  decision_comment text,
  cancel_reason text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id),
  foreign key (prod_order_id, company_id) references public.prod_orders (id, company_id),
  foreign key (sales_order_id, company_id) references public.sales_orders (id, company_id)
);
create index on public.purchase_requisitions (company_id, status);
create index on public.purchase_requisitions (prod_order_id) where prod_order_id is not null;
create index on public.purchase_requisitions (sales_order_id) where sales_order_id is not null;

create table public.purchase_requisition_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  requisition_id uuid not null,
  sort_order int not null default 0,
  item_id uuid references public.items (id),
  description text not null default '',
  qty numeric(14, 3) not null default 1 check (qty > 0),
  unit_id uuid references public.units (id),
  required_by date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  unique (id, company_id),
  foreign key (requisition_id, company_id) references public.purchase_requisitions (id, company_id)
);
create index on public.purchase_requisition_lines (requisition_id);
create index on public.purchase_requisition_lines (item_id) where item_id is not null;

-- ------------------------------------------------------------ RFQs and vendor quotations
create table public.rfqs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  requisition_id uuid,
  title text not null check (btrim(title) <> ''),
  due_date date,
  terms text not null default '',
  status text not null default 'draft' check (status in ('draft', 'sent', 'awarded', 'closed', 'cancelled')),
  selected_quotation_id uuid,
  award_reason text not null default '',
  awarded_at timestamptz,
  awarded_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  unique (id, company_id),
  foreign key (requisition_id, company_id) references public.purchase_requisitions (id, company_id)
);
create index on public.rfqs (company_id, status);
create index on public.rfqs (requisition_id) where requisition_id is not null;

create table public.rfq_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  rfq_id uuid not null,
  requisition_line_id uuid,
  sort_order int not null default 0,
  item_id uuid references public.items (id),
  description text not null default '',
  qty numeric(14, 3) not null default 1 check (qty > 0),
  unit_id uuid references public.units (id),
  required_by date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (item_id is not null or btrim(description) <> ''),
  unique (id, company_id),
  foreign key (rfq_id, company_id) references public.rfqs (id, company_id),
  foreign key (requisition_line_id, company_id) references public.purchase_requisition_lines (id, company_id)
);
create index on public.rfq_lines (rfq_id);

create table public.vendor_quotations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  rfq_id uuid not null,
  vendor_id uuid not null references public.vendors (id),
  status text not null default 'invited' check (status in ('invited', 'received', 'declined', 'selected', 'rejected')),
  quote_no text not null default '',
  quote_date date,
  valid_until date,
  currency_id uuid references public.currencies (id),
  exchange_rate numeric(14, 6) not null default 1 check (exchange_rate > 0),
  delivery_days int check (delivery_days is null or delivery_days >= 0),
  payment_terms text not null default '',
  delivery_terms text not null default '',
  notes text not null default '',
  received_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (rfq_id, vendor_id),
  unique (id, company_id),
  foreign key (rfq_id, company_id) references public.rfqs (id, company_id)
);
create index on public.vendor_quotations (vendor_id);
alter table public.rfqs add foreign key (selected_quotation_id, company_id) references public.vendor_quotations (id, company_id);

create table public.vendor_quotation_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  quotation_id uuid not null,
  rfq_line_id uuid not null,
  qty_offered numeric(14, 3) check (qty_offered is null or qty_offered > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  tax_percent numeric(5, 2) not null default 0 check (tax_percent between 0 and 100),
  lead_time_days int check (lead_time_days is null or lead_time_days >= 0),
  remarks text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (quotation_id, rfq_line_id),
  foreign key (quotation_id, company_id) references public.vendor_quotations (id, company_id),
  foreign key (rfq_line_id, company_id) references public.rfq_lines (id, company_id)
);

-- ------------------------------------------------------------ codes and helpers
create function private.on_pur_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := case tg_table_name
    when 'purchase_requisitions' then private.next_code('pr:' || new.company_id, 'PR-', 4)
    when 'rfqs' then private.next_code('rfq:' || new.company_id, 'RFQ-', 4)
    else private.next_code('vq:' || new.company_id, 'VQ-', 4) end;
  return new;
end $$;
revoke execute on function private.on_pur_code() from public;
grant execute on function private.on_pur_code() to authenticated;

create function private.pr_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.purchase_requisitions where id = p_id $$;
create function private.rfq_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select status from public.rfqs where id = p_id $$;
create function private.vq_rfq_status(p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select r.status from public.vendor_quotations q join public.rfqs r on r.id = q.rfq_id where q.id = p_id $$;
revoke execute on function private.pr_status(uuid), private.rfq_status(uuid), private.vq_rfq_status(uuid) from public, anon;
grant execute on function private.pr_status(uuid), private.rfq_status(uuid), private.vq_rfq_status(uuid) to authenticated;

create function private.pr_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.requested_by is null then new.requested_by := auth.uid(); end if;
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status <> 'draft' then raise exception 'A submitted requisition cannot be changed.'; end if;
  return new;
end $$;
create function private.pr_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare rid uuid := case when tg_op = 'DELETE' then old.requisition_id else new.requisition_id end;
begin
  if current_user = 'authenticated' and private.pr_status(rid) <> 'draft' then raise exception 'A submitted requisition cannot be changed.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create function private.rfq_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and tg_op = 'UPDATE' and old.status <> 'draft' and (new.title is distinct from old.title or new.due_date is distinct from old.due_date or new.terms is distinct from old.terms) then
    raise exception 'A sent RFQ cannot be changed.';
  end if;
  return new;
end $$;
create function private.rfq_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare rid uuid := case when tg_op = 'DELETE' then old.rfq_id else new.rfq_id end;
begin
  if current_user = 'authenticated' and private.rfq_status(rid) <> 'draft' then raise exception 'A sent RFQ cannot be changed.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create function private.vq_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if current_user = 'authenticated' and private.rfq_status(new.rfq_id) not in ('draft', 'sent') then raise exception 'Vendors can be added only while the RFQ is open.'; end if;
    if exists (select 1 from public.vendors v where v.id = new.vendor_id and v.status <> 'active') then raise exception 'The vendor is not active.'; end if;
  elsif current_user = 'authenticated' and (old.status not in ('invited', 'received') or private.rfq_status(old.rfq_id) <> 'sent') then
    raise exception 'This quotation can no longer be changed.';
  end if;
  return new;
end $$;
create function private.vq_line_guard() returns trigger language plpgsql set search_path = '' as $$
declare qid uuid := case when tg_op = 'DELETE' then old.quotation_id else new.quotation_id end;
begin
  if current_user = 'authenticated' and (select q.status not in ('invited', 'received') or r.status <> 'sent' from public.vendor_quotations q join public.rfqs r on r.id = q.rfq_id where q.id = qid) then
    raise exception 'This quotation can no longer be changed.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.pr_guard(), private.pr_line_guard(), private.rfq_guard(), private.rfq_line_guard(), private.vq_guard(), private.vq_line_guard() from public;
grant execute on function private.pr_guard(), private.pr_line_guard(), private.rfq_guard(), private.rfq_line_guard(), private.vq_guard(), private.vq_line_guard() to authenticated;

create trigger aa_code before insert on public.purchase_requisitions for each row execute function private.on_pur_code();
create trigger aa_code before insert on public.rfqs for each row execute function private.on_pur_code();
create trigger aa_code before insert on public.vendor_quotations for each row execute function private.on_pur_code();
create trigger touch before insert or update on public.purchase_requisitions for each row execute function private.touch();
create trigger touch before insert or update on public.purchase_requisition_lines for each row execute function private.touch();
create trigger touch before insert or update on public.rfqs for each row execute function private.touch();
create trigger touch before insert or update on public.rfq_lines for each row execute function private.touch();
create trigger touch before insert or update on public.vendor_quotations for each row execute function private.touch();
create trigger touch before insert or update on public.vendor_quotation_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.purchase_requisitions for each row execute function private.keep_fixed('company_id', 'code');
create trigger keep_fixed before update on public.purchase_requisition_lines for each row execute function private.keep_fixed('company_id', 'requisition_id');
create trigger keep_fixed before update on public.rfqs for each row execute function private.keep_fixed('company_id', 'code', 'requisition_id');
create trigger keep_fixed before update on public.rfq_lines for each row execute function private.keep_fixed('company_id', 'rfq_id');
create trigger keep_fixed before update on public.vendor_quotations for each row execute function private.keep_fixed('company_id', 'code', 'rfq_id', 'vendor_id');
create trigger keep_fixed before update on public.vendor_quotation_lines for each row execute function private.keep_fixed('company_id', 'quotation_id', 'rfq_line_id');
create trigger zz_guard before insert or update on public.purchase_requisitions for each row execute function private.pr_guard();
create trigger zz_guard before insert or update or delete on public.purchase_requisition_lines for each row execute function private.pr_line_guard();
create trigger zz_guard before insert or update on public.rfqs for each row execute function private.rfq_guard();
create trigger zz_guard before insert or update or delete on public.rfq_lines for each row execute function private.rfq_line_guard();
create trigger zz_guard before insert or update on public.vendor_quotations for each row execute function private.vq_guard();
create trigger zz_guard before insert or update or delete on public.vendor_quotation_lines for each row execute function private.vq_line_guard();
create trigger audit after insert or update or delete on public.purchase_requisitions for each row execute function private.audit();
create trigger audit after insert or update or delete on public.rfqs for each row execute function private.audit();
create trigger audit after insert or update or delete on public.vendor_quotations for each row execute function private.audit();

-- ------------------------------------------------------------ access
alter table public.purchase_requisitions enable row level security;
alter table public.purchase_requisition_lines enable row level security;
alter table public.rfqs enable row level security;
alter table public.rfq_lines enable row level security;
alter table public.vendor_quotations enable row level security;
alter table public.vendor_quotation_lines enable row level security;
revoke all on public.purchase_requisitions, public.purchase_requisition_lines, public.rfqs, public.rfq_lines, public.vendor_quotations, public.vendor_quotation_lines from anon, authenticated;

grant select on public.purchase_requisitions to authenticated;
grant insert (company_id, requirement_type, purpose, department_id, branch_id, needed_by, priority, direct_purchase, prod_order_id, sales_order_id) on public.purchase_requisitions to authenticated;
grant update (requirement_type, purpose, department_id, branch_id, needed_by, priority, direct_purchase) on public.purchase_requisitions to authenticated;
create policy read on public.purchase_requisitions for select to authenticated
  using (private.authorize('purchase.requisition.read', company_id, branch_id, department_id, requested_by) or private.authorize('purchase.requisition.manage', company_id, branch_id, department_id, requested_by)
    or private.authorize('purchase.requisition.approve', company_id, branch_id, department_id, requested_by));
create policy add on public.purchase_requisitions for insert to authenticated with check (private.authorize('purchase.requisition.manage', company_id, branch_id, department_id, auth.uid()));
create policy change on public.purchase_requisitions for update to authenticated
  using (private.authorize('purchase.requisition.manage', company_id, branch_id, department_id, requested_by)) with check (private.authorize('purchase.requisition.manage', company_id, branch_id, department_id, requested_by));

grant select, delete on public.purchase_requisition_lines to authenticated;
grant insert (company_id, requisition_id, sort_order, item_id, description, qty, unit_id, required_by, notes) on public.purchase_requisition_lines to authenticated;
grant update (sort_order, item_id, description, qty, unit_id, required_by, notes) on public.purchase_requisition_lines to authenticated;
create policy read on public.purchase_requisition_lines for select to authenticated using (exists (select 1 from public.purchase_requisitions r where r.id = requisition_id));
create policy add on public.purchase_requisition_lines for insert to authenticated with check (exists (select 1 from public.purchase_requisitions r where r.id = requisition_id and private.authorize('purchase.requisition.manage', r.company_id, r.branch_id, r.department_id, r.requested_by)));
create policy change on public.purchase_requisition_lines for update to authenticated using (exists (select 1 from public.purchase_requisitions r where r.id = requisition_id and private.authorize('purchase.requisition.manage', r.company_id, r.branch_id, r.department_id, r.requested_by))) with check (true);
create policy remove on public.purchase_requisition_lines for delete to authenticated using (exists (select 1 from public.purchase_requisitions r where r.id = requisition_id and private.authorize('purchase.requisition.manage', r.company_id, r.branch_id, r.department_id, r.requested_by)));

grant select on public.rfqs to authenticated;
grant insert (company_id, requisition_id, title, due_date, terms) on public.rfqs to authenticated;
grant update (title, due_date, terms) on public.rfqs to authenticated;
create policy read on public.rfqs for select to authenticated using (private.authorize('purchase.rfq.read', company_id) or private.authorize('purchase.rfq.manage', company_id));
create policy add on public.rfqs for insert to authenticated with check (private.authorize('purchase.rfq.manage', company_id));
create policy change on public.rfqs for update to authenticated using (private.authorize('purchase.rfq.manage', company_id)) with check (private.authorize('purchase.rfq.manage', company_id));

grant select, delete on public.rfq_lines to authenticated;
grant insert (company_id, rfq_id, requisition_line_id, sort_order, item_id, description, qty, unit_id, required_by) on public.rfq_lines to authenticated;
grant update (sort_order, item_id, description, qty, unit_id, required_by) on public.rfq_lines to authenticated;
create policy read on public.rfq_lines for select to authenticated using (exists (select 1 from public.rfqs r where r.id = rfq_id));
create policy add on public.rfq_lines for insert to authenticated with check (private.authorize('purchase.rfq.manage', company_id));
create policy change on public.rfq_lines for update to authenticated using (private.authorize('purchase.rfq.manage', company_id)) with check (private.authorize('purchase.rfq.manage', company_id));
create policy remove on public.rfq_lines for delete to authenticated using (private.authorize('purchase.rfq.manage', company_id));

grant select, delete on public.vendor_quotations to authenticated;
grant insert (company_id, rfq_id, vendor_id) on public.vendor_quotations to authenticated;
grant update (quote_no, quote_date, valid_until, currency_id, exchange_rate, delivery_days, payment_terms, delivery_terms, notes) on public.vendor_quotations to authenticated;
create policy read on public.vendor_quotations for select to authenticated using (private.authorize('purchase.rfq.read', company_id) or private.authorize('purchase.rfq.manage', company_id));
create policy add on public.vendor_quotations for insert to authenticated with check (private.authorize('purchase.rfq.manage', company_id));
create policy change on public.vendor_quotations for update to authenticated using (private.authorize('purchase.rfq.manage', company_id)) with check (private.authorize('purchase.rfq.manage', company_id));
create policy remove on public.vendor_quotations for delete to authenticated using (status = 'invited' and private.authorize('purchase.rfq.manage', company_id));

grant select, delete on public.vendor_quotation_lines to authenticated;
grant insert (company_id, quotation_id, rfq_line_id, qty_offered, unit_price, discount_percent, tax_percent, lead_time_days, remarks) on public.vendor_quotation_lines to authenticated;
grant update (qty_offered, unit_price, discount_percent, tax_percent, lead_time_days, remarks) on public.vendor_quotation_lines to authenticated;
create policy read on public.vendor_quotation_lines for select to authenticated using (private.authorize('purchase.rfq.read', company_id) or private.authorize('purchase.rfq.manage', company_id));
create policy add on public.vendor_quotation_lines for insert to authenticated with check (private.authorize('purchase.rfq.manage', company_id));
create policy change on public.vendor_quotation_lines for update to authenticated using (private.authorize('purchase.rfq.manage', company_id)) with check (private.authorize('purchase.rfq.manage', company_id));
create policy remove on public.vendor_quotation_lines for delete to authenticated using (private.authorize('purchase.rfq.manage', company_id));

create trigger audit after insert or update or delete on public.vendor_quotation_lines for each row execute function private.audit();

-- ------------------------------------------------------------ requisition workflow
create function public.pur_pr_submit(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions; a uuid;
begin
  select * into r from public.purchase_requisitions where id = p_id for update;
  if r.id is null or not private.authorize('purchase.requisition.manage', r.company_id, r.branch_id, r.department_id, r.requested_by) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft can be submitted.'; end if;
  if not exists (select 1 from public.purchase_requisition_lines where requisition_id = r.id) then raise exception 'Add at least one line.'; end if;
  if btrim(r.requirement_type) = '' then raise exception 'Choose the type of requirement.'; end if;
  update public.purchase_requisitions set status = 'pending_approval', submitted_at = now(), submitted_by = auth.uid() where id = r.id;
  perform private.pur_log(r.company_id, 'requisition', r.id, 'Submitted for approval');
  for a in select x from private.approvers(r.company_id, 'purchase.requisition.approve') x where x <> auth.uid() loop
    perform private.notify(a, r.company_id, 'Requisition ' || r.code || ' needs approval', '/purchase/requisitions?id=' || r.id);
  end loop;
end $$;

create function public.pur_pr_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'The decision must be approved or rejected.'; end if;
  if p_decision = 'rejected' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason when rejecting.'; end if;
  select * into r from public.purchase_requisitions where id = p_id for update;
  if r.id is null or not private.authorize('purchase.requisition.approve', r.company_id, r.branch_id, r.department_id, r.requested_by) then raise exception 'You are not allowed to approve.' using errcode = '42501'; end if;
  if r.status <> 'pending_approval' then raise exception 'Only a requisition waiting for approval can be decided.'; end if;
  if r.submitted_by = auth.uid() and exists (select 1 from private.approvers(r.company_id, 'purchase.requisition.approve') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must approve or reject it.' using errcode = '42501';
  end if;
  update public.purchase_requisitions set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = r.id;
  perform private.pur_log(r.company_id, 'requisition', r.id, initcap(p_decision), p_comment);
  perform private.notify(r.submitted_by, r.company_id, initcap(p_decision) || ': requisition ' || r.code, '/purchase/requisitions?id=' || r.id);
end $$;

-- A rejected requisition returns to draft for correction; an approved one that is not yet ordered, or any draft, can be cancelled.
create function public.pur_pr_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions;
begin
  select * into r from public.purchase_requisitions where id = p_id for update;
  if r.id is null or not private.authorize('purchase.requisition.manage', r.company_id, r.branch_id, r.department_id, r.requested_by) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if p_status = 'draft' and r.status = 'rejected' then
    update public.purchase_requisitions set status = 'draft' where id = r.id;
  elsif p_status = 'cancelled' and r.status in ('draft', 'rejected', 'pending_approval', 'approved') then
    if btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
    update public.purchase_requisitions set status = 'cancelled', cancel_reason = p_note where id = r.id;
  elsif p_status = 'closed' and r.status in ('approved', 'partially_ordered', 'ordered') then
    update public.purchase_requisitions set status = 'closed' where id = r.id;
  else raise exception 'A requisition cannot move from % to %.', replace(r.status, '_', ' '), replace(p_status, '_', ' ');
  end if;
  perform private.pur_log(r.company_id, 'requisition', r.id, 'Requisition ' || replace(p_status, '_', ' '), p_note);
end $$;

-- Quantity of each requisition line already on purchase orders is added in p1_d_03 (pur_pr_progress).

-- ------------------------------------------------------------ RFQ workflow
create function public.pur_rfq_from_requisition(p_requisition uuid, p_title text default null, p_due date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.purchase_requisitions; nid uuid;
begin
  select * into r from public.purchase_requisitions where id = p_requisition;
  if r.id is null or not private.authorize('purchase.rfq.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status not in ('approved', 'partially_ordered') then raise exception 'Only an approved requisition can go to RFQ.'; end if;
  insert into public.rfqs (company_id, requisition_id, title, due_date, created_by) values (r.company_id, r.id, coalesce(nullif(btrim(p_title), ''), 'RFQ for ' || r.code), p_due, auth.uid()) returning id into nid;
  insert into public.rfq_lines (company_id, rfq_id, requisition_line_id, sort_order, item_id, description, qty, unit_id, required_by)
  select l.company_id, nid, l.id, l.sort_order, l.item_id, l.description, l.qty, l.unit_id, l.required_by from public.purchase_requisition_lines l where l.requisition_id = r.id;
  perform private.pur_log(r.company_id, 'rfq', nid, 'RFQ created from ' || r.code);
  perform private.pur_log(r.company_id, 'requisition', r.id, 'RFQ raised');
  return nid;
end $$;

create function public.pur_rfq_send(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rfqs;
begin
  select * into r from public.rfqs where id = p_id for update;
  if r.id is null or not private.authorize('purchase.rfq.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft RFQ can be sent.'; end if;
  if not exists (select 1 from public.rfq_lines where rfq_id = r.id) then raise exception 'Add at least one line.'; end if;
  if (select count(*) from public.vendor_quotations where rfq_id = r.id) < 1 then raise exception 'Invite at least one vendor.'; end if;
  update public.rfqs set status = 'sent' where id = r.id;
  perform private.pur_log(r.company_id, 'rfq', r.id, 'RFQ sent to ' || (select count(*) from public.vendor_quotations where rfq_id = r.id) || ' vendors');
end $$;

-- The vendor answered (all lines priced) or declined to quote.
create function public.pur_quote_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare q public.vendor_quotations; rs text;
begin
  select * into q from public.vendor_quotations where id = p_id for update;
  if q.id is null or not private.authorize('purchase.rfq.manage', q.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  select status into rs from public.rfqs where id = q.rfq_id;
  if rs <> 'sent' or q.status not in ('invited', 'received') then raise exception 'This quotation can no longer be changed.'; end if;
  if p_status = 'received' then
    if not exists (select 1 from public.vendor_quotation_lines where quotation_id = q.id) then raise exception 'Enter the prices first.'; end if;
    if q.currency_id is null then raise exception 'Choose the currency of the quotation.'; end if;
    update public.vendor_quotations set status = 'received', received_at = coalesce(received_at, now()) where id = q.id;
  elsif p_status = 'declined' then
    update public.vendor_quotations set status = 'declined', notes = case when btrim(coalesce(p_note, '')) = '' then notes else p_note end where id = q.id;
  else raise exception 'Unknown status.'; end if;
  perform private.pur_log(q.company_id, 'rfq', q.rfq_id, 'Quotation ' || q.code || ' ' || p_status, p_note);
end $$;

-- Comparison: one row per quotation, values in the company currency, lowest complete quotation flagged.
create function public.pur_rfq_comparison(p_rfq uuid)
returns table (quotation_id uuid, vendor_id uuid, status text, lines_quoted bigint, lines_total bigint, subtotal numeric, tax numeric, total numeric, max_lead_days int, delivery_days int, payment_terms text, is_lowest boolean)
language sql stable set search_path = '' as $$
  with n as (select count(*) c from public.rfq_lines where rfq_id = p_rfq),
  t as (
    select q.id, q.vendor_id, q.status, q.delivery_days, q.payment_terms,
      count(l.id) quoted,
      round(coalesce(sum(coalesce(l.qty_offered, rl.qty) * l.unit_price * (1 - l.discount_percent / 100)) * q.exchange_rate, 0), 2) sub,
      round(coalesce(sum(coalesce(l.qty_offered, rl.qty) * l.unit_price * (1 - l.discount_percent / 100) * l.tax_percent / 100) * q.exchange_rate, 0), 2) tx,
      max(l.lead_time_days) lead
    from public.vendor_quotations q
    left join public.vendor_quotation_lines l on l.quotation_id = q.id
    left join public.rfq_lines rl on rl.id = l.rfq_line_id
    where q.rfq_id = p_rfq group by q.id)
  select t.id, t.vendor_id, t.status, t.quoted, n.c, t.sub, t.tx, t.sub + t.tx, t.lead, t.delivery_days, t.payment_terms,
    (t.status in ('received', 'selected') and t.quoted = n.c and t.sub + t.tx = min(case when t.status in ('received', 'selected') and t.quoted = n.c then t.sub + t.tx end) over ())
  from t cross join n
$$;

create function public.pur_rfq_award(p_rfq uuid, p_quotation uuid, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rfqs; q public.vendor_quotations; v public.vendors; cheapest numeric; mine numeric;
begin
  select * into r from public.rfqs where id = p_rfq for update;
  if r.id is null or not private.authorize('purchase.rfq.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'sent' then raise exception 'Only a sent RFQ can be awarded.'; end if;
  select * into q from public.vendor_quotations where id = p_quotation and rfq_id = r.id;
  if q.id is null or q.status <> 'received' then raise exception 'Choose a received quotation of this RFQ.'; end if;
  select * into v from public.vendors where id = q.vendor_id;
  if v.qualification <> 'approved' and btrim(coalesce(p_reason, '')) = '' then raise exception 'This vendor is not approved. Give the reason for choosing it.'; end if;
  select min(total) filter (where lines_quoted = lines_total and status = 'received'), max(total) filter (where quotation_id = q.id) into cheapest, mine from public.pur_rfq_comparison(r.id);
  if mine > cheapest and btrim(coalesce(p_reason, '')) = '' then raise exception 'This is not the lowest complete quotation. Give the reason for choosing it.'; end if;
  update public.vendor_quotations set status = 'selected' where id = q.id;
  update public.vendor_quotations set status = 'rejected' where rfq_id = r.id and id <> q.id and status in ('invited', 'received');
  update public.rfqs set status = 'awarded', selected_quotation_id = q.id, award_reason = coalesce(p_reason, ''), awarded_at = now(), awarded_by = auth.uid() where id = r.id;
  perform private.pur_log(r.company_id, 'rfq', r.id, 'Awarded to ' || v.name, p_reason);
end $$;

create function public.pur_rfq_set_status(p_id uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rfqs;
begin
  select * into r from public.rfqs where id = p_id for update;
  if r.id is null or not private.authorize('purchase.rfq.manage', r.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if p_status not in ('closed', 'cancelled') or r.status not in ('draft', 'sent') then raise exception 'An RFQ cannot move from % to %.', r.status, p_status; end if;
  if btrim(coalesce(p_note, '')) = '' then raise exception 'Say why.'; end if;
  update public.rfqs set status = p_status where id = r.id;
  perform private.pur_log(r.company_id, 'rfq', r.id, 'RFQ ' || p_status, p_note);
end $$;

revoke execute on function public.pur_pr_submit(uuid), public.pur_pr_decide(uuid, text, text), public.pur_pr_set_status(uuid, text, text), public.pur_rfq_from_requisition(uuid, text, date),
  public.pur_rfq_send(uuid), public.pur_quote_set_status(uuid, text, text), public.pur_rfq_comparison(uuid), public.pur_rfq_award(uuid, uuid, text), public.pur_rfq_set_status(uuid, text, text) from public, anon;
grant execute on function public.pur_pr_submit(uuid), public.pur_pr_decide(uuid, text, text), public.pur_pr_set_status(uuid, text, text), public.pur_rfq_from_requisition(uuid, text, date),
  public.pur_rfq_send(uuid), public.pur_quote_set_status(uuid, text, text), public.pur_rfq_comparison(uuid), public.pur_rfq_award(uuid, uuid, text), public.pur_rfq_set_status(uuid, text, text) to authenticated;
commit;
