-- Department G, G07 (file p2_g_07_training_performance.sql), after run_p2_g_06.sql. Run once, in order.
begin;
-- Department G (Person 2), G9 and G10: training and development, performance and appraisal.
--   p2_g_22_training_programs     training requirements (proposed) and programmes (planned, ongoing, completed)
--   p2_g_23_training_participants who is assigned, attendance, completion, score and certificate
--   p2_g_24_employee_skills       skills, qualifications, certifications and licences; completed training adds its skill
--   p2_g_25_appraisal_cycles      appraisal periods
--   p2_g_26_appraisals            goals, self review, manager feedback, final rating and approval (confidential)
-- Department C uses the skills of production staff through p2_g_production_workforce (file p2_g_08).
-- Department A's mgmt_perf_reviews are department reviews, so employee appraisals are kept here and nothing is duplicated.
-- Reuses: employees, employee_assignments (reviewer = reporting manager), departments, documents (certificates).

-- ------------------------------------------------------------ p2_g_22_training_programs
create table public.p2_g_22_training_programs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  title text not null check (btrim(title) <> ''),
  category text not null default 'technical' check (category in ('induction', 'safety', 'technical', 'quality', 'production', 'soft_skills', 'compliance', 'other')),
  status text not null default 'planned' check (status in ('proposed', 'planned', 'ongoing', 'completed', 'cancelled')),
  department_id uuid,
  skill text not null default '',
  trainer text not null default '',
  provider text not null default '',
  mode text not null default 'internal' check (mode in ('internal', 'external', 'online')),
  venue text not null default '',
  starts_on date,
  ends_on date,
  hours numeric check (hours > 0 and hours <= 1000),
  need text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index on public.p2_g_22_training_programs (company_id, code);

-- ------------------------------------------------------------ p2_g_23_training_participants
create table public.p2_g_23_training_participants (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  program_id uuid not null,
  employee_id uuid not null,
  status text not null default 'assigned' check (status in ('assigned', 'attended', 'absent', 'completed', 'failed', 'cancelled')),
  score numeric check (score between 0 and 100),
  completed_on date,
  certificate_document_id uuid references public.documents (id),
  feedback text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (program_id, employee_id),
  foreign key (program_id, company_id) references public.p2_g_22_training_programs (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create index on public.p2_g_23_training_participants (employee_id);

-- ------------------------------------------------------------ p2_g_24_employee_skills
create table public.p2_g_24_employee_skills (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  name text not null check (btrim(name) <> ''),
  kind text not null default 'skill' check (kind in ('skill', 'qualification', 'certification', 'licence')),
  level text not null default 'intermediate' check (level in ('basic', 'intermediate', 'advanced', 'expert')),
  institution text not null default '',
  acquired_on date,
  valid_until date,
  verified boolean not null default false,
  program_id uuid,
  document_id uuid references public.documents (id),
  note text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (program_id, company_id) references public.p2_g_22_training_programs (id, company_id),
  check (valid_until is null or acquired_on is null or valid_until >= acquired_on)
);
create unique index p2_g_24_one_skill_name on public.p2_g_24_employee_skills (employee_id, kind, lower(name));

-- ------------------------------------------------------------ p2_g_25_appraisal_cycles
create table public.p2_g_25_appraisal_cycles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  name text not null check (btrim(name) <> ''),
  period_from date not null,
  period_to date not null,
  due_on date,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  check (period_to >= period_from)
);

-- ------------------------------------------------------------ p2_g_26_appraisals
create table public.p2_g_26_appraisals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  cycle_id uuid not null,
  employee_id uuid not null,
  reviewer_id uuid,
  goals text not null default '',
  achievements text not null default '',
  self_rating int check (self_rating between 1 and 5),
  self_comments text not null default '',
  manager_rating int check (manager_rating between 1 and 5),
  manager_feedback text not null default '',
  final_rating int check (final_rating between 1 and 5),
  hr_comment text not null default '',
  status text not null default 'self_review' check (status in ('self_review', 'manager_review', 'submitted', 'approved')),
  self_submitted_at timestamptz, manager_submitted_at timestamptz,
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (cycle_id, employee_id),
  foreign key (cycle_id, company_id) references public.p2_g_25_appraisal_cycles (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id),
  foreign key (reviewer_id, company_id) references public.employees (id, company_id),
  check (reviewer_id is distinct from employee_id)
);
create index on public.p2_g_26_appraisals (employee_id);
create index on public.p2_g_26_appraisals (reviewer_id);

