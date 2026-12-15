-- Apply after 001_checklists.sql. Safe to rerun on an existing database.
begin;

-- Reserve positions 1–13 even when migrations run before the seed.
insert into public.domains (position, slug, name)
select greatest(coalesce(max(position), 0), 13) + 1, 'club_heads', 'Club Heads'
from public.domains
on conflict (slug) do nothing;

-- Task and report access already follows the visible domains policy.
alter policy visible_domains on public.domains
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid())
    and (p.role = 'club_head'
      or (p.role = 'domain_head' and domains.slug <> 'club_heads' and p.domain_id = domains.id))));

commit;
