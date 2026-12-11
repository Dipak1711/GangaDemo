-- Department G, G03 (file p2_g_03_onboarding_exit.sql), after run_p2_g_02.sql. Run once, in order.
begin;
-- Department G (Person 2), G3: onboarding and exit.
--   p2_g_07_checklist_items  joining formalities, document verification, induction, asset and access hand-over, exit clearance
--   p2_g_08_separations      resignations and other exits; completing one updates the employee everywhere
-- Each checklist item names the department that acts on it (owner_dept: G HR, H Assets, I IT, E Finance). Those departments
-- pick up their items when they are built; nothing of theirs is created or assumed here.
-- Reuses: employees (status, exit date; leaving also ends ERP access through the existing on_exit trigger), employee_assignments, notifications.

-- ------------------------------------------------------------ p2_g_07_checklist_items
create table public.p2_g_07_checklist_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  kind text not null check (kind in ('onboarding', 'exit')),
  separation_id uuid,
  seq int not null default 100,
  item text not null check (btrim(item) <> ''),
  category text not null default 'other' check (category in ('document', 'verification', 'induction', 'assignment', 'asset', 'it_access', 'finance', 'clearance', 'other')),
  owner_dept text not null default 'G' check (owner_dept ~ '^[A-K]$'),
  status text not null default 'pending' check (status in ('pending', 'done', 'not_applicable')),
  due_on date,
  done_by uuid,
  done_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_07_checklist_items (employee_id, kind);
create index on public.p2_g_07_checklist_items (company_id, owner_dept, status);

-- ------------------------------------------------------------ p2_g_08_separations
create table public.p2_g_08_separations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  employee_id uuid not null,
  kind text not null default 'resignation' check (kind in ('resignation', 'termination', 'retirement', 'contract_end', 'absconding')),
  notice_date date not null default current_date,
  last_working_day date,
  reason text not null default '',
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected', 'withdrawn', 'completed')),
  exit_interview text not null default '',
  settlement_note text not null default '',
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  check (last_working_day is null or last_working_day >= notice_date)
);
create unique index on public.p2_g_08_separations (company_id, code);
create unique index p2_g_08_one_open_exit on public.p2_g_08_separations (employee_id) where status in ('submitted', 'accepted');
alter table public.p2_g_07_checklist_items add foreign key (separation_id, company_id) references public.p2_g_08_separations (id, company_id);

-- ------------------------------------------------------------ triggers
create function private.p2_g_checklist_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status = 'pending' then new.done_by := null; new.done_at := null;
    else new.done_by := auth.uid(); new.done_at := now(); end if;
  end if;
  return new;
end $$;

-- Number, and a check that the person has not already left (runs with rights to read the employee).
create function private.p2_g_separation_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := private.next_code('hr-sep:' || new.company_id, 'SEP-', 4);
  if exists (select 1 from public.employees where id = new.employee_id and status = 'exited') then raise exception 'This employee has already left.'; end if;
  return new;
end $$;

-- Runs as the caller, so it can tell a person's own change from one made inside the exit actions.
create function private.p2_g_separation_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'submitted'; new.decided_by := null; new.decided_at := null; new.completed_at := null;
    -- An employee may resign; any other kind of exit is entered by HR.
    if new.kind <> 'resignation' and not private.authorize_employee('hr.lifecycle.manage', new.employee_id) then
      raise exception 'Only HR can record this kind of exit.';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status or new.decided_by is distinct from old.decided_by or new.completed_at is distinct from old.completed_at then
    raise exception 'Use the exit actions to change the status.';
  end if;
  if old.status in ('rejected', 'withdrawn', 'completed') then raise exception 'This exit is closed.'; end if;
  return new;
end $$;

create function private.p2_g_on_separation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.p2_g_notify_manager(new.employee_id, 'Exit ' || new.code || ' (' || replace(new.kind, '_', ' ') || ') submitted', '/hr/lifecycle/exits?id=' || new.id);
  return new;
end $$;
revoke execute on function private.p2_g_checklist_touch(), private.p2_g_separation_code(), private.p2_g_separation_guard(), private.p2_g_on_separation() from public;

create trigger touch before insert or update on public.p2_g_07_checklist_items for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_07_checklist_items for each row execute function private.keep_fixed('company_id', 'employee_id', 'kind', 'separation_id');
create trigger zz_done before insert or update on public.p2_g_07_checklist_items for each row execute function private.p2_g_checklist_touch();
create trigger touch before insert or update on public.p2_g_08_separations for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_08_separations for each row execute function private.keep_fixed('company_id', 'code', 'employee_id');
create trigger za_fill before insert on public.p2_g_08_separations for each row execute function private.p2_g_fill_me();
create trigger zz_code before insert on public.p2_g_08_separations for each row execute function private.p2_g_separation_code();
create trigger zz_guard before insert or update on public.p2_g_08_separations for each row execute function private.p2_g_separation_guard();
create trigger zz_after after insert on public.p2_g_08_separations for each row execute function private.p2_g_on_separation();
create trigger audit after insert or update or delete on public.p2_g_08_separations for each row execute function private.audit();