-- ------------------------------------------------------------ triggers
create function private.p2_g_training_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.code := private.next_code('hr-trn:' || new.company_id, 'TRN-', 4); return new; end $$;

-- Anyone in the company may propose a training need; only HR plans and runs programmes.
create function private.p2_g_training_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and tg_op = 'INSERT' and not private.authorize('hr.training.manage', new.company_id) then
    new.status := 'proposed';
    if btrim(new.need) = '' then raise exception 'Describe the training need.'; end if;
  end if;
  return new;
end $$;

-- Completing a programme adds its skill to the participant (verified, linked to the programme).
create function private.p2_g_on_participant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.p2_g_22_training_programs;
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status <> 'completed') then
    if new.completed_on is null then update public.p2_g_23_training_participants set completed_on = current_date where id = new.id; end if;
    select * into p from public.p2_g_22_training_programs where id = new.program_id;
    if btrim(p.skill) <> '' then
      insert into public.p2_g_24_employee_skills (company_id, employee_id, name, kind, level, acquired_on, verified, program_id, document_id, note)
      values (new.company_id, new.employee_id, btrim(p.skill), 'skill', 'basic', coalesce(new.completed_on, current_date), true, p.id, new.certificate_document_id, 'From training ' || p.code)
      on conflict do nothing;
    end if;
  end if;
  if tg_op = 'INSERT' then
    perform private.p2_g_notify_employee(new.employee_id, 'You are assigned to training ' || (select title from public.p2_g_22_training_programs where id = new.program_id), '/hr/my/training');
  end if;
  return new;
end $$;

-- A skill an employee adds about themself waits for HR to verify it.
create function private.p2_g_skill_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not private.authorize_employee('hr.training.manage', new.employee_id) then
    if tg_op = 'INSERT' then new.verified := false; new.program_id := null;
    elsif new.verified is distinct from old.verified or old.verified then raise exception 'HR has verified this entry; ask HR to change it.'; end if;
  end if;
  return new;
end $$;

-- Who changes what in an appraisal: the employee their self review, the reviewer their feedback, HR the goals, reviewer and comment.
create function private.p2_g_appraisal_guard() returns trigger
language plpgsql set search_path = '' as $$
declare hr boolean; me_emp boolean; me_rev boolean;
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then raise exception 'Appraisals are created by starting the cycle.'; end if;
  if (new.status, new.decided_by, new.self_submitted_at, new.manager_submitted_at) is distinct from (old.status, old.decided_by, old.self_submitted_at, old.manager_submitted_at) then
    raise exception 'Use the appraisal actions to move it on.';
  end if;
  if old.status = 'approved' then raise exception 'This appraisal is approved and closed.'; end if;
  hr := private.authorize_employee('hr.appraisal.manage', new.employee_id);
  me_emp := private.owns(new.employee_id);
  me_rev := private.owns(new.reviewer_id);
  if (new.achievements, new.self_rating, new.self_comments) is distinct from (old.achievements, old.self_rating, old.self_comments)
     and not (me_emp and old.status = 'self_review') then
    raise exception 'Only the employee writes the self review, while it is open.';
  end if;
  if (new.manager_rating, new.manager_feedback, new.final_rating) is distinct from (old.manager_rating, old.manager_feedback, old.final_rating)
     and not (me_rev and old.status = 'manager_review') then
    raise exception 'Only the reviewer gives feedback and ratings, during manager review.';
  end if;
  if (new.reviewer_id, new.hr_comment) is distinct from (old.reviewer_id, old.hr_comment) and not hr then
    raise exception 'Only HR changes the reviewer or HR comment.';
  end if;
  if new.goals is distinct from old.goals and not (hr or (me_rev and old.status in ('self_review', 'manager_review'))) then
    raise exception 'Goals are set by HR or the reviewer.';
  end if;
  return new;
