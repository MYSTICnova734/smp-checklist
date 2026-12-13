import { defineConfig } from '@playwright/test'

const localStack = process.env.SMP_LOCAL_STACK === '1'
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
