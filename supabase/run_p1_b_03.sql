-- Department B, B0c to B0e schema (file p1_b_03_leads_enquiries.sql), for a project that already has files p1_b_01 and p1_b_02. Run once.
begin;
-- Department B (Person 1), B0c to B0e schema: leads, enquiries, their product lines, and the activity timeline.
-- Status and conversion links change only through the functions below, which also write the history entry.
-- Scope follows the existing check: company, department (the vertical, including through its parent) or own (the owner).

create function private.is_sales_vertical(p_company uuid, p_department uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.departments v join public.departments b on b.id = v.parent_id
    where v.id = p_department and v.company_id = p_company and b.company_id = p_company and b.code = 'B'
  )
$$;
revoke execute on function private.is_sales_vertical(uuid, uuid) from public, anon;
grant execute on function private.is_sales_vertical(uuid, uuid) to authenticated;

-- ------------------------------------------------------------ leads
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  party_type text not null default 'company' check (party_type in ('company', 'individual')),
  name text not null check (btrim(name) <> ''),
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  country_id uuid references public.countries (id),
  state_id uuid references public.states (id),
  city text not null default '',
  source text not null default '',
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  est_value numeric(14, 2) check (est_value >= 0),
  currency_id uuid references public.currencies (id),
  status text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'converted', 'lost')),
  lost_reason text not null default '',
  customer_id uuid references public.customers (id),
  enquiry_id uuid,
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (status <> 'lost' or btrim(lost_reason) <> ''),
  check (status <> 'converted' or customer_id is not null),
  unique (id, company_id),
  unique (company_id, code),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create index on public.leads (company_id, status);
create index on public.leads (vertical_id);
create index on public.leads (owner_user_id);

-- ------------------------------------------------------------ enquiries
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  customer_id uuid not null references public.customers (id),
  lead_id uuid,
  vertical_id uuid not null,
  owner_user_id uuid references public.user_profiles (id),
  source text not null default '',
  received_on date not null default current_date,
  respond_by date,
  requirements text not null default '',
  status text not null default 'new' check (status in ('new', 'in_review', 'quoted', 'won', 'lost', 'closed')),
  lost_reason text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (respond_by is null or respond_by >= received_on),
  check (status <> 'lost' or btrim(lost_reason) <> ''),
  unique (id, company_id),
  unique (company_id, code),
  foreign key (lead_id, company_id) references public.leads (id, company_id),
  foreign key (vertical_id, company_id) references public.departments (id, company_id)
);
create index on public.enquiries (company_id, status);
create index on public.enquiries (customer_id);
create index on public.enquiries (vertical_id);
create index on public.enquiries (owner_user_id);
alter table public.leads add foreign key (enquiry_id, company_id) references public.enquiries (id, company_id);

-- ------------------------------------------------------------ product lines for a lead or an enquiry
create table public.crm_item_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  lead_id uuid,
  enquiry_id uuid,
  item_id uuid references public.items (id),
  description text not null default '',
  quantity numeric(14, 3) not null default 1 check (quantity > 0),
  unit_id uuid references public.units (id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check ((lead_id is null) <> (enquiry_id is null)),
  check (item_id is not null or btrim(description) <> ''),
  foreign key (lead_id, company_id) references public.leads (id, company_id),
  foreign key (enquiry_id, company_id) references public.enquiries (id, company_id)
);
create index on public.crm_item_lines (lead_id);
create index on public.crm_item_lines (enquiry_id);

-- ------------------------------------------------------------ follow-ups, interactions and the timeline
create table public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  customer_id uuid references public.customers (id),
  lead_id uuid,
  enquiry_id uuid,
  kind text not null check (kind in ('call', 'meeting', 'visit', 'email', 'whatsapp', 'note', 'status')),
  subject text not null check (btrim(subject) <> ''),
  notes text not null default '',
  outcome text not null default '',
  due_at timestamptz,
  done_at timestamptz,
  status text not null default 'planned' check (status in ('planned', 'done', 'cancelled')),
  assigned_user_id uuid references public.user_profiles (id),
  next_action text not null default '',
  remind_before_minutes int check (remind_before_minutes >= 0),
  system_entry boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  check (customer_id is not null or lead_id is not null or enquiry_id is not null),
  check (kind <> 'status' or system_entry),
  foreign key (lead_id, company_id) references public.leads (id, company_id),
  foreign key (enquiry_id, company_id) references public.enquiries (id, company_id)
);
create index on public.crm_activities (company_id, status, due_at);
create index on public.crm_activities (customer_id);
create index on public.crm_activities (lead_id);
create index on public.crm_activities (enquiry_id);
create index on public.crm_activities (assigned_user_id);

