-- Table: app_settings

create table public.app_settings (
  id boolean primary key default true check (id), -- a single row
  financial_year_start date not null
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

grant select, update on public.app_settings to authenticated;

create policy read on public.app_settings for select to authenticated using (private.is_active_user());

create policy change on public.app_settings for update to authenticated using (private.is_system_admin()) with check (private.is_system_admin());

insert into public.app_settings (financial_year_start)
values (make_date(extract(year from current_date - interval '3 months')::int, 4, 1));

create trigger audit after insert or update or delete on public.app_settings for each row execute function private.audit();
