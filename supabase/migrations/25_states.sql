-- Table: states (shared by all companies)

create table public.states (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null references public.countries (id),
  name text not null check (btrim(name) <> ''),
  gst_code text not null default '',
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  row_version int not null default 1
);

create unique index on public.states (country_id, lower(name));

create trigger touch before insert or update on public.states for each row execute function private.touch();

alter table public.states enable row level security;
revoke all on public.states from anon, authenticated;
grant select, insert, update on public.states to authenticated;

create policy read on public.states for select to authenticated using (private.has_anywhere('master.read'));
create policy add on public.states for insert to authenticated with check (private.has_anywhere('master.manage'));
create policy change on public.states for update to authenticated using (private.has_anywhere('master.manage')) with check (private.has_anywhere('master.manage'));

insert into public.states (country_id, name, gst_code)
select c.id, s.name, s.gst from public.countries c, (values
  ('Andhra Pradesh','37'),('Arunachal Pradesh','12'),('Assam','18'),('Bihar','10'),('Chhattisgarh','22'),('Goa','30'),('Gujarat','24'),
  ('Haryana','06'),('Himachal Pradesh','02'),('Jharkhand','20'),('Karnataka','29'),('Kerala','32'),('Madhya Pradesh','23'),
  ('Maharashtra','27'),('Manipur','14'),('Meghalaya','17'),('Mizoram','15'),('Nagaland','13'),('Odisha','21'),('Punjab','03'),
  ('Rajasthan','08'),('Sikkim','11'),('Tamil Nadu','33'),('Telangana','36'),('Tripura','16'),('Uttar Pradesh','09'),
  ('Uttarakhand','05'),('West Bengal','19'),('Delhi','07')) as s (name, gst)
where c.name = 'India';

create trigger audit after insert or update or delete on public.states for each row execute function private.audit();
