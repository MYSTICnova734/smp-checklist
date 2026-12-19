import { randomBytes, randomInt } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Domain, Profile } from '../shared/types.ts'

export type Account = Omit<Profile, 'id'> & { email: string; password: string }
export type SeedDomain = Domain & { slug: string }

export function generateAccounts(domains: SeedDomain[], suffix: string): Account[] {
  // The Club Heads checklist is for existing club head accounts.
  const domainHeadDomains = domains.filter((domain) => domain.slug !== 'club_heads')
  if (!domainHeadDomains.length) throw new Error('No domains. Run supabase/seed.sql first.')
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(suffix)) throw new Error('Check VITE_LOGIN_DOMAIN.')
  return [null, ...domainHeadDomains].map((domain) => {
    const username = (domain?.slug ?? 'club') + '_head'
    // Include each character class and at least 160 random bits.
    const parts = [...randomBytes(20).toString('base64url'), 'A', 'b', '7', '!']
    for (let i = parts.length - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[parts[i], parts[j]] = [parts[j], parts[i]]
    }
    return {
      domain_id: domain?.id ?? null,
      role: domain ? 'domain_head' : 'club_head',
      display_name: (domain?.name ?? 'Club') + ' Head',
      username,
      email: username + '@' + suffix,
      password: parts.join(''),
    }
  })
}

// Write before provisioning so an interrupted run can safely resume.
// Refuse to reuse credentials for another project or a different set of domains.
export function privateAccounts(
  file: string,
  project: string,
  domains: SeedDomain[],
  suffix: string,
): Account[] {
  const expected = generateAccounts(domains, suffix)
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, JSON.stringify({ project, accounts: expected }, null, 2) + '\n', {
      mode: 0o600,
      flag: 'wx',
    })
  }
  chmodSync(file, 0o600)
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  const accounts: Account[] = saved.accounts
  if (
    saved.project !== project ||
    accounts?.length !== expected.length ||
    !expected.every((e) =>
      accounts.some(
        (a) =>
          a.email === e.email &&
          a.username === e.username &&
          a.domain_id === e.domain_id &&
          a.role === e.role &&
          a.password?.length >= 20,
      ),
    ) ||
    new Set(accounts.map((a) => a.password)).size !== accounts.length
  )
    throw new Error('Private account file does not match this project. Check the setup guide.')
  return accounts
}
