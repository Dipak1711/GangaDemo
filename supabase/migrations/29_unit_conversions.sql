-- Table: unit_conversions (shared by all companies)

create table public.unit_conversions (
  id uuid primary key default gen_random_uuid(),
  from_unit_id uuid not null references public.units (id),
  to_unit_id uuid not null references public.units (id),
  factor numeric(18, 6) not null check (factor > 0),
  unique (from_unit_id, to_unit_id),
  check (from_unit_id <> to_unit_id),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create trigger touch before insert or update on public.unit_conversions for each row execute function private.touch();

alter table public.unit_conversions enable row level security;
revoke all on public.unit_conversions from anon, authenticated;
grant select, insert, update on public.unit_conversions to authenticated;

create policy read on public.unit_conversions for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.unit_conversions for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.unit_conversions for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

create trigger audit after insert or update or delete on public.unit_conversions for each row execute function private.audit();
