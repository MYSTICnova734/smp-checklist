import { canonicalEmail, checkSavedRoster, type Account, type AccountIdentity } from './accounts.ts'
import type { Profile } from '../shared/types.ts'

export type AuthAccount = { id: string; email?: string; email_confirmed_at?: string }
export type PendingAccount = { identity: AccountIdentity; saved?: Account; existingAuthId?: string }

// Pure read-only preflight, usable with mock snapshots. Never generate credentials
// for already-approved users, and never attach an unrelated existing Auth identity.
export function planProvisioning(
  expected: AccountIdentity[], profiles: Profile[], authUsers: AuthAccount[], saved: Account[],
) {
  checkSavedRoster(saved, expected)
  const byUsername = new Map(profiles.map((p) => [p.username, p]))
  const authById = new Map(authUsers.map((u) => [u.id, u]))
  for (const profile of profiles) {
    if (!expected.some((a) => a.username === profile.username))
      throw new Error('Existing profile is missing from the approved roster: ' + profile.username)
  }
  const existing: AccountIdentity[] = []
  const pending: PendingAccount[] = []
  for (const identity of expected) {
    const profile = byUsername.get(identity.username)
    const emailMatches = authUsers.filter((u) => u.email && canonicalEmail(u.email) === canonicalEmail(identity.email))
    if (emailMatches.length > 1) throw new Error('Conflicting Auth email aliases: ' + identity.username)
    const auth = emailMatches[0]
    if (profile) {
      const linked = authById.get(profile.id)
      if (profile.role !== identity.role || profile.domain_id !== identity.domain_id ||
          profile.display_name !== identity.display_name)
        throw new Error('Existing profile role, domain or name conflict: ' + identity.username)
      if (!linked || linked.id !== auth?.id || linked.email?.trim().toLowerCase() !== identity.email || !linked.email_confirmed_at)
        throw new Error('Existing profile/Auth email or confirmation conflict: ' + identity.username)
      existing.push(identity)
      continue
    }
    const credentials = saved.find((a) => a.username === identity.username)
    if (auth && (auth.email?.trim().toLowerCase() !== identity.email || !auth.email_confirmed_at ||
        profiles.some((p) => p.id === auth.id) || !credentials))
      throw new Error('Existing Auth account cannot be safely linked: ' + identity.username + '. Review it manually; no password will be reset.')
    // A verified saved password will be required to recover an orphan on apply.
    pending.push({ identity, saved: credentials, existingAuthId: auth?.id })
  }
  return { existing, pending }
}
