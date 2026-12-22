// For an isolated, provisioned test project. Only rows created by this run are deleted.
import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import type { Account } from '../scripts/accounts.ts'
import type { Workspace } from '../shared/types.ts'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const url = process.env.VITE_SUPABASE_URL!
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!
const endpoint = process.env.SMP_REPORT_URL
const saved = JSON.parse(readFileSync('.private/supabase-accounts.json', 'utf8'))
assert(url && key && saved.project === url && process.env.SMP_TEST_PROJECT_URL === url,
  'Use an isolated test project and explicitly confirm its URL with SMP_TEST_PROJECT_URL.')
if (endpoint) {
  const dest = new URL(endpoint)
  assert(['127.0.0.1', 'localhost'].includes(dest.hostname), 'Only check the local Pages emulator.')
}
const accounts: Account[] = saved.accounts
const create = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
const clients = new Map<string, ReturnType<typeof create>>()
assert(accounts.length > 1, 'Need a dedicated test roster with club and domain heads.')
assert.equal(new Set(accounts.map((a) => a.password)).size, accounts.length)
if (process.env.SMP_EXPECTED_ACCOUNT_COUNT)
  assert.equal(accounts.length, Number(process.env.SMP_EXPECTED_ACCOUNT_COUNT))
const anonymous = create()
assert((await anonymous.rpc('read_workspace')).error, 'Anonymous read must be rejected.')
assert((await anonymous.from('tasks').select('id')).error, 'Anonymous task read must be rejected.')
assert(
  (await anonymous.auth.signInWithPassword({ email: accounts[0].email, password: randomUUID() })).error,
)

for (const account of accounts) {
  const client = create()
  const res = await client.auth.signInWithPassword({ email: account.email, password: account.password })
  assert(!res.error, 'Could not sign in as ' + account.username)
  const { data: workspace, error } = await client.rpc('read_workspace')
  assert(!error && workspace.profile.username === account.username)
  assert.equal(workspace.domains.length, account.role === 'club_head' ? 15 : 1)
  if (account.domain_id) assert.equal(workspace.domains[0].id, account.domain_id)
  clients.set(account.username, client)
}
console.log('All ' + accounts.length + ' test logins, roles, scopes and anonymous access checked.')
const shared = accounts.find((a) => a.role === 'club_head')
assert(shared, 'Missing shared club test account.')
const club = clients.get(shared.username)!
const workspace = (await club.rpc('read_workspace')).data as Workspace
const techId = workspace.domains.find((d) => d.name === 'Tech')?.id
const designId = workspace.domains.find((d) => d.name === 'Design')?.id
const militaryId = workspace.domains.find((d) => d.name === 'Military Relations')?.id
const techAccount = accounts.find((a) => a.domain_id === techId)
const designAccount = accounts.find((a) => a.domain_id === designId)
const militaryAccount = accounts.find((a) => a.domain_id === militaryId)
assert(techId && designId && militaryId && techAccount && designAccount && militaryAccount,
  'Test roster must include Tech, Design and Military Relations.')
const tech = clients.get(techAccount.username)!
const design = clients.get(designAccount.username)!
const military = clients.get(militaryAccount.username)!
assert.equal((await military.rpc('report_source', { p_domain_id: militaryId })).data?.length, 1)
assert((await tech.rpc('report_source', { p_domain_id: militaryId })).error)
assert((await military.rpc('report_source', { p_domain_id: null })).error)
const clubChecklist = workspace.domains.find((domain) => domain.name === 'Club Heads')
assert(clubChecklist, 'Club Heads checklist is missing. Apply migration 002.')
const fields = {
  domain_id: designId,
  title: 'Temporary test ' + randomUUID(),
  description: 'Check the guide.',
  deadline: '2040-03-07',
}
const { data: task, error } = await design.from('tasks').insert(fields).select('id,updated_at').single()
assert(task && !error, 'Cannot insert task in own domain.')
try {
  const own = (await tech.auth.getUser()).data.user!.id
  assert((await tech.from('profiles').update({ role: 'club_head', domain_id: null }).eq('id', own)).error)
  assert((await tech.from('tasks').insert(fields)).error)
  assert((await design.from('tasks').update({ completed_by: own }).eq('id', task.id)).error)
  for (const q of [
    tech.from('tasks').select('id').eq('id', task.id),
    tech.from('tasks').update({ title: 'Blocked edit' }).eq('id', task.id).select('id'),
    tech.from('tasks').delete().eq('id', task.id).select('id'),
  ])
    assert.deepEqual((await q).data, [])
  for (const scope of [null, designId, clubChecklist.id]) {
    assert((await tech.rpc('report_source', { p_domain_id: scope })).error)
    if (endpoint) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + (await tech.auth.getSession()).data.session!.access_token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ domainId: scope }),
      })
      assert.equal(response.status, 403)
    }
  }
  const one = await club.rpc('report_source', { p_domain_id: designId })
  assert.equal(one.data.length, 1)
  const all = await club.rpc('report_source', { p_domain_id: null })
  assert.equal(all.data.length, 15)
  assert(all.data.some((domain: { id: string }) => domain.id === militaryId))
  assert(all.data.some((domain: { id: string }) => domain.id === clubChecklist.id))
  assert(JSON.stringify(all.data).includes(fields.title))
  assert(!JSON.stringify(all.data).includes('"deadline":'))
  const done = await club.from('tasks').update({ is_completed: true }).eq('id', task.id).select().single()
  assert.equal(done.data?.completed_by_name, (await club.rpc('read_workspace')).data.profile.display_name)
  assert(done.data?.completed_at)
  const stale = await design
    .from('tasks')
    .update({ title: 'Stale edit' })
    .eq('id', task.id)
    .eq('updated_at', task.updated_at)
    .select('id')
  assert.deepEqual(stale.data, [])
  const edit = await design
    .from('tasks')
    .update({ deadline: '2040-04-09' })
    .eq('id', task.id)
    .select()
    .single()
  assert.equal(edit.data?.completed_by, done.data?.completed_by)
  const pending = await design
    .from('tasks')
    .update({ is_completed: false })
    .eq('id', task.id)
    .select()
    .single()
  assert.equal(pending.data?.completed_by_name, null)
  assert.equal(pending.data?.completed_at, null)
  console.log('Direct CRUD, RLS, identity, stale updates and both report scopes checked.')
} finally {
  const removed = await design.from('tasks').delete().eq('id', task.id).select('id')
  assert.equal(removed.data?.length, 1, 'Check the temporary task cleanup.')
  for (const c of clients.values()) await c.auth.signOut({ scope: 'local' })
}