end $$;
revoke execute on function private.p2_g_training_code(), private.p2_g_training_guard(), private.p2_g_on_participant(), private.p2_g_skill_guard(), private.p2_g_appraisal_guard() from public;

create trigger touch before insert or update on public.p2_g_22_training_programs for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_22_training_programs for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.p2_g_22_training_programs for each row execute function private.p2_g_training_code();
create trigger zz_guard before insert on public.p2_g_22_training_programs for each row execute function private.p2_g_training_guard();
create trigger touch before insert or update on public.p2_g_23_training_participants for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_23_training_participants for each row execute function private.keep_fixed('company_id', 'program_id', 'employee_id');
create trigger zz_after after insert or update of status on public.p2_g_23_training_participants for each row execute function private.p2_g_on_participant();
create trigger touch before insert or update on public.p2_g_24_employee_skills for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_24_employee_skills for each row execute function private.keep_fixed('company_id', 'employee_id');
create trigger za_fill before insert on public.p2_g_24_employee_skills for each row execute function private.p2_g_fill_me();
create trigger zz_guard before insert or update on public.p2_g_24_employee_skills for each row execute function private.p2_g_skill_guard();
create trigger touch before insert or update on public.p2_g_25_appraisal_cycles for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_25_appraisal_cycles for each row execute function private.keep_fixed('company_id');
create trigger touch before insert or update on public.p2_g_26_appraisals for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_26_appraisals for each row execute function private.keep_fixed('company_id', 'cycle_id', 'employee_id');
create trigger zz_guard before insert or update on public.p2_g_26_appraisals for each row execute function private.p2_g_appraisal_guard();

-- ------------------------------------------------------------ row level security
alter table public.p2_g_22_training_programs enable row level security;
revoke all on public.p2_g_22_training_programs from anon, authenticated;
grant select on public.p2_g_22_training_programs to authenticated;
grant insert (company_id, title, category, status, department_id, skill, trainer, provider, mode, venue, starts_on, ends_on, hours, need) on public.p2_g_22_training_programs to authenticated;
grant update (title, category, status, department_id, skill, trainer, provider, mode, venue, starts_on, ends_on, hours, need) on public.p2_g_22_training_programs to authenticated;
create policy read on public.p2_g_22_training_programs for select to authenticated using (private.is_member(company_id));
create policy add on public.p2_g_22_training_programs for insert to authenticated with check (private.is_member(company_id));
create policy change on public.p2_g_22_training_programs for update to authenticated using (private.authorize('hr.training.manage', company_id)) with check (private.authorize('hr.training.manage', company_id));

alter table public.p2_g_23_training_participants enable row level security;
revoke all on public.p2_g_23_training_participants from anon, authenticated;
grant select, delete on public.p2_g_23_training_participants to authenticated;
grant insert (company_id, program_id, employee_id, status, score, completed_on, certificate_document_id, feedback) on public.p2_g_23_training_participants to authenticated;
grant update (status, score, completed_on, certificate_document_id, feedback) on public.p2_g_23_training_participants to authenticated;
create policy read on public.p2_g_23_training_participants for select to authenticated using (private.p2_g_sees('hr.training.read', employee_id));
create policy add on public.p2_g_23_training_participants for insert to authenticated with check (private.authorize_employee('hr.training.manage', employee_id));
create policy change on public.p2_g_23_training_participants for update to authenticated
  using (private.authorize_employee('hr.training.manage', employee_id)) with check (private.authorize_employee('hr.training.manage', employee_id));
