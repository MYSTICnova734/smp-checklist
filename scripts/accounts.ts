import { randomBytes, randomInt } from 'node:crypto'
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  chmodSync,
  renameSync,
} from 'node:fs'
import { dirname } from 'node:path'
import type { Domain, Profile } from '../shared/types.ts'

export type Account = Omit<Profile, 'id'> & {
  email: string
  password: string
}

export type SeedDomain = Domain & { slug: string }

export type RosterPerson = {
  username: string
  email: string
  display_name: string
  domain?: string
}

export type AccountRoster = {
  club_head: RosterPerson
  domain_heads: RosterPerson[]
}

function password(): string {
  const parts = [...randomBytes(20).toString('base64url'), 'A', 'b', '7', '!']

  for (let i = parts.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[parts[i], parts[j]] = [parts[j], parts[i]]
  }

  return parts.join('')
}

function canonicalEmail(email: string): string {
  const [local, domain] = email.toLowerCase().split('@')

  if (domain === 'gmail.com') {
    return local.replace(/\./g, '').split('+')[0] + '@gmail.com'
  }

  return local + '@' + domain
}

function rosterFromSuffix(
  domains: SeedDomain[],
  suffix: string,
): AccountRoster {
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(suffix)) {
    throw new Error('Check VITE_LOGIN_DOMAIN.')
  }

  const domainHeads = domains.filter(
    (domain) => domain.slug !== 'club_heads',
  )

  return {
    club_head: {
      username: 'club_head',
      email: 'club_head@' + suffix,
      display_name: 'Club Head',
    },
    domain_heads: domainHeads.map((domain) => ({
      username: domain.slug + '_head',
      email: domain.slug + '_head@' + suffix,
      display_name: domain.name + ' Head',
      domain: domain.slug,
    })),
  }
}

export function generateAccounts(
  domains: SeedDomain[],
  rosterInput: AccountRoster | string,
): Account[] {
  const usingLegacySuffix = typeof rosterInput === 'string'

  const roster = usingLegacySuffix
    ? rosterFromSuffix(domains, rosterInput)
    : rosterInput

  const domainMap = new Map(
    domains
      .filter((domain) => domain.slug !== 'club_heads')
      .map((domain) => [domain.slug, domain]),
  )

  if (!domainMap.size) {
    throw new Error('No domains. Run the Supabase migrations and seed first.')
  }

  if (!roster?.club_head || !Array.isArray(roster.domain_heads)) {
    throw new Error('Invalid account roster.')
  }

  const entries = [
    {
      person: roster.club_head,
      domain: null as SeedDomain | null,
      isClubHead: true,
    },
    ...roster.domain_heads.map((person) => ({
      person,
      domain: domainMap.get(person?.domain ?? '') ?? null,
      isClubHead: false,
    })),
  ]

  const usernames = new Set<string>()
  const emails = new Set<string>()

  for (const { person, domain, isClubHead } of entries) {
    if (
      !person ||
      typeof person.username !== 'string' ||
      !/^[a-z][a-z0-9_]*$/.test(person.username)
    ) {
      throw new Error('Invalid username in account roster.')
    }

    if (usernames.has(person.username)) {
      throw new Error('Duplicate username: ' + person.username)
    }
    usernames.add(person.username)

    if (typeof person.email !== 'string') {
      throw new Error('Missing email for ' + person.username)
    }

    const email = person.email.trim().toLowerCase()
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

    if (!validEmail) {
      throw new Error('Invalid email address for ' + person.username)
    }

    if (!usingLegacySuffix) {
      if (isClubHead && !email.endsWith('@pes.edu')) {
        throw new Error('Club Head must use the official @pes.edu email.')
      }

      if (!isClubHead && !email.endsWith('@gmail.com')) {
        throw new Error(
          'Domain Heads must use their personal Gmail addresses.',
        )
      }
    }

    const canonical = canonicalEmail(email)

    if (emails.has(canonical)) {
      throw new Error('Duplicate email account: ' + email)
    }
    emails.add(canonical)

    if (
      typeof person.display_name !== 'string' ||
      person.display_name.trim().length < 1 ||
      person.display_name.trim().length > 100
    ) {
      throw new Error('Invalid display name for ' + person.username)
    }

    if (isClubHead) {
      if (person.domain) {
        throw new Error('Club Head must not have a domain assignment.')
      }
    } else if (!domain || !domainMap.has(person.domain ?? '')) {
      throw new Error(
        'Unknown domain for ' + person.username + ': ' + person.domain,
      )
    }
  }

  return entries.map(({ person, domain, isClubHead }) => ({
    domain_id: domain?.id ?? null,
    role: isClubHead ? 'club_head' : 'domain_head',
    display_name: person.display_name.trim(),
    username: person.username,
    email: person.email.trim().toLowerCase(),
    password: password(),
  }))
}

