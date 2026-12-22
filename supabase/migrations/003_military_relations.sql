-- Apply after 002. New installs and existing installs use the same migration.
-- Preserve every existing UUID and position; never overwrite a manually created row.
begin;
lock table public.domains in share row exclusive mode;
do $$
declare
  existing public.domains%rowtype;
begin
  select * into existing from public.domains where slug = 'military_relations';
  if found then
    if existing.name <> 'Military Relations' then
      raise exception 'Military Relations slug has an unexpected name; verify existing metadata before proceeding';
    end if;
  elsif exists (select 1 from public.domains where lower(btrim(name)) = 'military relations') then
    raise exception 'Military Relations already exists with another slug; verify its UUID and slug before proceeding';
  else
    insert into public.domains (position, slug, name)
      select greatest(coalesce(max(position), 0), 14) + 1,
             'military_relations', 'Military Relations'
      from public.domains;
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