create policy remove on public.p2_g_23_training_participants for delete to authenticated using (status = 'assigned' and private.authorize_employee('hr.training.manage', employee_id));

alter table public.p2_g_24_employee_skills enable row level security;
revoke all on public.p2_g_24_employee_skills from anon, authenticated;
grant select, delete on public.p2_g_24_employee_skills to authenticated;
grant insert (company_id, employee_id, name, kind, level, institution, acquired_on, valid_until, verified, document_id, note) on public.p2_g_24_employee_skills to authenticated;
grant update (name, kind, level, institution, acquired_on, valid_until, verified, document_id, note) on public.p2_g_24_employee_skills to authenticated;
create policy read on public.p2_g_24_employee_skills for select to authenticated using (private.p2_g_sees('hr.training.read', employee_id) or private.authorize_employee('employee.read', employee_id));
create policy add on public.p2_g_24_employee_skills for insert to authenticated with check (private.authorize_employee('hr.training.manage', employee_id) or private.owns(employee_id));
create policy change on public.p2_g_24_employee_skills for update to authenticated
  using (private.authorize_employee('hr.training.manage', employee_id) or (private.owns(employee_id) and not verified))
  with check (private.authorize_employee('hr.training.manage', employee_id) or private.owns(employee_id));
create policy remove on public.p2_g_24_employee_skills for delete to authenticated
  using (private.authorize_employee('hr.training.manage', employee_id) or (private.owns(employee_id) and not verified));

alter table public.p2_g_25_appraisal_cycles enable row level security;
revoke all on public.p2_g_25_appraisal_cycles from anon, authenticated;
grant select on public.p2_g_25_appraisal_cycles to authenticated;
grant insert (company_id, name, period_from, period_to, due_on, status) on public.p2_g_25_appraisal_cycles to authenticated;
grant update (name, period_from, period_to, due_on, status) on public.p2_g_25_appraisal_cycles to authenticated;
create policy read on public.p2_g_25_appraisal_cycles for select to authenticated using (private.is_member(company_id));
create policy add on public.p2_g_25_appraisal_cycles for insert to authenticated with check (private.authorize('hr.appraisal.manage', company_id));
create policy change on public.p2_g_25_appraisal_cycles for update to authenticated using (private.authorize('hr.appraisal.manage', company_id)) with check (private.authorize('hr.appraisal.manage', company_id));

alter table public.p2_g_26_appraisals enable row level security;
revoke all on public.p2_g_26_appraisals from anon, authenticated;
grant select on public.p2_g_26_appraisals to authenticated;
grant update (reviewer_id, goals, achievements, self_rating, self_comments, manager_rating, manager_feedback, final_rating, hr_comment) on public.p2_g_26_appraisals to authenticated;
-- Confidential: appraisal permission, the employee and their reviewer.
create policy read on public.p2_g_26_appraisals for select to authenticated
  using (private.authorize_employee('hr.appraisal.read', employee_id) or private.owns(employee_id) or private.owns(reviewer_id));
create policy change on public.p2_g_26_appraisals for update to authenticated
  using (private.authorize_employee('hr.appraisal.manage', employee_id) or private.owns(employee_id) or private.owns(reviewer_id))
  with check (private.authorize_employee('hr.appraisal.manage', employee_id) or private.owns(employee_id) or private.owns(reviewer_id));