-- ------------------------------------------------------------ helpers for the access rules
create function private.crm_parent_vertical(p_lead uuid, p_enquiry uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select vertical_id from public.leads where id = p_lead), (select vertical_id from public.enquiries where id = p_enquiry))
$$;
create function private.crm_parent_owner(p_lead uuid, p_enquiry uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select owner_user_id from public.leads where id = p_lead), (select owner_user_id from public.enquiries where id = p_enquiry))
$$;
revoke execute on function private.crm_parent_vertical(uuid, uuid), private.crm_parent_owner(uuid, uuid) from public, anon;
grant execute on function private.crm_parent_vertical(uuid, uuid), private.crm_parent_owner(uuid, uuid) to authenticated;

-- ------------------------------------------------------------ codes
create function private.on_crm_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code(case when tg_table_name = 'leads' then 'lead:' else 'enquiry:' end || new.company_id,
                                case when tg_table_name = 'leads' then 'LD-' else 'EN-' end, 4);
  return new;
end $$;
revoke execute on function private.on_crm_code() from public;
grant execute on function private.on_crm_code() to authenticated;
create trigger aa_code before insert on public.leads for each row execute function private.on_crm_code();
create trigger aa_code before insert on public.enquiries for each row execute function private.on_crm_code();

-- ------------------------------------------------------------ guards (apply to people working in the app, not to the functions below)
create function private.crm_record_guard() returns trigger
language plpgsql set search_path = '' as $$
declare is_lead boolean := tg_table_name = 'leads';
begin
  if not private.is_sales_vertical(new.company_id, new.vertical_id) then raise exception 'Choose one of the sales verticals.'; end if;
  if tg_op = 'INSERT' and new.owner_user_id is null then new.owner_user_id := auth.uid(); end if;
  if current_user = 'authenticated' then
    if tg_op = 'UPDATE' and is_lead and old.status = 'converted' then
      raise exception 'A converted lead cannot be changed.';
    end if;
    if tg_op = 'UPDATE' and not is_lead and old.status in ('won', 'closed') then
      raise exception 'A won or closed enquiry cannot be changed.';
    end if;
    if (tg_op = 'UPDATE' and (new.owner_user_id is distinct from old.owner_user_id or new.vertical_id <> old.vertical_id))
       or (tg_op = 'INSERT' and new.owner_user_id <> auth.uid()) then
      if not private.authorize('crm.assign', new.company_id) then
        raise exception 'You are not allowed to assign this to another vertical or person.' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.crm_record_guard() from public;
grant execute on function private.crm_record_guard() to authenticated;

create function private.crm_line_guard() returns trigger
language plpgsql set search_path = '' as $$
declare r public.crm_item_lines := case when tg_op = 'DELETE' then old else new end; frozen boolean;
begin
  if current_user = 'authenticated' then
    select case when r.lead_id is not null then (select status = 'converted' from public.leads where id = r.lead_id)
                else (select status in ('won', 'closed') from public.enquiries where id = r.enquiry_id) end into frozen;
    if coalesce(frozen, false) then raise exception 'The products of a converted lead or a won or closed enquiry cannot be changed.'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function private.crm_line_guard() from public;
grant execute on function private.crm_line_guard() to authenticated;

-- A follow-up carries the customer of its lead or enquiry, and records when it was completed.
create function private.crm_activity_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.customer_id is null then
    new.customer_id := coalesce((select customer_id from public.leads where id = new.lead_id), (select customer_id from public.enquiries where id = new.enquiry_id));
  end if;
  if new.status = 'done' and new.done_at is null then new.done_at := now(); end if;
  if new.status <> 'done' and new.status <> 'cancelled' then new.done_at := null; end if;
  if tg_op = 'INSERT' and new.assigned_user_id is null and not new.system_entry then new.assigned_user_id := auth.uid(); end if;
  return new;
end $$;
revoke execute on function private.crm_activity_guard() from public;
grant execute on function private.crm_activity_guard() to authenticated;

