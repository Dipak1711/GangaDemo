-- Department G, G02 (file p2_g_02_recruitment.sql), after run_p2_g_01.sql. Run once, in order.
begin;
-- Department G (Person 2), G2: recruitment and hiring.
--   p2_g_03_manpower_requests  a department asks for people; approved or rejected
--   p2_g_04_job_openings       vacancies, from a request or on their own
--   p2_g_05_candidates         applicants, stage, offer; employee_id once hired
--   p2_g_06_interviews         rounds, interviewer, rating and feedback
-- Hiring (p2_g_hire) creates the employee, first post, HR profile and onboarding checklist together, and refuses duplicates.
-- Reuses: employees, employee_assignments, departments, designations, branches, documents (resumes: entity type hr_candidate), notifications.

-- ------------------------------------------------------------ p2_g_03_manpower_requests
create table public.p2_g_03_manpower_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  department_id uuid not null,
  designation_id uuid,
  branch_id uuid,
  positions int not null default 1 check (positions between 1 and 500),
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'trainee', 'intern', 'consultant', 'temporary')),
  reason text not null default 'new_position' check (reason in ('new_position', 'replacement', 'expansion', 'project', 'other')),
  justification text not null default '',
  required_by date,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'cancelled', 'closed')),
  decided_by uuid, decided_at timestamptz, decision_comment text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (designation_id, company_id) references public.designations (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id)
);
create unique index on public.p2_g_03_manpower_requests (company_id, code);
create index on public.p2_g_03_manpower_requests (company_id, status);

-- ------------------------------------------------------------ p2_g_04_job_openings
create table public.p2_g_04_job_openings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  request_id uuid,
  title text not null check (btrim(title) <> ''),
  department_id uuid not null,
  designation_id uuid,
  branch_id uuid,
  vacancies int not null default 1 check (vacancies between 1 and 500),
  filled int not null default 0 check (filled >= 0),
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'trainee', 'intern', 'consultant', 'temporary')),
  experience text not null default '',
  qualification text not null default '',
  salary_range text not null default '',
  description text not null default '',
  opened_on date not null default current_date,
  closes_on date,
  status text not null default 'open' check (status in ('open', 'on_hold', 'closed', 'filled')),
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  foreign key (request_id, company_id) references public.p2_g_03_manpower_requests (id, company_id),
  foreign key (department_id, company_id) references public.departments (id, company_id),
  foreign key (designation_id, company_id) references public.designations (id, company_id),
  foreign key (branch_id, company_id) references public.branches (id, company_id),
  check (closes_on is null or closes_on >= opened_on)
);
create unique index on public.p2_g_04_job_openings (company_id, code);
create index on public.p2_g_04_job_openings (company_id, status);

-- ------------------------------------------------------------ p2_g_05_candidates
create table public.p2_g_05_candidates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null default '',
  opening_id uuid,
  first_name text not null check (btrim(first_name) <> ''),
  last_name text not null default '',
  email text not null default '',
  phone text not null default '',
  source text not null default 'job_portal' check (source in ('referral', 'job_portal', 'website', 'walk_in', 'campus', 'consultant', 'internal', 'other')),
  current_company text not null default '',
  experience_years numeric check (experience_years between 0 and 60),
  current_ctc numeric check (current_ctc >= 0),
  expected_ctc numeric check (expected_ctc >= 0),
  notice_days int check (notice_days between 0 and 365),
  location text not null default '',
  stage text not null default 'applied' check (stage in ('applied', 'screening', 'interview', 'selected', 'offered', 'offer_accepted', 'offer_declined', 'joined', 'rejected', 'withdrawn', 'on_hold')),
  rejection_reason text not null default '',
  offer_designation_id uuid,
  offer_ctc numeric check (offer_ctc >= 0),
  offer_date date,
  offer_joining_date date,
  employee_id uuid,
  notes text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  unique (id, company_id),
  unique (employee_id),
  foreign key (opening_id, company_id) references public.p2_g_04_job_openings (id, company_id),
  foreign key (offer_designation_id, company_id) references public.designations (id, company_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id)
);
create unique index on public.p2_g_05_candidates (company_id, code);
-- The same person is not entered twice: one candidate per email in a company.
create unique index p2_g_05_candidates_one_email on public.p2_g_05_candidates (company_id, lower(email)) where btrim(email) <> '';
create index on public.p2_g_05_candidates (opening_id);

