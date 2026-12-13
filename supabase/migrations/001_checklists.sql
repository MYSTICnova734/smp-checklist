-- Apply once, as the project owner, in a new Supabase project.
begin;

create table public.domains (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  slug text not null unique check (slug ~ '^[a-z][a-z0-9_]*$'),
  position smallint not null unique check (position > 0),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z][a-z0-9_]*$'),
  display_name text not null check (length(btrim(display_name)) between 1 and 100),
  role text not null check (role in ('club_head','domain_head')),
  domain_id uuid references public.domains(id) on delete restrict,
  created_at timestamptz not null default now(),
  last_ai_request timestamptz,
  check ((role = 'club_head') = (domain_id is null))
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  domain_id uuid not null references public.domains(id) on delete restrict,
  title text not null check (title ~ '[^[:space:]]' and length(title) <= 160),
  description text not null check (description ~ '[^[:space:]]' and length(description) <= 4000),
  deadline date not null check (deadline between date '0001-01-01' and date '9999-12-31'),
  notes text not null default '' check (length(notes) <= 2400),
  is_completed boolean not null default false,
  completed_by uuid references public.profiles(id) on delete set null,
  completed_by_name text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (is_completed = (completed_at is not null)),
  check (is_completed = (completed_by_name is not null))
);
create index tasks_domain_index on public.tasks(domain_id, created_at, id);
create index tasks_author_index on public.tasks(completed_by);
create index profiles_domain_index on public.profiles(domain_id);

alter table public.profiles enable row level security;
alter table public.domains enable row level security;
alter table public.tasks enable row level security;

-- Policies read only the caller's own administrator-provisioned profile.
create policy own_profile on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy visible_domains on public.domains for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid())
    and (p.role = 'club_head' or p.domain_id = domains.id)));
create policy permitted_tasks on public.tasks for all to authenticated
  using (exists (select 1 from public.domains d where d.id = tasks.domain_id))
  with check (exists (select 1 from public.domains d where d.id = tasks.domain_id));

revoke all on public.profiles, public.domains, public.tasks from public, anon, authenticated;
grant select on public.domains, public.profiles, public.tasks to authenticated;
grant insert (domain_id, title, description, deadline, notes, is_completed),
  update (title, description, deadline, notes, is_completed), delete on public.tasks to authenticated;
grant all on public.domains, public.profiles, public.tasks to service_role;

-- The browser cannot supply completion metadata or move a task to another domain.
-- Keep a name snapshot so a former head's completed work stays attributable.
create function public.stamp_task() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if not new.is_completed then
    new.completed_by := null;
    new.completed_by_name := null;
    new.completed_at := null;
  elsif tg_op = 'INSERT' or not old.is_completed then
    new.completed_by := auth.uid();
    select display_name into strict new.completed_by_name from public.profiles where id = new.completed_by;
    new.completed_at := new.updated_at;
  end if;
  return new;
end
$$;
revoke execute on function public.stamp_task() from public, anon, authenticated;
create trigger stamp_task before insert or update on public.tasks
  for each row execute function public.stamp_task();

-- One consistent snapshot. The aggregate avoids PostgREST's default result row limit.
create function public.read_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'profile', jsonb_build_object('id', p.id, 'username',p.username,'display_name', p.display_name,
                                 'role',p.role,'domain_id',p.domain_id),
    'domains', coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name)
                     order by d.position) from public.domains d), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.deadline, t.created_at, t.id)
                     from public.tasks t), '[]'::jsonb)
  ) from public.profiles p where p.id = auth.uid()
$$;

-- No dates, status, user identities or other checklist metadata enter the report pipeline.
-- A null domain means a single consolidated guide, available to club heads only.
create function public.report_source(p_domain_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if (p_domain_id is null and not exists
        (select 1 from public.profiles where id = auth.uid() and role = 'club_head'))
     or (p_domain_id is not null and not exists
        (select 1 from public.domains where id = p_domain_id)) then
    raise exception 'No access to this report' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', d.name,
      'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id,'title',t.title,'description',t.description,'notes',t.notes
        ) order by t.created_at, t.id) from public.tasks t where t.domain_id = d.id), '[]'::jsonb)
    ) order by d.position) from public.domains d
    where p_domain_id is null or d.id = p_domain_id), '[]'::jsonb);
end
$$;

-- Atomic, per-user limit across Workers and tabs. No other profile fields are writable.
create function public.claim_report_slot() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set last_ai_request = clock_timestamp()
  where id = auth.uid() and (last_ai_request is null or last_ai_request <= now() - interval '60 seconds');
  return found;
end
$$;
revoke all on function public.read_workspace(), public.report_source(uuid),
  public.claim_report_slot() from public, anon, authenticated;
grant execute on function public.read_workspace(), public.report_source(uuid),
  public.claim_report_slot() to authenticated;
notify pgrst, 'reload schema';
commit;
