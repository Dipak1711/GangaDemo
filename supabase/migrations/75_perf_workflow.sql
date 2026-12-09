-- A5: submitting and acknowledging reviews, history visibility, and the Access control pages.
create function public.mgmt_review_submit(p_id uuid, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.mgmt_perf_reviews; u uuid;
begin
  select * into r from public.mgmt_perf_reviews where id = p_id for update;
  if r.id is null or not private.authorize('perf.enter', r.company_id, null, r.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status not in ('draft', 'returned') then raise exception 'Only a draft or a returned review can be submitted.'; end if;
  if btrim(r.summary) = '' then raise exception 'Write the summary first.'; end if;
  update public.mgmt_perf_reviews set status = 'submitted', submitted_at = now(), submitted_by = auth.uid(), decided_at = null, decided_by = null where id = r.id;
  perform private.strategy_event(r.company_id, 'perf_review', r.id, 'submitted', p_comment);
  for u in select private.mgmt_approvers(r.company_id, 'perf.acknowledge') loop
    perform private.notify(u, r.company_id, 'Performance review to acknowledge: ' || r.code, '/management/reviews?id=' || r.id);
  end loop;
end $$;

create function public.mgmt_review_decide(p_id uuid, p_decision text, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.mgmt_perf_reviews;
begin
  if p_decision not in ('acknowledged', 'returned') then raise exception 'The decision must be acknowledged or returned.'; end if;
  if p_decision = 'returned' and btrim(coalesce(p_comment, '')) = '' then raise exception 'Say what needs to change.'; end if;
  select * into r from public.mgmt_perf_reviews where id = p_id for update;
  if r.id is null or not private.authorize('perf.acknowledge', r.company_id, null, r.department_id) then raise exception 'You are not allowed to do this.' using errcode = '42501'; end if;
  if r.status <> 'submitted' then raise exception 'Only a submitted review can be decided.'; end if;
  if r.submitted_by = auth.uid() and exists (select 1 from private.mgmt_approvers(r.company_id, 'perf.acknowledge') a where a <> auth.uid()) then
    raise exception 'Someone other than the person who submitted it must acknowledge or return it.' using errcode = '42501';
  end if;
  update public.mgmt_perf_reviews set status = p_decision, decided_at = now(), decided_by = auth.uid(), decision_comment = coalesce(p_comment, '') where id = r.id;
  perform private.strategy_event(r.company_id, 'perf_review', r.id, p_decision, p_comment);
  perform private.notify(r.submitted_by, r.company_id, initcap(p_decision) || ': performance review ' || r.code, '/management/reviews?id=' || r.id);
end $$;
revoke execute on function public.mgmt_review_submit(uuid, text), public.mgmt_review_decide(uuid, text, text) from public, anon;
grant execute on function public.mgmt_review_submit(uuid, text), public.mgmt_review_decide(uuid, text, text) to authenticated;

create or replace function private.mgmt_event_visible(p_type text, p_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return case p_type
    when 'vision_version' then exists (select 1 from public.mgmt_vision_versions where id = p_id)
    when 'strategic_plan' then exists (select 1 from public.mgmt_strategic_plans where id = p_id)
    when 'goal' then exists (select 1 from public.mgmt_goals where id = p_id)
    when 'perf_review' then exists (select 1 from public.mgmt_perf_reviews where id = p_id)
    else false end;
end $$;

insert into public.app_pages (key, module, title, sort_order, read_permission) values
  ('performance', 'Management', 'Department performance', 25, 'perf.read'),
  ('performance-acknowledgement', 'Management', 'Performance review acknowledgement', 26, null);
insert into public.page_permissions (page_key, permission_key) values
  ('performance', 'perf.read'), ('performance', 'perf.manage'), ('performance', 'perf.enter'),
  ('performance-acknowledgement', 'perf.acknowledge');
