import { existsSync, readFileSync, mkdirSync, openSync, closeSync, unlinkSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadPrivateAccounts, newAccount, savePrivateAccounts, validateRoster, type AccountRoster } from './accounts.ts'
import { planProvisioning, type AuthAccount } from './provision-plan.ts'
import type { Profile } from '../shared/types.ts'

for (const file of ['.env.local', '.private/provision.env']) {
  if (existsSync(file)) process.loadEnvFile(file)
}
const url = process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const rosterFile = '.private/account-roster.json'
const credentialsFile = '.private/supabase-accounts.json'
const lockFile = '.private/provision.lock'
const args = process.argv.slice(2)
if (args.some((arg) => !['--apply', '--allow-incomplete'].includes(arg)))
  throw new Error('Use no argument for read-only preview, or --apply [--allow-incomplete].')
const apply = args.includes('--apply')
const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }

async function provision() {
  if (!url || !key || !publishableKey)
    throw new Error('Set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY.')
  const dest = new URL(url)
  if (dest.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(dest.hostname))
    throw new Error('Use HTTPS outside the local development stack.')
  if (apply && process.env.SMP_PROVISION_CONFIRM_PROJECT !== url)
    throw new Error('Apply requires SMP_PROVISION_CONFIRM_PROJECT to exactly match the intended Supabase URL.')
  if (!existsSync(rosterFile)) throw new Error('Missing .private/account-roster.json.')
  const roster = JSON.parse(readFileSync(rosterFile, 'utf8')) as AccountRoster
  let lock: number | undefined
  if (apply) {
    mkdirSync('.private', { recursive: true, mode: 0o700 })
    try { lock = openSync(lockFile, 'wx', 0o600) }
    catch { throw new Error('Another provision run may be active. Inspect the lock before manually removing it.') }
  }
  try {
    const admin = createClient(url, key, options)
    const { data: domains, error } = await admin.from('domains').select('id,slug,name').order('position')
    if (error || !domains?.length) throw new Error('Cannot read domains. Check URL, admin key and migrations.')
    if (domains.length !== 15 || !domains.some((d) => d.slug === 'club_heads' && d.name === 'Club Heads') ||
        !domains.some((d) => d.slug === 'military_relations' && d.name === 'Military Relations'))
      throw new Error('Expected 14 normal domains including Military Relations and the Club Heads checklist. Verify database metadata first.')
    const validated = validateRoster(domains, roster)
    if (!validated.identities.some((a) => a.role === 'domain_head'))
      throw new Error('No email-ready domain heads. Complete the approved roster first.')
    const saved = loadPrivateAccounts(credentialsFile, url)
    const profiles: Profile[] = []
    const authUsers: AuthAccount[] = []
    const pageSize = 100
    for (let page = 0; ; page++) {
      const result = await admin.from('profiles').select('id,username,display_name,role,domain_id')
        .order('id').range(page * pageSize, (page + 1) * pageSize - 1)
      if (result.error || !result.data) throw new Error('Cannot read profiles.')
      profiles.push(...result.data as Profile[])
      if (result.data.length < pageSize) break
    }
    for (let page = 1; ; page++) {
      const result = await admin.auth.admin.listUsers({ page, perPage: pageSize })
      if (result.error || !result.data) throw new Error('Cannot list Auth identities.')
      authUsers.push(...result.data.users)
      if (result.data.users.length < pageSize) break
    }
    const plan = planProvisioning(validated.identities, profiles, authUsers, saved)
    console.log('Verified existing profiles:', plan.existing.length)
    console.log('New/recoverable profiles:', plan.pending.length)
    console.log('Pending email addresses:', validated.pending.length)
    console.log('Domains without an email-ready head:', validated.uncoveredDomains.join(', ') || 'none')
    for (const p of plan.pending) console.log(p.existingAuthId ? 'Would recover:' : 'Would create:', p.identity.username)
    if (!apply) {
      console.log('PREVIEW ONLY — no credentials written and no accounts modified.')
      return
    }
    if (validated.uncoveredDomains.length && !args.includes('--allow-incomplete'))
      throw new Error('Uncovered domains. Complete the roster, or explicitly approve partial coverage with --allow-incomplete.')
    if (!plan.pending.length) { console.log('Nothing to provision. Existing passwords unchanged.'); return }
    // Save only credentials for new/recoverable accounts, before the first Auth write.
    const additions = plan.pending.filter((p) => !p.saved).map((p) => newAccount(p.identity))
    const credentials = [...saved, ...additions]
    if (additions.length) savePrivateAccounts(credentialsFile, url, credentials)
    for (const entry of plan.pending) {
      const account = credentials.find((a) => a.username === entry.identity.username)!
      const { email, password, ...profile } = account
      let id: string | undefined
      if (entry.existingAuthId) {
        const client = createClient(url, publishableKey, options)
        const login = await client.auth.signInWithPassword({ email, password })
        if (login.data.user?.id) await client.auth.signOut({ scope: 'local' })
        if (login.error || login.data.user?.id !== entry.existingAuthId)
          throw new Error('Cannot prove interrupted Auth account ownership for ' + profile.username + '. No password changed.')
        id = entry.existingAuthId
      } else {
        const result = await admin.auth.admin.createUser({
          email, password, email_confirm: true, user_metadata: { display_name: profile.display_name },
        })
        if (result.error || !result.data.user?.id)
          throw new Error('Auth could not create ' + profile.username + '. Keep private credentials and rerun preflight.')
        id = result.data.user.id
      }
      // Insert only; never upsert a profile or change an existing role/password.
      const result = await admin.from('profiles').insert({ id, ...profile })
      if (result.error) throw new Error('Profile insert failed for ' + profile.username + '. Keep private credentials and retry after preview.')
      console.log('Created:', profile.username)
    }
    console.log('Done. Private credentials are stored in ' + credentialsFile + '.')
  } finally {
    if (lock !== undefined) {
      closeSync(lock)
      unlinkSync(lockFile)
    }
  }
}
provision().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Provisioning failed. Check configuration.')
  process.exitCode = 1
})
