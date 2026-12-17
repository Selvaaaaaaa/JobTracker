import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  testIgnore: '**/local-app.spec.ts',
  workers: 1,
  timeout: 45000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5174/app/',
    channel: process.env.CI ? 'chromium' : 'chrome',
    headless: true,
    actionTimeout: 6000,
  },
  globalSetup: './tests/start.ts',
})