-- ------------------------------------------------------------ appraisal actions
-- Opens the cycle: one appraisal per current employee, reviewed by their reporting manager. Safe to run again for new joiners.
create function public.p2_g_appraisal_start(p_cycle uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.p2_g_25_appraisal_cycles; n int;
begin
  select * into c from public.p2_g_25_appraisal_cycles where id = p_cycle for update;
  if c.id is null or not private.authorize('hr.appraisal.manage', c.company_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if c.status = 'closed' then raise exception 'This cycle is closed.'; end if;
  insert into public.p2_g_26_appraisals (company_id, cycle_id, employee_id, reviewer_id)
  select c.company_id, c.id, e.id,
    (select a.reporting_manager_id from public.employee_assignments a where a.employee_id = e.id and a.is_primary and a.effective_to is null limit 1)
  from public.employees e
  where e.company_id = c.company_id and e.status <> 'exited' and (e.joining_date is null or e.joining_date <= c.period_to)
  on conflict (cycle_id, employee_id) do nothing;
  get diagnostics n = row_count;
  update public.p2_g_25_appraisal_cycles set status = 'open' where id = c.id;
  perform private.notify(e.user_id, c.company_id, 'Appraisal ' || c.name || ': please complete your self review', '/hr/my/appraisal')
  from public.p2_g_26_appraisals a join public.employees e on e.id = a.employee_id
  where a.cycle_id = c.id and a.status = 'self_review' and a.created_at >= now() - interval '1 minute';
  return n;
end $$;

-- self_submit (employee), manager_submit (reviewer), approve or return (HR approver; return sends it back to the reviewer).
create function public.p2_g_appraisal_step(p_id uuid, p_action text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare a public.p2_g_26_appraisals;
begin
  select * into a from public.p2_g_26_appraisals where id = p_id for update;
  if a.id is null then raise exception 'Appraisal not found.'; end if;
  if p_action = 'self_submit' then
    if not private.owns(a.employee_id) then raise exception 'Only the employee submits their self review.' using errcode = '42501'; end if;
    if a.status <> 'self_review' then raise exception 'The self review is already submitted.'; end if;
    if a.self_rating is null then raise exception 'Give your self rating first.'; end if;
    update public.p2_g_26_appraisals set status = 'manager_review', self_submitted_at = now() where id = a.id;
    if a.reviewer_id is not null then perform private.p2_g_notify_employee(a.reviewer_id, 'Appraisal waiting for your review', '/hr/performance/appraisals?id=' || a.id); end if;
  elsif p_action = 'manager_submit' then
    if not (private.owns(a.reviewer_id) or (a.reviewer_id is null and private.authorize_employee('hr.appraisal.manage', a.employee_id))) then
      raise exception 'Only the reviewer submits the review.' using errcode = '42501';
    end if;
    if a.status <> 'manager_review' then raise exception 'This appraisal is not in manager review.'; end if;
    if a.manager_rating is null or a.final_rating is null then raise exception 'Give the manager rating and final rating first.'; end if;
    update public.p2_g_26_appraisals set status = 'submitted', manager_submitted_at = now() where id = a.id;
  elsif p_action in ('approve', 'return') then
    if not private.authorize_employee('hr.appraisal.approve', a.employee_id) then raise exception 'You are not allowed to approve appraisals.' using errcode = '42501'; end if;
    if private.owns(a.employee_id) or private.owns(a.reviewer_id) then raise exception 'Someone other than the employee and the reviewer must approve.' using errcode = '42501'; end if;
    if a.status <> 'submitted' then raise exception 'Only a submitted appraisal can be decided.'; end if;
    if p_action = 'return' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Say what needs to change.'; end if;
    update public.p2_g_26_appraisals set status = case when p_action = 'approve' then 'approved' else 'manager_review' end,
      decided_by = auth.uid(), decided_at = now(), decision_comment = coalesce(p_comment, '') where id = a.id;
    if p_action = 'approve' then perform private.p2_g_notify_employee(a.employee_id, 'Your appraisal is approved', '/hr/my/appraisal');
    elsif a.reviewer_id is not null then perform private.p2_g_notify_employee(a.reviewer_id, 'Appraisal returned: ' || left(p_comment, 80), '/hr/performance/appraisals?id=' || a.id); end if;
  else
    raise exception 'Unknown action.';
  end if;
end $$;
revoke execute on function public.p2_g_appraisal_start(uuid), public.p2_g_appraisal_step(uuid, text, text) from public, anon;
grant execute on function public.p2_g_appraisal_start(uuid), public.p2_g_appraisal_step(uuid, text, text) to authenticated;

commit;