-- ------------------------------------------------------------ row level security
alter table public.p2_g_07_checklist_items enable row level security;
revoke all on public.p2_g_07_checklist_items from anon, authenticated;
grant select, delete on public.p2_g_07_checklist_items to authenticated;
grant insert (company_id, employee_id, kind, separation_id, seq, item, category, owner_dept, status, due_on, note) on public.p2_g_07_checklist_items to authenticated;
grant update (seq, item, category, owner_dept, status, due_on, note) on public.p2_g_07_checklist_items to authenticated;
create policy read on public.p2_g_07_checklist_items for select to authenticated using (private.p2_g_sees('employee.read', employee_id));
create policy add on public.p2_g_07_checklist_items for insert to authenticated with check (private.authorize_employee('hr.lifecycle.manage', employee_id));
create policy change on public.p2_g_07_checklist_items for update to authenticated
  using (private.authorize_employee('hr.lifecycle.manage', employee_id)) with check (private.authorize_employee('hr.lifecycle.manage', employee_id));
create policy remove on public.p2_g_07_checklist_items for delete to authenticated using (status = 'pending' and private.authorize_employee('hr.lifecycle.manage', employee_id));

alter table public.p2_g_08_separations enable row level security;
revoke all on public.p2_g_08_separations from anon, authenticated;
grant select on public.p2_g_08_separations to authenticated;
grant insert (company_id, employee_id, kind, notice_date, last_working_day, reason, exit_interview, settlement_note) on public.p2_g_08_separations to authenticated;
grant update (kind, notice_date, last_working_day, reason, exit_interview, settlement_note) on public.p2_g_08_separations to authenticated;
-- Exit reasons are sensitive: HR, the employee and their manager.
create policy read on public.p2_g_08_separations for select to authenticated using (private.p2_g_sees('hr.lifecycle.manage', employee_id));
create policy add on public.p2_g_08_separations for insert to authenticated
  with check (private.authorize_employee('hr.lifecycle.manage', employee_id) or private.owns(employee_id));
create policy change on public.p2_g_08_separations for update to authenticated
  using (private.authorize_employee('hr.lifecycle.manage', employee_id) or (status = 'submitted' and private.owns(employee_id)))
  with check (private.authorize_employee('hr.lifecycle.manage', employee_id) or private.owns(employee_id));

