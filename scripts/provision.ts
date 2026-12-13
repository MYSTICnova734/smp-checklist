import { existsSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { privateAccounts } from './accounts.ts'

for (const file of ['.env.local', '.private/provision.env']) {
  if (existsSync(file)) process.loadEnvFile(file)
}
const url = process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const suffix = process.env.VITE_LOGIN_DOMAIN || 'heads.example.org'
const file = '.private/supabase-accounts.json'
const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }

async function provision() {
  if (!url || !key || !process.env.VITE_SUPABASE_PUBLISHABLE_KEY)
    throw new Error('Set .env.local and .private/provision.env as described in README.md.')
  const dest = new URL(url)
  if (dest.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(dest.hostname))
    throw new Error('Use HTTPS outside the local development stack.')
  const admin = createClient(url, key, options)
  const { data: domains, error } = await admin.from('domains').select('id,slug,name').order('position')
  if (error) throw new Error('Cannot read domains. Check the URL, admin key and migration.')
  if (!existsSync(file)) {
    const existing = await admin.from('profiles').select('id').limit(1)
    if (existing.error || existing.data.length)
      throw new Error(
        'Check profiles and restore the original private file before provisioning existing accounts.',
      )
  }
  const accounts = privateAccounts(file, url, domains, suffix)
  let created = 0
  for (const account of accounts) {
    const { email, password, ...profile } = account
    const current = await admin
      .from('profiles')
      .select('id,role,domain_id')
      .eq('username', profile.username)
      .maybeSingle()
    if (current.error) throw new Error('Cannot read profiles. Check the migration and admin key.')
    if (current.data) {
      if (current.data.role !== profile.role || current.data.domain_id !== profile.domain_id)
        throw new Error('Role conflict for ' + profile.username + '. No existing roles changed.')
      console.log('Already exists, credentials unchanged:', profile.username)
      continue
    }
    const result = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: profile.display_name },
    })
    let id = result.data.user?.id
    // Recover only an account we can sign into with the saved password.
    // Never link an existing, unverified email to a new privileged profile.
    if (!id && ['email_exists', 'user_already_exists'].includes(result.error?.code ?? '')) {
      const userClient = createClient(url, process.env.VITE_SUPABASE_PUBLISHABLE_KEY, options)
      const login = await userClient.auth.signInWithPassword({ email, password })
      id = login.data.user?.id
      if (id) await userClient.auth.signOut({ scope: 'local' })
    }
    if (!id)
      throw new Error(
        'Auth could not create ' +
          profile.username +
          ' (' +
          (result.error?.code ?? result.error?.status ?? 'connection error') +
          '). Check settings and existing users.',
      )
    const saved = await admin.from('profiles').insert({ id, ...profile })
    if (saved.error)
      throw new Error(
        'Profile insert failed for ' + profile.username + '. Keep the private file and retry.',
      )
    created++
  }
  console.log('Created ' + created + ' profiles. Private credentials for new accounts are in ' + file)
}
provision().catch((e) => {
  console.error(e instanceof Error ? e.message : 'Provisioning failed. Check configuration.')
  process.exitCode = 1
})
