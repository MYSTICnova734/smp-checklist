import { test, expect, type Page } from '@playwright/test'
import { readFileSync, copyFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import type { Account } from '../scripts/accounts'

const local = process.env.SMP_LOCAL_STACK === '1'
const output = process.env.SMP_TEST_ARTIFACTS
const accounts = () =>
  JSON.parse(
    readFileSync(local ? '.private/supabase-accounts.json' : '.private/test/demo-accounts.json', 'utf8'),
  ).accounts as Account[]
const login = async (page: Page, username: string, byEmail = false) => {
  const a = accounts().find((a) => a.username === username)!
  await page.getByLabel('Username or email').fill(byEmail ? a.email : a.username)
  await page.getByLabel('Password').fill(a.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible()
}
const capture = async (page: Page, name: string) => {
  if (output) await page.screenshot({ path: output + '/' + name + '.png', fullPage: true })
}
async function download(page: Page, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: /Download Word/ }).click(),
  ])
  expect(file.suggestedFilename()).toMatch(/\.docx$/)
  const path = await file.path()
  if (output) copyFileSync(path, output + '/' + name + '.docx')
  const entries = unzipSync(readFileSync(path))
  expect(strFromU8(entries['word/footer1.xml'])).toContain('PAGE')
  const xml = strFromU8(entries['word/document.xml'])
  expect(xml).not.toMatch(/2037|2038|deadline|completed by/i)
  return xml
}
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

