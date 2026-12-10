-- My Profile owners: Working %, one Profit / Loss figure, PRT-/DIR- codes for partners and directors (migration 101). Run once, in order, after run_part12.sql.
begin;

-- ===== 101_person2_company_owners_working_pct_partner_codes.sql =====
-- My Profile owners: one set of three percentages for every multi-owner company type
-- (Shareholding / Ownership %, Profit / Loss %, Working %), and codes that say what the person is:
-- OWN- for a proprietor, PRT- for partners (Partnership, LLP, or a custom type on that layout), DIR- for directors.
-- Additive: a new column, a one-time copy of old values into the new meaning, and the code rule for new owners only.
-- Existing owners keep their codes.

alter table public.company_owners add column if not exists working_pct numeric(5, 2) check (working_pct between 0 and 100);

-- Partnerships and LLPs used to keep their profit share in share_pct and had no profit/loss figure.
-- Copy it into Profit / Loss once, so nothing typed before is lost. Private Limited already had profit_pct.
update public.company_owners o
set profit_pct = o.share_pct, loss_pct = coalesce(o.loss_pct, o.share_pct)
from public.companies c
where c.id = o.company_id and o.profit_pct is null and o.share_pct is not null
  and c.company_type in ('Partnership', 'LLP');

-- Same rule as before for every table; only company_owners gets the prefix by company type.
create or replace function private.assign_code() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  kind text;
  layout text;
begin
  if tg_table_name = 'companies' then
    new.code := private.next_code('company', 'CO', 2);
  elsif tg_table_name = 'company_owners' then
    select c.company_type into kind from public.companies c where c.id = new.company_id;
    select d.layout into layout from public.dropdown_items d where d.list_key = 'companyTypes' and d.label = kind limit 1;
    new.code := private.next_code('owner:' || new.company_id,
      case when kind = 'Private Limited' then 'DIR-'
           when kind in ('Partnership', 'LLP') or layout = 'multi_partner' then 'PRT-'
           else 'OWN-' end, 2);
  elsif tg_table_name = 'branches' then
    new.code := private.next_code('branch:' || new.company_id, 'BR', 2);
  else
    new.code := private.next_code('employee:' || new.company_id, 'EMP-', 4);
  end if;
  return new;
end $$;

commit;
