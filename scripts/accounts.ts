import { randomBytes, randomInt } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, renameSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Domain, Profile } from '../shared/types.ts'

export type AccountIdentity = Omit<Profile, 'id'> & { email: string }
export type Account = AccountIdentity & { password: string }
export type SeedDomain = Domain & { slug: string }
export type RosterPerson = {
  username: string
  email: string
  display_name: string
  domain?: string
  pending?: boolean
}
export type AccountRoster = { club_head: RosterPerson; domain_heads: RosterPerson[] }
export const CLUB_EMAIL = 'samarpana@pes.edu'

function password(): string {
  const parts = [...randomBytes(20).toString('base64url'), 'A', 'b', '7', '!']
  for (let i = parts.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[parts[i], parts[j]] = [parts[j], parts[i]]
  }
  return parts.join('')
}

export const newAccount = (identity: AccountIdentity): Account => ({ ...identity, password: password() })

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email) &&
    !email.includes('..') && !email.startsWith('.') && !email.split('@')[0].endsWith('.')
}

export function canonicalEmail(email: string): string {
  const [local, domain] = email.trim().toLowerCase().split('@')
  return domain === 'gmail.com' ? local.replace(/\./g, '').split('+')[0] + '@gmail.com' : local + '@' + domain
}

// Synthetic suffix accounts are ONLY for the loopback demo/unit tests.
function rosterFromSuffix(domains: SeedDomain[], suffix: string): AccountRoster {
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(suffix)) throw new Error('Invalid demo/test suffix.')
  return {
    club_head: { username: 'club_head', email: 'club_head@' + suffix, display_name: 'Club Head' },
    domain_heads: domains.filter((d) => d.slug !== 'club_heads').map((d) => ({
      username: d.slug + '_head', email: d.slug + '_head@' + suffix,
      display_name: d.name + ' Head', domain: d.slug,
    })),
  }
}

export function validateRoster(domains: SeedDomain[], input: AccountRoster | string) {
  const synthetic = typeof input === 'string'
  const roster = synthetic ? rosterFromSuffix(domains, input) : input
  const domainMap = new Map(domains.filter((d) => d.slug !== 'club_heads').map((d) => [d.slug, d]))
  if (!domainMap.size) throw new Error('No normal domains. Run the Supabase migrations and seed first.')
  if (!roster?.club_head || !Array.isArray(roster.domain_heads) || !roster.domain_heads.length)
    throw new Error('Roster must include the shared club account and domain heads.')
  const usernames = new Set<string>()
  const emails = new Set<string>()
  const identities: AccountIdentity[] = []
  const pending: RosterPerson[] = []
  const covered = new Set<string>()
  for (const [person, isClubHead] of [
    [roster.club_head, true] as const,
    ...roster.domain_heads.map((p) => [p, false] as const),
  ]) {
    if (!person || typeof person.username !== 'string' || !/^[a-z][a-z0-9_]*$/.test(person.username))
      throw new Error('Invalid username in account roster.')
    if (usernames.has(person.username)) throw new Error('Duplicate username: ' + person.username)
    usernames.add(person.username)
    if (typeof person.display_name !== 'string' || !person.display_name.trim() || person.display_name.trim().length > 100)
      throw new Error('Invalid display name for ' + person.username)
    const domain = isClubHead ? null : domainMap.get(person.domain ?? '')
    if (isClubHead && person.domain) throw new Error('Club Head must not have a domain assignment.')
    if (!isClubHead && !domain) throw new Error('Unknown domain for ' + person.username)
    if (person.pending !== undefined && typeof person.pending !== 'boolean')
      throw new Error('Invalid pending flag for ' + person.username)
    if (person.pending) {
      if (isClubHead || person.email !== '') throw new Error('Only a domain head with an empty email may be pending.')
      pending.push(person)
      continue
    }
    if (typeof person.email !== 'string') throw new Error('Missing email for ' + person.username)
    const email = person.email.trim().toLowerCase()
    if (!validEmail(email)) throw new Error('Invalid email address for ' + person.username)
    if (!synthetic && isClubHead && email !== CLUB_EMAIL)
      throw new Error('Club Head must use ' + CLUB_EMAIL + '.')
    if (!synthetic && !isClubHead && (!email.endsWith('@gmail.com') || !/^[a-z0-9]+@gmail\.com$/.test(canonicalEmail(email))))
      throw new Error('Domain Heads must use their personal Gmail addresses.')
    const canonical = canonicalEmail(email)
    if (emails.has(canonical)) throw new Error('Duplicate email account: ' + email)
    emails.add(canonical)
    if (domain) covered.add(domain.slug)
    identities.push({
      username: person.username, email, display_name: person.display_name.trim(),
      role: isClubHead ? 'club_head' : 'domain_head', domain_id: domain?.id ?? null,
    })
  }
  return { identities, pending, uncoveredDomains: [...domainMap.keys()].filter((slug) => !covered.has(slug)) }
}

