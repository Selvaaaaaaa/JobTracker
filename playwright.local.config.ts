import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/local-app.spec.ts',
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5174/app/',
    channel: process.env.CI ? 'chromium' : 'chrome',
    headless: true,
  },
})
