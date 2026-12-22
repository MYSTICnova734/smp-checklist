import { defineConfig } from '@playwright/test'
import { readFileSync } from 'node:fs'

const localStack = process.env.SMP_LOCAL_STACK === '1'
if (localStack) {
  const credentials = JSON.parse(readFileSync('.private/supabase-accounts.json', 'utf8'))
  if (!process.env.SMP_TEST_PROJECT_URL || credentials.project !== process.env.SMP_TEST_PROJECT_URL)
    throw new Error('SMP_LOCAL_STACK requires an explicitly confirmed isolated test project.')
}
const baseURL = localStack ? 'http://127.0.0.1:8788' : 'http://127.0.0.1:4197'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 70000,
  expect: { timeout: 8500 },
  reporter: 'list',
  use: {
    baseURL,
    viewport: { width: 1366, height: 910 },
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: localStack
    ? undefined
    : {
        command: 'node --import tsx scripts/demo.ts --test',
        url: baseURL,
        reuseExistingServer: false,
        timeout: 90000,
      },
})
