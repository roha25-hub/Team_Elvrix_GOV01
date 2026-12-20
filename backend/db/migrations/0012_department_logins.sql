-- Nagpur: departments for the new complaint types, and one login per complaint-handling
-- department so each sees only the complaints the agent routes to it.
-- (Runs after 0011 so the new complaint types exist.)

update public.departments d set categories = array['sanitation', 'animals', 'health']::public.issue_category[]
from public.jurisdictions j where j.id = d.jurisdiction_id and j.city = 'Nagpur' and d.code = 'HEALTH';

insert into public.departments (jurisdiction_id, code, name, categories, sla_hours, origin, source_url)
select j.id, v.code, v.name, v.cats::public.issue_category[], v.sla, 'manual', v.url
from public.jurisdictions j,
  (values ('HIGHWAYS', 'Highways Division (NHAI / State PWD)', '{highway}', 120, 'https://nhai.gov.in'),
          ('POWER-SUPPLY', 'Power Supply (MSEDCL)', '{electricity}', 48, null),
          ('TRAFFIC', 'Traffic Police & Signals', '{traffic}', 72, null)) as v(code, name, cats, sla, url)
where j.city = 'Nagpur'
on conflict (jurisdiction_id, code) do update set name = excluded.name, categories = excluded.categories, active = true;

-- One officer login per complaint-handling department (phones 90000000NN; codes go to email once set).
insert into public.profiles (phone, full_name, role, department_id)
select v.phone, v.label || ' Officer', 'officer', d.id
from (values ('+919000000011', 'PUBLIC-WORK', 'Public Work'),
             ('+919000000012', 'HEALTH', 'Health'),
             ('+919000000013', 'SOLID-WASTE-MANAGEMENT', 'Solid Waste'),
             ('+919000000014', 'GARDEN', 'Garden'),
             ('+919000000015', 'ENCROACHMENT', 'Encroachment'),
             ('+919000000016', 'HIGHWAYS', 'Highways'),
             ('+919000000017', 'POWER-SUPPLY', 'Power Supply'),
             ('+919000000018', 'TRAFFIC', 'Traffic'),
             ('+919000000019', 'HOT-MIX-PLANT', 'Hot Mix Plant'),
             ('+919000000020', 'SKY-SIGN-ADVERTISEMENT', 'Sky Sign'),
             ('+919000000021', 'GENERAL-ADMINISTRATION', 'General Administration')) as v(phone, code, label)
join public.departments d on d.code = v.code
join public.jurisdictions j on j.id = d.jurisdiction_id and j.city = 'Nagpur'
on conflict (phone) do nothing;