test('sign-in, both roles, complete checklist lifecycle and editable downloads', async ({
  page,
  browser,
  baseURL,
}) => {
  const errors: string[] = []
  if (output)
    page.on('console', (m) => {
      if (m.type() === 'error') console.warn(m.text().slice(0, 260))
    })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await capture(page, 'login')
  await page.getByLabel('Username or email').fill('tech_head')
  await page.getByLabel('Password').fill('invalid-example')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Incorrect')
  await login(page, 'tech_head')
  await expect(page.getByRole('heading', { name: 'Tech checklist' })).toBeVisible()
  await expect(page.getByText('Generate Consolidated Report')).toHaveCount(0)
  await expect(page.getByText('All domains')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open Club Heads' })).toHaveCount(0)
  const name = 'Publish the event page ' + Date.now().toString().slice(-5)
  const second = 'Check the registration link ' + Date.now().toString().slice(-5)
  const dialog = page.getByRole('dialog')
  async function add(title: string, instructions: string, withNote = false, checklist = page) {
    const editor = checklist.getByRole('dialog')
    await checklist.getByRole('button', { name: 'Add task' }).click()
    await editor.getByLabel('Task title').fill(title)
    await editor.getByLabel('Description and instructions').fill(instructions)
    await editor.getByLabel('Deadline').fill('2037-02-10')
    if (withNote)
      await editor
        .getByLabel(/Notes or resource/)
        .fill('Keep the source folder handy. https://drive.google.com/')
    await editor.getByRole('button', { name: 'Add task' }).click()
    await expect(editor).not.toBeVisible()
    await expect(checklist.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
  }
  await add(name, 'Collect the final copy from Design.\nCheck the preview on a phone.', true)
  await page.getByRole('button', { name: 'Edit ' + name }).click()
  await dialog.getByLabel('Deadline').fill('2038-02-11')
  await dialog
    .getByLabel('Description and instructions')
    .fill('Use the approved event copy.\nCheck the preview on a phone.')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('11 Feb 2038').first()).toBeVisible()
  await page.getByRole('checkbox', { name: 'Mark complete: ' + name }).click()
  await expect(page.getByText('Completed by Tech Head').first()).toBeVisible()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Mark pending: ' + name })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Mark pending: ' + name }).click()
  await expect(page.getByRole('checkbox', { name: 'Mark complete: ' + name })).not.toBeChecked()
  await page.getByRole('checkbox', { name: 'Mark complete: ' + name }).click()
  await expect(page.getByRole('checkbox', { name: 'Mark pending: ' + name })).toBeChecked()
  await add(second, 'Open the registration link and confirm it leads to the correct event.')
  await page.getByRole('button', { name: /^Pending/ }).click()
  await expect(page.getByText(name, { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^Completed/ }).click()
  await expect(page.getByRole('heading', { name: second })).toHaveCount(0)
  await page.getByRole('button', { name: /^All / }).click()
  await capture(page, 'checklist')
  await page.setViewportSize({ width: 375, height: 812 })
  await noOverflow(page)
  await capture(page, 'mobile')
  await page.getByRole('button', { name: 'Generate Report' }).click()
  await expect(page.getByRole('heading', { name: 'Report preview' })).toBeVisible()
  await expect(page.getByText('Non-AI guide')).toBeVisible()
  if (local) await expect(page.getByText(/AI is not configured/)).toBeVisible()
  await noOverflow(page)
  await capture(page, 'report-mobile')
  const editor = page.getByLabel('Description and instructions for ' + name)
  await expect(editor).toHaveValue(/approved event copy/)
  await editor.fill('Use the final event copy.\nCheck the preview on a phone.')
  const xml = await download(page, 'Tech')
  expect(xml).toContain('Use the final event copy.')
  expect(xml).toContain('https://drive.google.com/')
  expect(xml).toContain(name)
  expect(xml).toContain(second)
  await page.getByRole('button', { name: 'Back to checklist' }).click()
  await expect(page.getByText(/approved event copy/).first()).toBeVisible()
  // A second browser context sees the change with a different user's session.
  const club = await browser.newPage({ baseURL, viewport: { width: 1366, height: 920 } })
  await club.goto('/')
  await login(club, 'club_head', true)
  await expect(club.locator('tbody tr')).toHaveCount(14)
  await capture(club, 'domains')
  await club.setViewportSize({ width: 360, height: 740 })
  await noOverflow(club)
  await capture(club, 'domains-mobile')
  await club.setViewportSize({ width: 1366, height: 920 })
  const clubTask = 'Approve the final schedule ' + Date.now().toString().slice(-5)
  await club.getByRole('button', { name: 'Open Club Heads' }).click()
  await expect(club.getByRole('heading', { name: 'Club Heads checklist' })).toBeVisible()
  await add(clubTask, 'Check the running order with all heads.', false, club)
  await club.getByRole('checkbox', { name: 'Mark complete: ' + clubTask }).click()
  await expect(club.getByRole('checkbox', { name: 'Mark pending: ' + clubTask })).toBeChecked()
  await club.getByRole('button', { name: 'All domains' }).click()
  await club.getByRole('button', { name: 'Generate Consolidated Report' }).click()
  await expect(club.locator('.chapter')).toHaveCount(14)
  await capture(club, 'report')
  const all = await download(club, 'All')
  expect(all).toContain(name)
  expect(all).toContain(second)
  expect(all).toContain('1. Tech')
  expect(all).toContain('13. Logistics')
  expect(all).toContain('14. Club Heads')
  expect(all).toContain(clubTask)
  await club.getByRole('button', { name: 'Back to domains' }).click()
  await club.getByRole('button', { name: 'Open Club Heads' }).click()
  await club.getByRole('button', { name: 'Delete ' + clubTask, exact: true }).click()
  await club.getByRole('dialog').getByRole('button', { name: 'Delete task', exact: true }).click()
  await expect(club.getByRole('heading', { name: clubTask, exact: true })).toHaveCount(0)
  await club.getByRole('button', { name: 'All domains' }).click()
  await club.getByRole('button', { name: 'Open Tech' }).click()
  await expect(club.getByRole('checkbox', { name: 'Mark pending: ' + name })).toBeChecked()
  await club.getByRole('checkbox', { name: 'Mark pending: ' + name }).click()
  await expect(club.getByRole('checkbox', { name: 'Mark complete: ' + name })).not.toBeChecked()
  await club.getByRole('checkbox', { name: 'Mark complete: ' + name }).click()
  await expect(club.getByText('Completed by Club Head').first()).toBeVisible()
  await club.close()
  await page.reload()
  await expect(page.getByText('Completed by Club Head').first()).toBeVisible()
  for (const title of [name, second]) {
    const remove = page.getByRole('button', { name: 'Delete ' + title, exact: true }).first()
    await remove.click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(remove).toBeVisible()
    await remove.click()
    await dialog.getByRole('button', { name: 'Delete task', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByLabel('Username or email')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Username or email')).toBeVisible()
  expect(errors).toEqual([])
})