-- ------------------------------------------------------------ p2_g_06_interviews
create table public.p2_g_06_interviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  candidate_id uuid not null,
  round int not null default 1 check (round between 1 and 10),
  round_name text not null default '',
  scheduled_at timestamptz not null,
  mode text not null default 'in_person' check (mode in ('in_person', 'phone', 'video')),
  location text not null default '',
  interviewer_id uuid,
  status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled', 'no_show')),
  rating int check (rating between 1 and 5),
  recommendation text check (recommendation in ('proceed', 'hold', 'reject')),
  feedback text not null default '',
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  row_version int not null default 1,
  foreign key (candidate_id, company_id) references public.p2_g_05_candidates (id, company_id),
  foreign key (interviewer_id, company_id) references public.employees (id, company_id),
  check (status <> 'completed' or (rating is not null and recommendation is not null))
);
create index on public.p2_g_06_interviews (candidate_id);
create index on public.p2_g_06_interviews (interviewer_id, scheduled_at);

-- ------------------------------------------------------------ triggers
create function private.p2_g_recruit_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.code := case tg_table_name
    when 'p2_g_03_manpower_requests' then private.next_code('hr-mpr:' || new.company_id, 'MPR-', 4)
    when 'p2_g_04_job_openings' then private.next_code('hr-job:' || new.company_id, 'JOB-', 4)
    else private.next_code('hr-can:' || new.company_id, 'CAN-', 4) end;
  return new;
end $$;

-- A request is decided by p2_g_decide; an opening is filled by hiring; a candidate joins only by hiring.
create function private.p2_g_recruit_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_table_name = 'p2_g_03_manpower_requests' then
    if tg_op = 'INSERT' then new.status := 'submitted'; new.decided_by := null; new.decided_at := null; new.decision_comment := ''; return new; end if;
    if new.status is distinct from old.status or new.decided_by is distinct from old.decided_by then raise exception 'Use Approve, Reject or Cancel to change the status.'; end if;
    if old.status <> 'submitted' then raise exception 'Only a request waiting for approval can be edited.'; end if;
  elsif tg_table_name = 'p2_g_04_job_openings' then
    if tg_op = 'INSERT' then new.filled := 0; if new.status = 'filled' then new.status := 'open'; end if; return new; end if;
    if new.filled is distinct from old.filled then raise exception 'Filled positions are counted when candidates are hired.'; end if;
  elsif tg_table_name = 'p2_g_05_candidates' then
    if tg_op = 'INSERT' then
      if new.stage = 'joined' or new.employee_id is not null then raise exception 'A candidate joins through Hire, which creates the employee record.'; end if;
      return new;
    end if;
    if new.employee_id is distinct from old.employee_id or (new.stage = 'joined') <> (old.stage = 'joined') then
      raise exception 'A candidate joins through Hire, which creates the employee record.';
    end if;
    if old.stage = 'joined' and (new.first_name, new.last_name, new.email, new.phone) is distinct from (old.first_name, old.last_name, old.email, old.phone) then
      raise exception 'This candidate is now an employee. Change the details on the employee record.';
    end if;
  end if;
  return new;
end $$;

