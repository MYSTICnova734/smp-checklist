// Local-only database fixture used by the demo and SQL tests. Uses the same
// migration, RLS policies, grants, RPCs and triggers as the hosted project.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import type { SeedDomain, Account } from './accounts.ts'

export async function openLocal(path?: string) {
  const db = new PGlite(path)
  const { rows } = await db.query("select to_regclass('public.domains') as installed")
  if (!(rows[0] as { installed: string | null }).installed) {
    await db.exec(`
      create role authenticated nologin;
      create role anon nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key default gen_random_uuid());
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      grant usage on schema auth to authenticated;
    `)
    await db.exec(readFileSync('supabase/migrations/001_checklists.sql', 'utf8'))
  }
  await db.exec(readFileSync('supabase/seed.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/002_club_heads_checklist.sql', 'utf8'))
  await db.exec(readFileSync('supabase/migrations/003_military_relations.sql', 'utf8'))
  const domains = (
    await db.query<SeedDomain>('select id,slug,name from public.domains order by position')
  ).rows
  return { db, domains }
}

export async function addProfiles(db: PGlite, accounts: Account[]) {
  const ids = new Map<string, string>()
  for (const a of accounts) {
    let id = (
      await db.query<{ id: string }>('select id from public.profiles where username=$1', [a.username])
    ).rows[0]?.id
    if (!id) {
      id = (await db.query<{ id: string }>('insert into auth.users default values returning id')).rows[0]
        .id
      await db.query(
        'insert into public.profiles (id,username,display_name,role,domain_id) values ($1,$2,$3,$4,$5)',
        [id, a.username, a.display_name, a.role, a.domain_id],
      )
    }
    ids.set(a.username, id)
  }
  return ids
}

export function asHead(db: PGlite, id: string, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
    return (await tx.query<Record<string, unknown>>(sql, params)).rows
  })
}