function savePrivateFile(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })

  const temporary = file + '.tmp'
  writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', {
    mode: 0o600,
  })
  chmodSync(temporary, 0o600)
  renameSync(temporary, file)
  chmodSync(file, 0o600)
}

function validateSavedAccounts(value: unknown): Account[] {
  if (
    !value ||
    typeof value !== 'object' ||
    !Array.isArray((value as { accounts?: unknown }).accounts)
  ) {
    throw new Error(
      'Private credentials file is malformed. Restore a valid backup before continuing.',
    )
  }

  const accounts = (value as { accounts: unknown[] }).accounts

  for (const account of accounts) {
    if (!account || typeof account !== 'object') {
      throw new Error('Private credentials file contains an invalid account.')
    }

    const entry = account as Partial<Account>

    if (
      typeof entry.username !== 'string' ||
      !/^[a-z][a-z0-9_]*$/.test(entry.username) ||
      typeof entry.email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.email) ||
      typeof entry.display_name !== 'string' ||
      entry.display_name.trim().length < 1 ||
      typeof entry.password !== 'string' ||
      entry.password.length < 20 ||
      !['club_head', 'domain_head'].includes(entry.role ?? '') ||
      !(entry.domain_id === null || typeof entry.domain_id === 'string')
    ) {
      throw new Error(
        'Private credentials file contains incomplete or invalid account data. Restore a valid backup before continuing.',
      )
    }
  }

  const usernames = accounts.map(
    (account) => (account as Account).username,
  )
  const emails = accounts.map((account) =>
    canonicalEmail((account as Account).email),
  )
  const passwords = accounts.map(
    (account) => (account as Account).password,
  )

  if (
    new Set(usernames).size !== accounts.length ||
    new Set(emails).size !== accounts.length ||
    new Set(passwords).size !== accounts.length
  ) {
    throw new Error(
      'Private credentials file contains duplicate accounts. Restore a valid backup before continuing.',
    )
  }

  return accounts as Account[]
}

export function privateAccounts(
  file: string,
  project: string,
  domains: SeedDomain[],
  roster: AccountRoster | string,
): Account[] {
  const expected = generateAccounts(domains, roster)

  if (!existsSync(file)) {
    savePrivateFile(file, { project, accounts: expected })
    return expected
  }

  chmodSync(file, 0o600)

  let saved: unknown

  try {
    saved = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error(
      'Private credentials file contains invalid JSON. Restore a valid backup before continuing.',
    )
  }

  if (
    !saved ||
    typeof saved !== 'object' ||
    (saved as { project?: unknown }).project !== project
  ) {
    throw new Error('Private account file belongs to another project.')
  }

  const accounts = validateSavedAccounts(saved)
  const savedByUsername = new Map(
    accounts.map((account) => [account.username, account]),
  )

  for (const account of accounts) {
    const current = expected.find(
      (entry) => entry.username === account.username,
    )

    if (
      !current ||
      current.email !== account.email ||
      current.role !== account.role ||
      current.domain_id !== account.domain_id ||
      current.display_name !== account.display_name
    ) {
      throw new Error(
        'Existing account roster changed. Review the private credentials file before continuing.',
      )
    }
  }

  const additions = expected.filter(
    (entry) => !savedByUsername.has(entry.username),
  )

  const combined = [...accounts, ...additions]

  if (
    new Set(combined.map((account) => account.username)).size !==
      combined.length ||
    new Set(combined.map((account) => canonicalEmail(account.email))).size !==
      combined.length ||
    new Set(combined.map((account) => account.password)).size !==
      combined.length
  ) {
    throw new Error('Duplicate account details detected.')
  }

  if (additions.length) {
    savePrivateFile(file, { project, accounts: combined })
  }

  return combined
}