-- An interview moves the candidate to the interview stage and tells the interviewer.
create function private.p2_g_on_interview() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.p2_g_05_candidates set stage = 'interview' where id = new.candidate_id and stage in ('applied', 'screening');
  if new.interviewer_id is not null and (tg_op = 'INSERT' or new.interviewer_id is distinct from old.interviewer_id or new.scheduled_at is distinct from old.scheduled_at) and new.status = 'scheduled' then
    perform private.p2_g_notify_employee(new.interviewer_id,
      'Interview: ' || (select btrim(c.first_name || ' ' || c.last_name) from public.p2_g_05_candidates c where c.id = new.candidate_id)
        || ' on ' || to_char(new.scheduled_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI'),
      '/hr/recruitment/interviews?id=' || new.id);
  end if;
  return new;
end $$;
revoke execute on function private.p2_g_recruit_code(), private.p2_g_recruit_guard(), private.p2_g_on_interview() from public;

create trigger touch before insert or update on public.p2_g_03_manpower_requests for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_03_manpower_requests for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.p2_g_03_manpower_requests for each row execute function private.p2_g_recruit_code();
create trigger zz_guard before insert or update on public.p2_g_03_manpower_requests for each row execute function private.p2_g_recruit_guard();
create trigger touch before insert or update on public.p2_g_04_job_openings for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_04_job_openings for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.p2_g_04_job_openings for each row execute function private.p2_g_recruit_code();
create trigger zz_guard before insert or update on public.p2_g_04_job_openings for each row execute function private.p2_g_recruit_guard();
create trigger touch before insert or update on public.p2_g_05_candidates for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_05_candidates for each row execute function private.keep_fixed('company_id', 'code');
create trigger zz_code before insert on public.p2_g_05_candidates for each row execute function private.p2_g_recruit_code();
create trigger zz_guard before insert or update on public.p2_g_05_candidates for each row execute function private.p2_g_recruit_guard();
create trigger touch before insert or update on public.p2_g_06_interviews for each row execute function private.touch();
create trigger keep_fixed before update on public.p2_g_06_interviews for each row execute function private.keep_fixed('company_id', 'candidate_id');
create trigger zz_after after insert or update on public.p2_g_06_interviews for each row execute function private.p2_g_on_interview();

-- ------------------------------------------------------------ row level security
alter table public.p2_g_03_manpower_requests enable row level security;
revoke all on public.p2_g_03_manpower_requests from anon, authenticated;
grant select on public.p2_g_03_manpower_requests to authenticated;
grant insert (company_id, department_id, designation_id, branch_id, positions, employment_type, reason, justification, required_by) on public.p2_g_03_manpower_requests to authenticated;
grant update (designation_id, branch_id, positions, employment_type, reason, justification, required_by) on public.p2_g_03_manpower_requests to authenticated;
-- A department head can be given hr.recruit.manage with department scope to raise requests for their own department.
create policy read on public.p2_g_03_manpower_requests for select to authenticated using (
  private.authorize('hr.recruit.read', company_id, branch_id, department_id) or private.authorize('hr.recruit.manage', company_id, branch_id, department_id)
  or private.authorize('hr.recruit.approve', company_id, branch_id, department_id) or created_by = auth.uid());
create policy add on public.p2_g_03_manpower_requests for insert to authenticated with check (private.authorize('hr.recruit.manage', company_id, branch_id, department_id));
create policy change on public.p2_g_03_manpower_requests for update to authenticated
  using (private.authorize('hr.recruit.manage', company_id, branch_id, department_id) or created_by = auth.uid())
  with check (private.authorize('hr.recruit.manage', company_id, branch_id, department_id) or created_by = auth.uid());

alter table public.p2_g_04_job_openings enable row level security;
revoke all on public.p2_g_04_job_openings from anon, authenticated;
grant select on public.p2_g_04_job_openings to authenticated;
grant insert (company_id, request_id, title, department_id, designation_id, branch_id, vacancies, employment_type, experience, qualification, salary_range, description, opened_on, closes_on, status) on public.p2_g_04_job_openings to authenticated;
grant update (title, designation_id, branch_id, vacancies, employment_type, experience, qualification, salary_range, description, opened_on, closes_on, status) on public.p2_g_04_job_openings to authenticated;
create policy read on public.p2_g_04_job_openings for select to authenticated using (private.authorize('hr.recruit.read', company_id, branch_id, department_id) or private.authorize('hr.recruit.manage', company_id, branch_id, department_id));
create policy add on public.p2_g_04_job_openings for insert to authenticated with check (private.authorize('hr.recruit.manage', company_id));
create policy change on public.p2_g_04_job_openings for update to authenticated using (private.authorize('hr.recruit.manage', company_id)) with check (private.authorize('hr.recruit.manage', company_id));

alter table public.p2_g_05_candidates enable row level security;
revoke all on public.p2_g_05_candidates from anon, authenticated;
grant select on public.p2_g_05_candidates to authenticated;
grant insert (company_id, opening_id, first_name, last_name, email, phone, source, current_company, experience_years, current_ctc, expected_ctc, notice_days, location, stage, rejection_reason,
  offer_designation_id, offer_ctc, offer_date, offer_joining_date, notes) on public.p2_g_05_candidates to authenticated;
grant update (opening_id, first_name, last_name, email, phone, source, current_company, experience_years, current_ctc, expected_ctc, notice_days, location, stage, rejection_reason,
  offer_designation_id, offer_ctc, offer_date, offer_joining_date, notes) on public.p2_g_05_candidates to authenticated;
create policy read on public.p2_g_05_candidates for select to authenticated using (
  private.authorize('hr.recruit.read', company_id) or private.authorize('hr.recruit.manage', company_id)
  or exists (select 1 from public.p2_g_06_interviews i where i.candidate_id = p2_g_05_candidates.id and private.owns(i.interviewer_id)));
create policy add on public.p2_g_05_candidates for insert to authenticated with check (private.authorize('hr.recruit.manage', company_id));
create policy change on public.p2_g_05_candidates for update to authenticated using (private.authorize('hr.recruit.manage', company_id)) with check (private.authorize('hr.recruit.manage', company_id));

alter table public.p2_g_06_interviews enable row level security;
revoke all on public.p2_g_06_interviews from anon, authenticated;
grant select on public.p2_g_06_interviews to authenticated;
grant insert (company_id, candidate_id, round, round_name, scheduled_at, mode, location, interviewer_id, status, rating, recommendation, feedback) on public.p2_g_06_interviews to authenticated;
grant update (round, round_name, scheduled_at, mode, location, interviewer_id, status, rating, recommendation, feedback) on public.p2_g_06_interviews to authenticated;
-- The interviewer sees and completes their own interviews.
create policy read on public.p2_g_06_interviews for select to authenticated using (private.authorize('hr.recruit.read', company_id) or private.authorize('hr.recruit.manage', company_id) or private.owns(interviewer_id));
create policy add on public.p2_g_06_interviews for insert to authenticated with check (private.authorize('hr.recruit.manage', company_id));
create policy change on public.p2_g_06_interviews for update to authenticated
  using (private.authorize('hr.recruit.manage', company_id) or private.owns(interviewer_id))
  with check (private.authorize('hr.recruit.manage', company_id) or private.owns(interviewer_id));

-- ------------------------------------------------------------ hire: candidate to employee, once
create function public.p2_g_hire(p_candidate uuid, p_branch uuid, p_department uuid, p_designation uuid, p_manager uuid, p_joining date, p_employment_type text default 'probation')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.p2_g_05_candidates; o public.p2_g_04_job_openings; dup text; e uuid;
begin
  select * into c from public.p2_g_05_candidates where id = p_candidate for update;
  if c.id is null or not private.authorize('hr.recruit.manage', c.company_id)
     or not private.authorize('employee.create', c.company_id, p_branch, p_department) then
    raise exception 'You are not allowed to hire.' using errcode = '42501';
  end if;
  if c.employee_id is not null then raise exception 'This candidate has already been hired.'; end if;
  if c.stage not in ('selected', 'offered', 'offer_accepted') then raise exception 'Only a selected candidate, or one with an offer, can be hired.'; end if;
  if p_branch is null or p_department is null or p_designation is null or p_joining is null then raise exception 'Branch, department, designation and joining date are needed.'; end if;
  -- No second record for someone already employed here.
  select code || ' ' || first_name || ' ' || last_name into dup from public.employees
  where company_id = c.company_id and status <> 'exited'
    and ((btrim(c.email) <> '' and lower(work_email) = lower(btrim(c.email))) or (btrim(c.phone) <> '' and regexp_replace(work_phone, '\D', '', 'g') = regexp_replace(c.phone, '\D', '', 'g')))
  limit 1;
  if dup is not null then raise exception 'An employee with this email or phone already exists: %.', dup; end if;

  insert into public.employees (company_id, code, first_name, last_name, work_email, work_phone, joining_date, status)
  values (c.company_id, '', c.first_name, c.last_name, btrim(c.email), btrim(c.phone), p_joining, 'active') returning id into e;
  insert into public.employee_assignments (company_id, employee_id, branch_id, department_id, designation_id, reporting_manager_id, effective_from, reason)
  values (c.company_id, e, p_branch, p_department, p_designation, p_manager, p_joining, 'Joined from recruitment ' || c.code);
  insert into public.p2_g_01_employee_profiles (employee_id, company_id, employment_type, hr_status)
  values (e, c.company_id, coalesce(nullif(p_employment_type, ''), 'probation'), 'active');
  update public.p2_g_05_candidates set stage = 'joined', employee_id = e, offer_joining_date = coalesce(offer_joining_date, p_joining) where id = c.id;
  -- Resumes and offer copies stay with the candidate record; the employee record links back through employee_id.
  if c.opening_id is not null then
    select * into o from public.p2_g_04_job_openings where id = c.opening_id for update;
    update public.p2_g_04_job_openings set filled = filled + 1, status = case when filled + 1 >= vacancies then 'filled' else status end where id = o.id;
  end if;
  perform private.p2_g_checklist_seed(e, 'onboarding', null);
  return e;
end $$;
revoke execute on function public.p2_g_hire(uuid, uuid, uuid, uuid, uuid, date, text) from public, anon;
grant execute on function public.p2_g_hire(uuid, uuid, uuid, uuid, uuid, date, text) to authenticated;

commit;
