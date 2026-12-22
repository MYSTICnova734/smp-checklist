-- READ ONLY. Run in the intended Supabase SQL Editor and review the results.
-- Does not output individual domain-head emails, passwords, keys or tokens.
select id, position, slug, name from public.domains order by position;
select count(*) filter (where slug <> 'club_heads') as normal_domains,
       count(*) filter (where slug = 'club_heads') as club_checklists,
       count(*) filter (where slug = 'military_relations' and name = 'Military Relations') as canonical_military_rows,
       count(*) as total_domains
from public.domains;

select count(*) as profile_count,
       count(*) filter (where p.role = 'club_head') as club_head_profiles,
       count(*) filter (where p.role = 'domain_head') as domain_head_profiles,
       count(*) filter (where p.role = 'club_head' and lower(u.email) = 'samarpana@pes.edu') as shared_club_email_matches,
       count(*) filter (where p.role = 'domain_head' and lower(u.email) like '%@gmail.com') as gmail_domain_head_profiles,
       count(*) filter (where u.email_confirmed_at is null) as unconfirmed_profiles
from public.profiles p left join auth.users u on u.id = p.id;
select count(*) as auth_users,
       count(*) filter (where p.id is null) as auth_users_without_profiles
from auth.users u left join public.profiles p on p.id = u.id;

select d.slug, count(p.id) as assigned_domain_heads
from public.domains d left join public.profiles p on p.domain_id = d.id and p.role = 'domain_head'
where d.slug <> 'club_heads' group by d.slug, d.position order by d.position;

select schemaname, tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename in ('domains','profiles','tasks');
select tablename, policyname, cmd, roles, qual, with_check from pg_policies
where schemaname = 'public' and tablename in ('domains','profiles','tasks');