create trigger touch before insert or update on public.leads for each row execute function private.touch();
create trigger keep_fixed before update on public.leads for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_guard before insert or update on public.leads for each row execute function private.crm_record_guard();
create trigger touch before insert or update on public.enquiries for each row execute function private.touch();
create trigger keep_fixed before update on public.enquiries for each row execute function private.keep_fixed('company_id', 'code', 'customer_id', 'lead_id');
create trigger zz_guard before insert or update on public.enquiries for each row execute function private.crm_record_guard();
create trigger touch before insert or update on public.crm_item_lines for each row execute function private.touch();
create trigger keep_fixed before update on public.crm_item_lines for each row execute function private.keep_fixed('company_id', 'lead_id', 'enquiry_id');
create trigger zz_guard before insert or update or delete on public.crm_item_lines for each row execute function private.crm_line_guard();
create trigger touch before insert or update on public.crm_activities for each row execute function private.touch();
create trigger keep_fixed before update on public.crm_activities for each row execute function private.keep_fixed('company_id', 'lead_id', 'enquiry_id', 'system_entry');
create trigger zz_guard before insert or update on public.crm_activities for each row execute function private.crm_activity_guard();

-- ------------------------------------------------------------ access
alter table public.leads enable row level security;
alter table public.enquiries enable row level security;
alter table public.crm_item_lines enable row level security;
alter table public.crm_activities enable row level security;
revoke all on public.leads, public.enquiries, public.crm_item_lines, public.crm_activities from anon, authenticated;

grant select on public.leads, public.enquiries to authenticated;
grant insert (company_id, party_type, name, contact_name, phone, email, country_id, state_id, city, source, vertical_id, owner_user_id, est_value, currency_id, notes) on public.leads to authenticated;
grant update (party_type, name, contact_name, phone, email, country_id, state_id, city, source, vertical_id, owner_user_id, est_value, currency_id, notes) on public.leads to authenticated;
grant insert (company_id, customer_id, vertical_id, owner_user_id, source, received_on, respond_by, requirements) on public.enquiries to authenticated;
grant update (vertical_id, owner_user_id, source, received_on, respond_by, requirements) on public.enquiries to authenticated;

create policy read on public.leads for select to authenticated
  using (private.authorize('crm.lead.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.lead.manage', company_id, null, vertical_id, owner_user_id));
create policy add on public.leads for insert to authenticated with check (private.authorize('crm.lead.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.leads for update to authenticated
  using (private.authorize('crm.lead.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.lead.manage', company_id, null, vertical_id, owner_user_id));

create policy read on public.enquiries for select to authenticated
  using (private.authorize('crm.enquiry.read', company_id, null, vertical_id, owner_user_id) or private.authorize('crm.enquiry.manage', company_id, null, vertical_id, owner_user_id));
create policy add on public.enquiries for insert to authenticated with check (private.authorize('crm.enquiry.manage', company_id, null, vertical_id, owner_user_id));
create policy change on public.enquiries for update to authenticated
  using (private.authorize('crm.enquiry.manage', company_id, null, vertical_id, owner_user_id))
  with check (private.authorize('crm.enquiry.manage', company_id, null, vertical_id, owner_user_id));

grant select, delete on public.crm_item_lines to authenticated;
grant insert (company_id, lead_id, enquiry_id, item_id, description, quantity, unit_id) on public.crm_item_lines to authenticated;
grant update (item_id, description, quantity, unit_id) on public.crm_item_lines to authenticated;
create policy read on public.crm_item_lines for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_id) or exists (select 1 from public.enquiries e where e.id = enquiry_id));
create policy add on public.crm_item_lines for insert to authenticated
  with check (private.authorize(case when lead_id is not null then 'crm.lead.manage' else 'crm.enquiry.manage' end, company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), private.crm_parent_owner(lead_id, enquiry_id)));
create policy change on public.crm_item_lines for update to authenticated
  using (private.authorize(case when lead_id is not null then 'crm.lead.manage' else 'crm.enquiry.manage' end, company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), private.crm_parent_owner(lead_id, enquiry_id)))
  with check (private.authorize(case when lead_id is not null then 'crm.lead.manage' else 'crm.enquiry.manage' end, company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), private.crm_parent_owner(lead_id, enquiry_id)));
create policy remove on public.crm_item_lines for delete to authenticated
  using (private.authorize(case when lead_id is not null then 'crm.lead.manage' else 'crm.enquiry.manage' end, company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), private.crm_parent_owner(lead_id, enquiry_id)));

