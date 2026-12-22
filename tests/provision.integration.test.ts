import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { generateAccounts, type AccountRoster, type SeedDomain } from '../scripts/accounts.ts'
import type { Profile } from '../shared/types.ts'

const run = promisify(execFile)
test('provision CLI preview, existing accounts, guarded apply and interrupted recovery against loopback mock', async (t) => {
  const domains: SeedDomain[] = [...Array.from({ length: 13 }, (_, i) => ({
    id: randomUUID(), slug: 'domain_' + i, name: 'Domain ' + i,
  })), { id: randomUUID(), slug: 'military_relations', name: 'Military Relations' },
  { id: randomUUID(), slug: 'club_heads', name: 'Club Heads' }]
  const roster: AccountRoster = {
    club_head: { username: 'club_head', email: 'samarpana@pes.edu', display_name: 'Club Head' },
    domain_heads: Array.from({ length: 21 }, (_, i) => ({
      username: 'head_' + i, email: 'fixturehead' + i + '@gmail.com',
      display_name: 'Head ' + i, domain: domains[i % 14].slug,
    })),
  }
  const initial = generateAccounts(domains, roster).slice(0, 21)
  const users = initial.map((a) => ({ id: randomUUID(), email: a.email, email_confirmed_at: new Date().toISOString(),
    aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }))
  const profiles: Profile[] = initial.map(({ username, display_name, role, domain_id }, i) =>
    ({ id: users[i].id, username, display_name, role, domain_id }))
  const passwords = new Map(initial.map((a) => [a.email, a.password]))
  const beforeProfiles = structuredClone(profiles)
  const beforePasswords = new Map(passwords)
  let authCreates = 0, profileCreates = 0, failProfile = true
  const server = createServer(async (req, res) => {
    function json(status: number, data: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data))
    }
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : {}
    const route = new URL(req.url!, 'http://127.0.0.1').pathname
    if (req.method === 'GET' && route === '/rest/v1/domains') return json(200, domains)
    if (req.method === 'GET' && route === '/rest/v1/profiles') return json(200, profiles)
    if (req.method === 'GET' && route === '/auth/v1/admin/users') return json(200, { users, aud: 'authenticated' })
    if (req.method === 'POST' && route === '/auth/v1/admin/users') {
      authCreates++
      const user = { id: randomUUID(), email: body.email, email_confirmed_at: new Date().toISOString(),
        aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
      users.push(user); passwords.set(body.email, body.password)
      return json(200, user)
    }
    if (req.method === 'POST' && route === '/rest/v1/profiles') {
      if (failProfile) { failProfile = false; return json(500, { message: 'Simulated interruption' }) }
      profiles.push(body); profileCreates++; return json(201, {})
    }
    if (req.method === 'POST' && route === '/auth/v1/token' && passwords.get(body.email) === body.password) {
      const user = users.find((u) => u.email === body.email)
      return json(200, { access_token: 'mock-token', refresh_token: 'mock-refresh', expires_in: 3600, token_type: 'bearer', user })
    }
    if (req.method === 'POST' && route === '/auth/v1/logout') { res.writeHead(204); res.end(); return }
    return json(400, { message: 'Unexpected or denied mock request' })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const address = server.address()
  assert(address && typeof address === 'object')
  const project = 'http://127.0.0.1:' + address.port
  const folder = mkdtempSync(join(tmpdir(), 'smp-provision-integration-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  mkdirSync(join(folder, '.private'))
  writeFileSync(join(folder, '.private/account-roster.json'), JSON.stringify(roster))
  const credentials = join(folder, '.private/supabase-accounts.json')
  const script = fileURLToPath(new URL('../scripts/provision.ts', import.meta.url))
  const cli = (args: string[], confirmed = false) => run(process.execPath, ['--import', import.meta.resolve('tsx'), script, ...args], {
    cwd: folder, timeout: 30000,
    env: { ...process.env, FORCE_COLOR: '0', VITE_SUPABASE_URL: project, VITE_SUPABASE_PUBLISHABLE_KEY: 'mock-public',
      SUPABASE_SERVICE_ROLE_KEY: 'mock-admin', SMP_PROVISION_CONFIRM_PROJECT: confirmed ? project : '',
      NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' },
  })
  const preview = await cli([])
  assert.match(preview.stdout, /Verified existing profiles: 21/)
  assert.match(preview.stdout, /New\/recoverable profiles: 1/)
  assert(!existsSync(credentials))
  await assert.rejects(cli(['--apply']), /Apply requires/)
  assert.equal(authCreates, 0)
  // One simulated failure after Auth create; credentials are stored before creation.
  await assert.rejects(cli(['--apply'], true), /Profile insert failed/)
  assert.equal(authCreates, 1)
  assert.equal(profiles.length, 21)
  const stored = readFileSync(credentials, 'utf8')
  assert.equal(JSON.parse(stored).accounts.length, 1)
  const retry = await cli([])
  assert.match(retry.stdout, /Would recover/)
  await cli(['--apply'], true)
  assert.equal(authCreates, 1)
  assert.equal(profileCreates, 1)
  assert.equal(profiles.length, 22)
  assert.deepEqual(profiles.slice(0, 21), beforeProfiles)
  for (const [email, password] of beforePasswords) assert.equal(passwords.get(email), password)
  assert.equal(readFileSync(credentials, 'utf8'), stored)
  assert.match((await cli([])).stdout, /Verified existing profiles: 22/)
})
