import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Account } from '../scripts/accounts'

const local = process.env.SMP_LOCAL_STACK === '1'
const demoAccounts = () =>
  JSON.parse(readFileSync('.private/test/demo-accounts.json', 'utf8')).accounts as Account[]

async function mintDemoLink(
  baseURL: string,
  email: string,
  type: 'invite' | 'recovery',
  expired = false,
) {
  const res = await fetch(baseURL + '/__demo/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, type, expired }),
  })
  expect(res.ok).toBe(true)
  const data = (await res.json()) as { url: string }
  return data.url
}

test('invite signup, reused/expired links, password recovery, and unapproved denial', async ({
  page,
  baseURL,
}) => {
  test.skip(local || !baseURL, 'Demo auth fixture only')
  const tech = demoAccounts().find((a) => a.username === 'tech_head')!
  const club = demoAccounts().find((a) => a.username === 'club_head')!

  // 1. Invite flow for a domain head -> prefetch button -> set password -> straight into workspace.
  const inviteUrl = await mintDemoLink(baseURL!, tech.email, 'invite')
  await page.goto(inviteUrl)
  await expect(page.getByRole('heading', { name: 'Finish signup' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText(tech.email)).toBeVisible()
  await expect(page).toHaveURL(/\/$/)

  // Password mismatch and short password validation.
  await page.getByLabel('New password').fill('short')
  await page.getByLabel('Confirm password').fill('short')
  await page.getByRole('button', { name: 'Set password and continue' }).click()
  await expect(page.getByRole('alert')).toContainText('8 characters')

  await page.getByLabel('New password').fill('TechNewPass!1')
  await page.getByLabel('Confirm password').fill('TechNewPass!2')
  await page.getByRole('button', { name: 'Set password and continue' }).click()
  await expect(page.getByRole('alert')).toContainText('do not match')

  await page.getByLabel('New password').fill('TechNewPass!1')
  await page.getByLabel('Confirm password').fill('TechNewPass!1')
  await page.getByRole('button', { name: 'Set password and continue' }).click()
  await expect(page.getByRole('heading', { name: 'Tech checklist' })).toBeVisible()

  // Log out and sign in with the newly chosen password.
  await page.getByRole('button', { name: 'Log out' }).click()
  await page.getByLabel('Username or email').fill(tech.email)
  await page.getByLabel('Password').fill('TechNewPass!1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Tech checklist' })).toBeVisible()
  await page.getByRole('button', { name: 'Log out' }).click()

  // 2. Reusing the consumed invite link fails cleanly.
  await page.goto(inviteUrl)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Invite link unavailable' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText(/expired or was already used/i)

  // 3. Error hash callback (e.g. Supabase otp_expired) fails cleanly and strips URL.
  await page.goto(
    baseURL! + '/auth/callback#error=access_denied&error_code=otp_expired&type=invite',
  )
  await expect(page.getByRole('heading', { name: 'Invite link unavailable' })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)

  // 4. Expired token_hash link fails cleanly.
  const expiredUrl = await mintDemoLink(baseURL!, tech.email, 'invite', true)
  await page.goto(expiredUrl)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Invite link unavailable' })).toBeVisible()

  // 5. Forgot password shows neutral confirmation for both known and unknown emails.
  await page.getByRole('button', { name: 'Request a new reset link' }).click()
  await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible()
  await page.getByLabel('Email').fill('nobody@demo.example.org')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('status')).toContainText('If an account exists for that email')
  await page.getByRole('button', { name: 'Back to sign in' }).click()

  // 6. Recovery link for club head -> reset password -> straight into all 13 domains -> re-login.
  const recoveryUrl = await mintDemoLink(baseURL!, club.email, 'recovery')
  await page.goto(recoveryUrl)
  await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('New password').fill('ClubNewPass!2')
  await page.getByLabel('Confirm password').fill('ClubNewPass!2')
  await page.getByRole('button', { name: 'Save new password' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(13)
  await page.getByRole('button', { name: 'Log out' }).click()

  await page.getByLabel('Username or email').fill(club.email)
  await page.getByLabel('Password').fill('ClubNewPass!2')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(13)
  await page.getByRole('button', { name: 'Log out' }).click()

  // 7. Unapproved email (auth user with no public.profiles row) is denied cleanly.
  const unapprovedUrl = await mintDemoLink(baseURL!, 'outsider@demo.example.org', 'invite')
  await page.goto(unapprovedUrl)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('New password').fill('OutsiderPass!3')
  await page.getByLabel('Confirm password').fill('OutsiderPass!3')
  await page.getByRole('button', { name: 'Set password and continue' }).click()
  await expect(page.getByRole('heading', { name: 'Access pending' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('not approved')
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  // Restore original demo passwords so other specs in the same server run can sign in normally.
  for (const account of [tech, club]) {
    const restoreUrl = await mintDemoLink(baseURL!, account.email, 'recovery')
    await page.goto(restoreUrl)
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('New password').fill(account.password)
    await page.getByLabel('Confirm password').fill(account.password)
    await page.getByRole('button', { name: 'Save new password' }).click()
    await page.getByRole('button', { name: 'Log out' }).click()
  }
})