-- Activities: seen by whoever sees the lead, the enquiry or the customer's sales assignment, or who they are assigned to.
-- System entries (status history) are written only by the functions and are never edited.
grant select on public.crm_activities to authenticated;
grant insert (company_id, customer_id, lead_id, enquiry_id, kind, subject, notes, outcome, due_at, status, assigned_user_id, next_action, remind_before_minutes) on public.crm_activities to authenticated;
grant update (kind, subject, notes, outcome, due_at, status, assigned_user_id, next_action, remind_before_minutes) on public.crm_activities to authenticated;
create policy read on public.crm_activities for select to authenticated
  using (assigned_user_id = auth.uid()
    or exists (select 1 from public.leads l where l.id = lead_id)
    or exists (select 1 from public.enquiries e where e.id = enquiry_id)
    or exists (select 1 from public.customer_accounts a where a.customer_id = crm_activities.customer_id and a.company_id = crm_activities.company_id));
create policy add on public.crm_activities for insert to authenticated
  with check (not system_entry and kind <> 'status'
    and private.authorize('crm.activity.manage', company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), coalesce(assigned_user_id, auth.uid())));
create policy change on public.crm_activities for update to authenticated
  using (not system_entry and private.authorize('crm.activity.manage', company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), coalesce(assigned_user_id, created_by)))
  with check (not system_entry and kind <> 'status' and private.authorize('crm.activity.manage', company_id, null, private.crm_parent_vertical(lead_id, enquiry_id), coalesce(assigned_user_id, created_by)));

create trigger audit after insert or update or delete on public.leads for each row execute function private.audit();
create trigger audit after insert or update or delete on public.enquiries for each row execute function private.audit();
create trigger audit after insert or update or delete on public.crm_item_lines for each row execute function private.audit();
create trigger audit after insert or update or delete on public.crm_activities for each row execute function private.audit();

-- ------------------------------------------------------------ history entry written by the functions
create function private.crm_log(p_company uuid, p_customer uuid, p_lead uuid, p_enquiry uuid, p_subject text, p_notes text) returns void
language sql security definer set search_path = '' as $$
  insert into public.crm_activities (company_id, customer_id, lead_id, enquiry_id, kind, subject, notes, status, done_at, system_entry, created_by)
  values (p_company, p_customer, p_lead, p_enquiry, 'status', p_subject, coalesce(p_notes, ''), 'done', now(), true, auth.uid())
