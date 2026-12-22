-- Base 13 domain rows. Apply migrations 002 and 003 for Club Heads and Military Relations.
-- Fresh installations only: do not reseed a populated production database to add one domain.
insert into public.domains(position, slug, name) values
 (1, 'tech', 'Tech'),
 (2, 'design', 'Design'),
 (3, 'disco', 'Disco'),
 (4, 'operations', 'Operations'),
 (5, 'sponsorship', 'Sponsorship'),
 (6, 'stage_infra', 'Stage & Infra'),
 (7, 'creatives', 'Creatives'),
 (8, 'evm', 'EVM'),
 (9, 'legal_aid', 'Legal Aid'),
 (10, 'pr_c', 'PR & C'),
 (11, 'finance', 'Finance'),
 (12, 'hospitality', 'Hospitality'),
 (13, 'logistics', 'Logistics')
on conflict (slug) do update set name = excluded.name, position = excluded.position;
notify pgrst, 'reload schema';