-- ------------------------------------------------------------ standard checklists
-- Adds the standard items once per employee and kind (per exit for exit checklists). Returns how many were added.
create function private.p2_g_checklist_seed(p_employee uuid, p_kind text, p_separation uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_company uuid; n int;
begin
  select company_id into v_company from public.employees where id = p_employee;
  if p_kind not in ('onboarding', 'exit') then raise exception 'Unknown checklist.'; end if;
  if exists (select 1 from public.p2_g_07_checklist_items where employee_id = p_employee and kind = p_kind and separation_id is not distinct from p_separation) then return 0; end if;
  insert into public.p2_g_07_checklist_items (company_id, employee_id, kind, separation_id, seq, item, category, owner_dept)
  select v_company, p_employee, p_kind, p_separation, t.seq, t.item, t.category, t.dept
  from (values
    ('onboarding', 10, 'Offer / appointment letter signed and filed', 'document', 'G'),
    ('onboarding', 20, 'Identity proof verified (Aadhar, PAN)', 'verification', 'G'),
    ('onboarding', 30, 'Address proof verified', 'verification', 'G'),
    ('onboarding', 40, 'Educational and experience certificates verified', 'verification', 'G'),
    ('onboarding', 50, 'Bank details and salary structure recorded', 'finance', 'G'),
    ('onboarding', 60, 'Emergency contact recorded', 'document', 'G'),
    ('onboarding', 70, 'Department, designation and reporting manager assigned', 'assignment', 'G'),
    ('onboarding', 80, 'Shift assigned', 'assignment', 'G'),
    ('onboarding', 90, 'Company assets issued (ID card, tools, laptop, uniform)', 'asset', 'H'),
    ('onboarding', 100, 'ERP login and email created', 'it_access', 'I'),
    ('onboarding', 110, 'Induction and safety training completed', 'induction', 'G'),
    ('onboarding', 120, 'HR policies and handbook acknowledged', 'induction', 'G'),
    ('exit', 10, 'Resignation / exit letter filed', 'document', 'G'),
    ('exit', 20, 'Work handed over to reporting manager', 'clearance', 'G'),
    ('exit', 30, 'Company assets returned', 'asset', 'H'),
    ('exit', 40, 'ERP login and email access removed', 'it_access', 'I'),
    ('exit', 50, 'Advances, loans and dues cleared', 'finance', 'E'),
    ('exit', 60, 'Exit interview done', 'clearance', 'G'),
    ('exit', 70, 'Final attendance and leave settled for payroll', 'finance', 'G'),
    ('exit', 80, 'Relieving and experience letters issued', 'document', 'G')
  ) as t (kind, seq, item, category, dept)
  where t.kind = p_kind;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function private.p2_g_checklist_seed(uuid, text, uuid) from public;

create function public.p2_g_checklist_start(p_employee uuid, p_kind text, p_separation uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not private.authorize_employee('hr.lifecycle.manage', p_employee) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  return private.p2_g_checklist_seed(p_employee, p_kind, p_separation);
end $$;
revoke execute on function public.p2_g_checklist_start(uuid, text, uuid) from public, anon;
grant execute on function public.p2_g_checklist_start(uuid, text, uuid) to authenticated;

-- ------------------------------------------------------------ exit actions
-- accepted, rejected, withdrawn, completed. Completing marks the employee as left, closes their post and shift, and ends their ERP access.
create function public.p2_g_separation_set(p_id uuid, p_status text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare s public.p2_g_08_separations; hr boolean; open_items int;
begin
  select * into s from public.p2_g_08_separations where id = p_id for update;
  if s.id is null then raise exception 'Exit not found.'; end if;
  hr := private.authorize_employee('hr.lifecycle.manage', s.employee_id);
  if p_status = 'withdrawn' then
    if not (hr or private.owns(s.employee_id)) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
    if s.status not in ('submitted', 'accepted') then raise exception 'Only an open exit can be withdrawn.'; end if;
    update public.p2_g_07_checklist_items set status = 'not_applicable' where separation_id = s.id and status = 'pending';
  elsif not hr then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  elsif p_status = 'accepted' then
    if s.status <> 'submitted' then raise exception 'Only a submitted exit can be accepted.'; end if;
    if s.last_working_day is null then raise exception 'Enter the last working day first.'; end if;
    perform private.p2_g_checklist_seed(s.employee_id, 'exit', s.id);
  elsif p_status = 'rejected' then
    if s.status <> 'submitted' then raise exception 'Only a submitted exit can be rejected.'; end if;
    if btrim(coalesce(p_comment, '')) = '' then raise exception 'Give a reason for rejecting.'; end if;
  elsif p_status = 'completed' then
    if s.status <> 'accepted' then raise exception 'Accept the exit and finish the exit checklist first.'; end if;
    if s.last_working_day > current_date then raise exception 'The exit can be completed on or after the last working day (%).', s.last_working_day; end if;
    select count(*) into open_items from public.p2_g_07_checklist_items where separation_id = s.id and status = 'pending';
    if open_items > 0 then raise exception '% exit checklist item(s) are still pending.', open_items; end if;
    update public.employee_assignments set effective_to = greatest(effective_from, s.last_working_day)
      where employee_id = s.employee_id and effective_to is null;
    update public.p2_g_10_shift_assignments set effective_to = greatest(effective_from, s.last_working_day)
      where employee_id = s.employee_id and status = 'approved' and (effective_to is null or effective_to > s.last_working_day);
    update public.employees set status = 'exited', exit_date = s.last_working_day where id = s.employee_id;
    insert into public.p2_g_01_employee_profiles (employee_id, company_id, hr_status)
    values (s.employee_id, s.company_id, case when s.kind in ('termination', 'absconding') then 'terminated' else 'resigned' end)
    on conflict (employee_id) do update set hr_status = excluded.hr_status;
  else
    raise exception 'Unknown action.';
  end if;
  update public.p2_g_08_separations
  set status = p_status, decided_by = case when p_status in ('accepted', 'rejected') then auth.uid() else decided_by end,
      decided_at = case when p_status in ('accepted', 'rejected') then now() else decided_at end,
      decision_comment = case when p_status in ('accepted', 'rejected') then coalesce(p_comment, '') else decision_comment end,
      completed_at = case when p_status = 'completed' then now() else completed_at end
  where id = s.id;
  if p_status <> 'withdrawn' or not private.owns(s.employee_id) then
    perform private.p2_g_notify_employee(s.employee_id, 'Your exit ' || s.code || ' is ' || p_status, '/hr/my/profile');
  end if;
end $$;
revoke execute on function public.p2_g_separation_set(uuid, text, text) from public, anon;
grant execute on function public.p2_g_separation_set(uuid, text, text) to authenticated;

commit;