export function generateAccounts(domains: SeedDomain[], roster: AccountRoster | string): Account[] {
  return validateRoster(domains, roster).identities.map(newAccount)
}

export function savePrivateAccounts(file: string, project: string, accounts: Account[]): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = file + '.' + randomBytes(8).toString('hex') + '.tmp'
  try {
    writeFileSync(temporary, JSON.stringify({ project, accounts }, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    chmodSync(temporary, 0o600)
    renameSync(temporary, file)
    chmodSync(file, 0o600)
  } finally {
    rmSync(temporary, { force: true })
  }
}

export function loadPrivateAccounts(file: string, project: string): Account[] {
  if (!existsSync(file)) return []
  let saved: unknown
  try { saved = JSON.parse(readFileSync(file, 'utf8')) }
  catch { throw new Error('Private credentials file contains invalid JSON. Restore a valid backup before continuing.') }
  if (!saved || typeof saved !== 'object' || (saved as { project?: unknown }).project !== project)
    throw new Error('Private account file belongs to another project.')
  const accounts = (saved as { accounts?: unknown }).accounts
  if (!Array.isArray(accounts)) throw new Error('Private credentials file is malformed.')
  for (const account of accounts) {
    if (!account || typeof account !== 'object') throw new Error('Invalid private account.')
    const a = account as Partial<Account>
    if (typeof a.username !== 'string' || !/^[a-z][a-z0-9_]*$/.test(a.username) ||
        typeof a.email !== 'string' || !validEmail(a.email) || a.email !== a.email.trim().toLowerCase() ||
        typeof a.display_name !== 'string' || !a.display_name.trim() || a.display_name.trim().length > 100 ||
        typeof a.password !== 'string' || a.password.length < 20 ||
        (a.role !== 'club_head' && a.role !== 'domain_head') ||
        (a.role === 'club_head' ? a.domain_id !== null : typeof a.domain_id !== 'string' || !a.domain_id))
      throw new Error('Private credentials file contains invalid account data. Restore a valid backup.')
  }
  const list = accounts as Account[]
  if (new Set(list.map((a) => a.username)).size !== list.length ||
      new Set(list.map((a) => canonicalEmail(a.email))).size !== list.length ||
      new Set(list.map((a) => a.password)).size !== list.length)
    throw new Error('Private credentials file contains duplicate accounts.')
  return list
}

export function sameIdentity(a: AccountIdentity, b: AccountIdentity): boolean {
  return a.username === b.username && a.email === b.email && a.role === b.role &&
    a.domain_id === b.domain_id && a.display_name === b.display_name
}

export function checkSavedRoster(saved: Account[], expected: AccountIdentity[]) {
  for (const account of saved) {
    const current = expected.find((e) => e.username === account.username)
    if (!current || !sameIdentity(account, current))
      throw new Error('Existing account roster changed: ' + account.username + '. Review the private credentials file before continuing.')
  }
}

// Local demo only: preserve the synthetic passwords while adding fixture domains.
export function privateAccounts(file: string, project: string, domains: SeedDomain[], roster: AccountRoster | string): Account[] {
  const expected = validateRoster(domains, roster).identities
  const saved = loadPrivateAccounts(file, project)
  checkSavedRoster(saved, expected)
  const additions = expected.filter((e) => !saved.some((a) => a.username === e.username)).map(newAccount)
  const combined = [...saved, ...additions]
  if (additions.length) savePrivateAccounts(file, project, combined)
  return combined
}
