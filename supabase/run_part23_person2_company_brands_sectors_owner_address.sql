-- My Profile: several brand names and sectors, and an address for each owner, partner or director (migration 100). Run once, in order, after run_part12.sql.
begin;

-- ===== 100_person2_company_brands_sectors_owner_address.sql =====
-- My Profile: several brand names, several sectors, and an address for every owner, partner or director.
-- Adds columns only; existing rows keep their data. companies.brand stays the first brand name and companies.sector
-- stays a readable text (the sectors joined by ", ") so anything that already reads them keeps working.
alter table public.companies add column if not exists extra_brands text[] not null default '{}';
alter table public.companies add column if not exists sectors text[] not null default '{}';
update public.companies set sectors = array[btrim(sector)] where sectors = '{}' and btrim(sector) <> '';

alter table public.company_owners add column if not exists country text not null default '';
alter table public.company_owners add column if not exists state text not null default '';
alter table public.company_owners add column if not exists city text not null default '';
alter table public.company_owners add column if not exists pin text not null default '';
alter table public.company_owners add column if not exists address1 text not null default '';

commit;
