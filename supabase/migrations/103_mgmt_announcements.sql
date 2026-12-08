-- Table: mgmt_announcements (announcements and circulars: draft, then published, then archived)
create table public.mgmt_announcements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  code text not null,
  kind text not null check (kind in ('announcement', 'circular')),
  title text not null check (btrim(title) <> ''),
  body text not null check (btrim(body) <> ''),
  department_id uuid,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  expires_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1,
  unique (company_id, code),
  foreign key (department_id, company_id) references public.departments (id, company_id)
);
create index on public.mgmt_announcements (company_id, status);

-- Numbers are given here; published text is fixed; the only later step is archiving.
create function private.on_announcement() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.code := private.next_announcement_code(new.company_id, new.kind);
    new.status := 'draft';
    new.published_at := null;
    return new;
  end if;
  if old.status <> 'draft' and (new.title, new.body, new.department_id, new.expires_on) is distinct from (old.title, old.body, old.department_id, old.expires_on) then
    raise exception 'Published text cannot be changed. Archive it and issue a new one.';
  end if;
  -- A signed-in user may only archive; publishing happens inside publish_announcement.
  if new.status is distinct from old.status and not (new.status = 'archived' or (old.status = 'draft' and new.status = 'published' and current_user <> 'authenticated')) then
    raise exception 'That change of status is not allowed.';
  end if;
  return new;
end $$;

create function private.next_announcement_code(p_company uuid, p_kind text) returns text
language sql security definer set search_path = '' as $$
  select private.next_code(p_kind || ':' || p_company, case p_kind when 'circular' then 'CIR-' else 'ANN-' end, 4)
$$;
revoke execute on function private.on_announcement(), private.next_announcement_code(uuid, text) from public;
grant execute on function private.on_announcement(), private.next_announcement_code(uuid, text) to authenticated;

create trigger touch before insert or update on public.mgmt_announcements for each row execute function private.touch();
create trigger keep_fixed before update on public.mgmt_announcements for each row execute function private.keep_fixed('company_id', 'code', 'kind');
create trigger zz_on_announcement before insert or update on public.mgmt_announcements for each row execute function private.on_announcement();

-- Publishing also tells people, so it is a function.
create function public.publish_announcement(p_announcement uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.mgmt_announcements; p record;
begin
  select * into a from public.mgmt_announcements where id = p_announcement for update;
  if a.id is null or not private.authorize('management.manage', a.company_id) then
    raise exception 'You are not allowed to publish this.' using errcode = '42501';
  end if;
  if a.status <> 'draft' then raise exception 'Only a draft can be published.'; end if;
  if a.expires_on < current_date then raise exception 'Expiry date cannot be in the past.'; end if;
  update public.mgmt_announcements set status = 'published', published_at = now() where id = a.id;
  for p in
    select u.id from public.user_profiles u
    where private.user_in_company(u.id, a.company_id) and (a.department_id is null or exists (
      select 1 from public.employees e
      join public.employee_assignments x on x.employee_id = e.id and x.effective_to is null
      where e.user_id = u.id and e.company_id = a.company_id and x.department_id = a.department_id))
  loop
    perform private.notify(p.id, a.company_id, initcap(a.kind) || ' ' || a.code || ': ' || a.title, '/management/announcements?id=' || a.id);
  end loop;
end $$;
revoke execute on function public.publish_announcement(uuid) from public, anon;
grant execute on function public.publish_announcement(uuid) to authenticated;

alter table public.mgmt_announcements enable row level security;
revoke all on public.mgmt_announcements from anon, authenticated;
grant select, insert, update on public.mgmt_announcements to authenticated;
-- Drafts are seen only by those who manage them.
create policy read on public.mgmt_announcements for select to authenticated
  using (private.is_member(company_id) and (status <> 'draft' or private.authorize('management.manage', company_id)));
create policy add on public.mgmt_announcements for insert to authenticated with check (private.authorize('management.manage', company_id));
create policy change on public.mgmt_announcements for update to authenticated using (private.authorize('management.manage', company_id)) with check (private.authorize('management.manage', company_id));

create trigger audit after insert or update or delete on public.mgmt_announcements for each row execute function private.audit();