$$;
revoke execute on function private.crm_log(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ change a status (lead or enquiry)
create function public.crm_set_status(p_type text, p_id uuid, p_status text, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  l public.leads; e public.enquiries; cur text; company uuid; vertical uuid; owner uuid; cust uuid; label text; code text;
  allowed text[];
begin
  if p_type = 'lead' then
    select * into l from public.leads where id = p_id for update;
    if l.id is null then raise exception 'This lead was not found.'; end if;
    cur := l.status; company := l.company_id; vertical := l.vertical_id; owner := l.owner_user_id; cust := l.customer_id; label := l.name; code := l.code;
    if not private.authorize('crm.lead.manage', company, null, vertical, owner) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    allowed := case cur when 'new' then array['contacted', 'qualified', 'lost'] when 'contacted' then array['qualified', 'lost', 'new']
                        when 'qualified' then array['contacted', 'lost'] when 'lost' then array['new'] else array[]::text[] end;
    if p_status = 'converted' then raise exception 'Use Convert to turn a lead into a customer.'; end if;
  elsif p_type = 'enquiry' then
    select * into e from public.enquiries where id = p_id for update;
    if e.id is null then raise exception 'This enquiry was not found.'; end if;
    cur := e.status; company := e.company_id; vertical := e.vertical_id; owner := e.owner_user_id; cust := e.customer_id; label := ''; code := e.code;
    if not private.authorize('crm.enquiry.manage', company, null, vertical, owner) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    allowed := case cur when 'new' then array['in_review', 'lost', 'closed'] when 'in_review' then array['new', 'lost', 'closed']
                        when 'quoted' then array['in_review', 'lost', 'closed'] when 'won' then array['closed']
                        else array['in_review'] end;
    if p_status in ('quoted', 'won') then raise exception 'Quoted and won are set when the quotation and order are made.'; end if;
  else
    raise exception 'Unknown record type.';
  end if;
  if not (p_status = any (allowed)) then raise exception 'A % cannot move from % to %.', p_type, replace(cur, '_', ' '), replace(p_status, '_', ' '); end if;
  if p_status = 'lost' and btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why it was lost.'; end if;

  if p_type = 'lead' then
    update public.leads set status = p_status, lost_reason = case when p_status = 'lost' then btrim(p_reason) else '' end where id = p_id;
  else
    update public.enquiries set status = p_status, lost_reason = case when p_status = 'lost' then btrim(p_reason) else '' end where id = p_id;
  end if;
  perform private.crm_log(company, cust, case when p_type = 'lead' then p_id end, case when p_type = 'enquiry' then p_id end,
    'Status: ' || replace(cur, '_', ' ') || ' to ' || replace(p_status, '_', ' '), p_reason);
  perform private.notify(owner, company, code || ' ' || label || ': ' || replace(p_status, '_', ' '), case when p_type = 'lead' then '/sales/leads?id=' else '/sales/enquiries?id=' end || p_id);
end $$;
revoke execute on function public.crm_set_status(text, uuid, text, text) from public, anon;
grant execute on function public.crm_set_status(text, uuid, text, text) to authenticated;

-- ------------------------------------------------------------ convert a lead into a customer, and optionally an enquiry
create function public.crm_lead_convert(p_lead uuid, p_customer uuid default null, p_create_enquiry boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leads; cust uuid := p_customer; enq uuid; first_account boolean;
begin
  select * into l from public.leads where id = p_lead for update;
  if l.id is null then raise exception 'This lead was not found.'; end if;
  if not private.authorize('crm.lead.manage', l.company_id, null, l.vertical_id, l.owner_user_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if l.status in ('converted', 'lost') then raise exception 'Only an open lead can be converted.'; end if;
  if p_create_enquiry and not private.authorize('crm.enquiry.manage', l.company_id, null, l.vertical_id, l.owner_user_id) then raise exception 'You are not allowed to add enquiries.' using errcode = '42501'; end if;

  if cust is null then
    if not private.has_anywhere('crm.customer.manage') then raise exception 'You are not allowed to add customers.' using errcode = '42501'; end if;
    begin
      insert into public.customers (name, party_type, email, phone, country_id, state_id, city)
      values (l.name, l.party_type, l.email, l.phone, l.country_id, l.state_id, l.city) returning id into cust;
    exception when unique_violation then
      raise exception 'A customer with this name and city, or the same tax number, already exists. Choose that customer instead.';
    end;
    if btrim(l.contact_name) <> '' then
      insert into public.customer_contacts (customer_id, name, email, phone, is_primary) values (cust, l.contact_name, l.email, l.phone, true);
    end if;
  elsif not exists (select 1 from public.customers where id = cust and status <> 'archived') then
    raise exception 'That customer was not found.';
  end if;

  select not exists (select 1 from public.customer_accounts where company_id = l.company_id and customer_id = cust and is_primary) into first_account;
  insert into public.customer_accounts (company_id, customer_id, vertical_id, owner_user_id, status, is_primary, started_on)
  values (l.company_id, cust, l.vertical_id, l.owner_user_id, 'prospect', first_account, current_date)
  on conflict (company_id, customer_id, vertical_id) do nothing;

  if p_create_enquiry then
    insert into public.enquiries (company_id, customer_id, lead_id, vertical_id, owner_user_id, source, requirements)
    values (l.company_id, cust, l.id, l.vertical_id, l.owner_user_id, l.source, l.notes) returning id into enq;
    insert into public.crm_item_lines (company_id, enquiry_id, item_id, description, quantity, unit_id)
    select company_id, enq, item_id, description, quantity, unit_id from public.crm_item_lines where lead_id = l.id;
  end if;

  update public.leads set status = 'converted', customer_id = cust, enquiry_id = enq where id = l.id;
  perform private.crm_log(l.company_id, cust, l.id, enq, 'Converted to a customer' || case when enq is not null then ' and an enquiry' else '' end, '');
  return jsonb_build_object('customer_id', cust, 'enquiry_id', enq);
end $$;
revoke execute on function public.crm_lead_convert(uuid, uuid, boolean) from public, anon;
grant execute on function public.crm_lead_convert(uuid, uuid, boolean) to authenticated;
commit;
