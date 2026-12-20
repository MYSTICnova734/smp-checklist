import { existsSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { privateAccounts, type AccountRoster } from './accounts.ts'

for (const file of ['.env.local', '.private/provision.env']) {
  if (existsSync(file)) process.loadEnvFile(file)
}

const url = process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY

const rosterFile = '.private/account-roster.json'
const credentialsFile = '.private/supabase-accounts.json'

const args = process.argv.slice(2)

if (args.some((arg) => arg !== '--apply')) {
  throw new Error('Unknown argument. Use no argument for preview or --apply to provision.')
}

const apply = args.includes('--apply')

const options = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
}

async function provision() {
  if (!url || !key || !publishableKey) {
    throw new Error(
      'Set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY.',
    )
  }

  if (!existsSync(rosterFile)) {
    throw new Error('Missing .private/account-roster.json.')
  }

  const dest = new URL(url)

  if (
    dest.protocol !== 'https:' &&
    !['localhost', '127.0.0.1'].includes(dest.hostname)
  ) {
    throw new Error('Use HTTPS outside the local development stack.')
  }

  const roster = JSON.parse(
    readFileSync(rosterFile, 'utf8'),
  ) as AccountRoster

  const admin = createClient(url, key, options)

  const { data: domains, error } = await admin
    .from('domains')
    .select('id,slug,name')
    .order('position')

  if (error || !domains?.length) {
    throw new Error(
      'Cannot read domains. Check the URL, admin key and migrations.',
    )
  }

  if (!existsSync(credentialsFile)) {
    const existing = await admin.from('profiles').select('id').limit(1)

    if (existing.error || existing.data.length) {
      throw new Error(
        'Profiles already exist but the private credentials file is missing. Restore the original file before continuing.',
      )
    }
  }

  // Generates credentials once and preserves them for the apply step.
  const accounts = privateAccounts(
    credentialsFile,
    url,
    domains,
    roster,
  )

  const pending = []

  console.log('\nChecking existing profiles...\n')

  for (const account of accounts) {
    const current = await admin
      .from('profiles')
      .select('id,role,domain_id')
      .eq('username', account.username)
      .maybeSingle()

    if (current.error) {
      throw new Error(
        'Cannot read profile for ' + account.username + '. Check migrations and admin key.',
      )
    }

    if (current.data) {
      if (
        current.data.role !== account.role ||
        current.data.domain_id !== account.domain_id
      ) {
        throw new Error(
          'Role or domain conflict for ' +
            account.username +
            '. No existing roles changed.',
        )
      }

      console.log('Already exists:', account.username)
      continue
    }

    pending.push(account)
    console.log(
      'Would create:',
      account.username,
      '(' + account.role + ')',
    )
  }

  console.log('\n----------------------------------------')
  console.log('Accounts in roster:', accounts.length)
  console.log('Already existing:', accounts.length - pending.length)
  console.log('To create:', pending.length)
  console.log('----------------------------------------\n')

  if (!apply) {
    console.log('PREVIEW ONLY — no Supabase accounts were created.')
    console.log('Private credentials saved locally in:', credentialsFile)
    console.log('\nReview the roster before running with --apply.')
    return
  }

  if (!pending.length) {
    console.log('Nothing to provision.')
    return
  }

  console.log('Applying account provisioning...\n')

  let created = 0

  for (const account of pending) {
    const { email, password, ...profile } = account

    const result = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        display_name: profile.display_name,
      },
    })

    let id = result.data.user?.id

    // Recover only an account we can sign into with the saved password.
    // Never link an existing, unverified email to a new privileged profile.
    if (
      !id &&
      ['email_exists', 'user_already_exists'].includes(
        result.error?.code ?? '',
      )
    ) {
      const userClient = createClient(
        url,
        publishableKey,
        options,
      )

      const login = await userClient.auth.signInWithPassword({
        email,
        password,
      })

      id = login.data.user?.id

      if (id) {
        await userClient.auth.signOut({ scope: 'local' })
      }
    }

    if (!id) {
      throw new Error(
        'Auth could not create ' +
          profile.username +
          ' (' +
          (result.error?.code ?? result.error?.status ?? 'connection error') +
          '). Check settings and existing users.',
      )
    }

    const saved = await admin
      .from('profiles')
      .insert({ id, ...profile })

    if (saved.error) {
      throw new Error(
        'Profile insert failed for ' +
          profile.username +
          '. Keep the private credentials file and retry.',
      )
    }

    created++
    console.log('Created:', profile.username)
  }

  console.log(
    '\nCreated ' +
      created +
      ' profiles. Private credentials are stored in ' +
      credentialsFile,
  )
}

provision().catch((error) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Provisioning failed. Check configuration.',
  )
  process.exitCode = 1
})