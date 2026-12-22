import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { validateRoster, generateAccounts, privateAccounts, loadPrivateAccounts, savePrivateAccounts, type AccountRoster, type SeedDomain, type Account } from '../scripts/accounts.ts'
import { planProvisioning, type AuthAccount } from '../scripts/provision-plan.ts'
import type { Profile } from '../shared/types.ts'

const domains: SeedDomain[] = [
  ...Array.from({ length: 13 }, (_, i) => ({ id: 'id' + i, name: 'Domain ' + i, slug: 'domain_' + i })),
  { id: 'military', name: 'Military Relations', slug: 'military_relations' },
  { id: 'private', name: 'Club Heads', slug: 'club_heads' },
]
const roster = (): AccountRoster => ({
  club_head: { username: 'shared_club', display_name: 'Club Head', email: 'samarpana@pes.edu' },
  domain_heads: Array.from({ length: 20 }, (_, i) => ({
    username: 'test_head_' + i, display_name: 'Test Head ' + i, email: 'fixturehead' + i + '@gmail.com',
    domain: domains[i % 14].slug,
  })),
})
const snapshot = (accounts: Account[]) => ({
  profiles: accounts.map(({ username, display_name, role, domain_id }, i): Profile =>
    ({ id: 'auth-' + i, username, display_name, role, domain_id })),
  auth: accounts.map((a, i): AuthAccount => ({ id: 'auth-' + i, email: a.email, email_confirmed_at: 'confirmed' })),
})

test('21-account roster has a single shared club identity, multiple heads per domain, military coverage', () => {
  const r = validateRoster(domains, roster())
  assert.equal(r.identities.length, 21)
  assert.equal(r.identities[0].email, 'samarpana@pes.edu')
  assert.equal(r.identities[0].domain_id, null)
  assert.equal(r.identities.filter((a) => a.domain_id === 'military').length, 1)
  assert.equal(r.identities.filter((a) => a.domain_id === 'id0').length, 2)
  assert.deepEqual(r.uncoveredDomains, [])
  const accounts = generateAccounts(domains, roster())
  assert.equal(new Set(accounts.map((a) => a.password)).size, 21)
})

test('rejects empty roster, wrong shared email, duplicate username/aliases, invalid email and domain', () => {
  const changes: Array<(r: AccountRoster) => void> = [
    (r) => { r.domain_heads = [] },
    (r) => { r.club_head.email = 'other@pes.edu' },
    (r) => { r.domain_heads[1].username = r.domain_heads[0].username },
    (r) => { r.domain_heads[1].email = 'fixture.head0+alias@gmail.com' },
    (r) => { r.domain_heads[0].email = 'not-email' },
    (r) => { r.domain_heads[0].domain = 'unknown' },
    (r) => { r.domain_heads[0].domain = 'club_heads' },
    (r) => { r.domain_heads[0].email = '' },
    (r) => { r.domain_heads[0].email = 'head@pes.edu' },
  ]
  for (const change of changes) {
    const r = roster(); change(r)
    assert.throws(() => validateRoster(domains, r))
  }
})

test('pending email is explicit, excluded from account creation, and uncovered domains reported', () => {
  const r = roster()
  r.domain_heads[13].email = ''
  r.domain_heads[13].pending = true
  const validated = validateRoster(domains, r)
  assert.equal(validated.identities.length, 20)
  assert.equal(validated.pending.length, 1)
  assert.deepEqual(validated.uncoveredDomains, ['military_relations'])
  r.domain_heads[13].pending = false
  assert.throws(() => validateRoster(domains, r))
})

test('adds accounts without changing saved credentials; rejects corrupted or mismatched files', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'smp-accounts-'))
  t.after(() => rmSync(folder, { force: true, recursive: true }))
  const file = join(folder, 'accounts.json')
  const r = roster()
  r.domain_heads.pop()
  const before = privateAccounts(file, 'test-project', domains, r)
  const after = privateAccounts(file, 'test-project', domains, roster())
  assert.deepEqual(after.slice(0, before.length), before)
  assert.equal(after.length, 21)
  assert.throws(() => loadPrivateAccounts(file, 'other-project'))
  const contents = readFileSync(file, 'utf8')
  assert.throws(() => privateAccounts(file, 'test-project', domains, r))
  assert.equal(readFileSync(file, 'utf8'), contents)
  writeFileSync(file, '{')
  assert.throws(() => loadPrivateAccounts(file, 'test-project'))
  savePrivateAccounts(file, 'test-project', [after[0], after[0]])
  assert.throws(() => loadPrivateAccounts(file, 'test-project'))
})

test('preflight preserves 21 existing accounts even without a private credential file', () => {
  const all = generateAccounts(domains, roster())
  const { profiles, auth } = snapshot(all)
  const plan = planProvisioning(all, profiles, auth, [])
  assert.equal(plan.existing.length, 21)
  assert.equal(plan.pending.length, 0)
  const partial = snapshot(all.slice(0, 20))
  const add = planProvisioning(all, partial.profiles, partial.auth, [])
  assert.equal(add.existing.length, 20)
  assert.equal(add.pending.length, 1)
  assert.equal(add.pending[0].saved, undefined)
})

test('preflight refuses mismatched or missing Auth accounts and unlisted profiles', () => {
  const all = generateAccounts(domains, roster())
  const { profiles, auth } = snapshot(all)
  assert.throws(() => planProvisioning(all, profiles, auth.slice(1), []), /Auth email/)
  assert.throws(() => planProvisioning(all, [{ ...profiles[0], role: 'domain_head' }, ...profiles.slice(1)], auth, []), /conflict/)
  assert.throws(() => planProvisioning(all, profiles, [{ ...auth[0], email: 'other@pes.edu' }, ...auth.slice(1)], []), /Auth email/)
  assert.throws(() => planProvisioning(all.slice(0, -1), profiles, auth, []), /missing from/)
})

test('interrupted Auth creation can be recovered only with matching saved credential identity', () => {
  const all = generateAccounts(domains, roster())
  const { profiles, auth } = snapshot(all)
  const orphan = all.at(-1)!
  assert.throws(() => planProvisioning(all, profiles.slice(0, -1), auth, []), /cannot be safely linked/)
  const plan = planProvisioning(all, profiles.slice(0, -1), auth, [orphan])
  assert.equal(plan.pending[0].existingAuthId, auth.at(-1)!.id)
  assert.equal(plan.pending[0].saved?.password, orphan.password)
  assert.throws(() => planProvisioning(all, profiles.slice(0, -1), auth, [{ ...orphan, domain_id: 'wrong' }]), /roster changed/)
})
