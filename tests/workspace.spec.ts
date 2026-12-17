import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { blank } from '../shared/model'
import { fixtureOrigin as origin } from './fixture-origin'
async function login(page: Page, user: string) {
  await page.context().addCookies([{ name: 'fixture', value: user, url: origin }])
  await page.goto('./')
  await page.waitForLoadState('networkidle')
  const h = page.getByRole('heading', { name: 'Set up your workspace' })
  if (await h.isVisible()) {
    await page.getByLabel('Display name').fill(user === '101' ? 'Asha Mehta' : 'Other User')
    await page.getByLabel('Username').fill('person_' + user)
    await page.getByRole('button', { name: 'Open workspace' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}
async function a11y(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect
    .soft(
      results.violations.map((v) => [
        v.id,
        v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
      ]),
    )
    .toEqual([])
}
test('restricted sign-in remains reachable when the gateway denies access', async ({ page }) => {
  await page.route('**/api/v1/profile', (route) => route.fulfill({ status: 403, body: '' }))
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with email' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0)
  await page.unroute('**/api/v1/profile')
  await page.reload()
  await expect(page.getByText(/from your JobTracker invitation/)).toBeVisible()
  await expect(page.getByText(/create an account/i)).toHaveCount(0)
})
test('resumes pending private cleanup after reload and downloads all CSV pages', async ({
  page,
}) => {
  await login(page, '101')
  let pending = true
  await page.route('**/api/v1/profile', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), cleanupPending: pending } })
  })
  await page.route('**/api/v1/cleanup', async (route) => {
    pending = false
    await route.fulfill({ json: { pending } })
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Resume deletion cleanup' })).toBeVisible()
  await page.getByRole('button', { name: 'Resume deletion cleanup' }).click()
  await expect(page.getByRole('button', { name: 'Resume deletion cleanup' })).toHaveCount(0)
  await expect(page.getByText('Deletion cleanup complete.')).toBeVisible()
  const cursor = '00000000-0000-4000-8000-000000000001'
  await page.route('**/api/v1/export/page', (route) => {
    const body = route.request().postDataJSON()
    if (body.cursor === cursor) return route.fulfill({ json: { text: '"Second"\r\n' } })
    return route.fulfill({ json: { text: '\ufeffcompany\r\n"First"\r\n', cursor } })
  })
  await page.getByRole('navigation').getByRole('link', { name: 'Settings' }).click()
  const obtained = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const download = await obtained
  expect(download.suggestedFilename()).toBe('jobtracker.csv')
  expect(await readFile(await download.path(), 'utf8')).toBe(
    '\ufeffcompany\r\n"First"\r\n"Second"\r\n',
  )
})
test('onboard, add, edit, change status, filter, delete and switch users', async ({ page }) => {
  await login(page, '101')
  await page.getByRole('link', { name: /Add/ }).first().click()
  await page.getByLabel('Company name').fill('Northline')
  await page.getByLabel('Job title').fill('Designer')
  await page.getByRole('button', { name: 'Save application' }).click()
  await expect(page.getByRole('heading', { name: 'Northline' })).toBeVisible()
  await page.getByRole('link', { name: 'Edit' }).click()
  await page.getByLabel('Job title').fill('Product Designer')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByRole('button', { name: 'Update status' }).click()
  await page.getByLabel('New status').selectOption('Shortlisted')
  await page.getByLabel('Notes (optional)').fill('Check private timeline')
  await page.getByRole('dialog').getByRole('button', { name: 'Update status' }).click()
  await expect(page.getByText('Check private timeline')).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Applications' }).click()
  await page.getByRole('searchbox').fill('abc123')
  await expect(page.getByText('No matching applications')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByRole('button', { name: 'Filters' }).click()
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('Shortlisted')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByText('Product Designer')).toBeVisible()
  await page.getByRole('button', { name: 'dark theme' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByText('Northline').click()
  await expect(page.getByText('Check private timeline')).toBeVisible()
  await page.context().addCookies([{ name: 'fixture', value: '202', url: origin }])
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Check private timeline')).toHaveCount(0)
  await login(page, '202')
  await expect(page.getByText('Northline')).toHaveCount(0)
  await login(page, '101')
  await page.getByText('Northline').first().click()
  await page.getByRole('button', { name: 'Delete application' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('No applications yet')).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByText('Welcome back')).toBeVisible()
  await expect.poll(async () => (await page.context().cookies()).length).toBe(0)
  await page.getByRole('button', { name: 'Continue with email' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
})
test('responsive layout, analytics and session expiry', async ({ page }) => {
  await login(page, '202')
  const api = page.request,
    headers = { 'X-JobTracker': '1', Origin: origin }
  const { account } = await (await api.get('/api/v1/profile', { headers })).json()
  const companies = ['Northline', 'Forma', 'Orbit', 'Alto', 'Haven', 'Vista']
  for (const [i, company] of companies.entries()) {
    const r = await api.post('/api/v1/applications', {
      headers: { ...headers, 'X-Workspace': account, 'Idempotency-Key': crypto.randomUUID() },
      data: {
        ...blank('2026-0' + (9 - i) + '-14'),
        company,
        title: [
          'Product Designer',
          'UX Designer',
          'Design Intern',
          'UI Designer',
          'Researcher',
          'Engineer',
        ][i],
        status: [
          'Under Review',
          'Interview Scheduled',
          'Interview Scheduled',
          'Shortlisted',
          'Applied',
          'Offer Received',
        ][i],
        type: i === 2 ? 'Internship' : 'Full-time',
        interview: i === 1 || i === 2 ? '2027-01-0' + i : '',
        followUp: i === 0 ? '2026-12-17' : '',
      },
    })
    expect(r.status()).toBe(201)
  }
  await page.reload()
  await expect(page.getByText('Recent applications')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.screenshot({ path: 'test-results/dashboard.png', fullPage: true })
  await a11y(page)
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('link', { name: 'Applications', exact: true }).click()
  await expect(page.getByText('Northline', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/mobile.png' })
  await a11y(page)
  await page.getByText('Forma', { exact: true }).click()
  await expect(page.getByText('Status history')).toBeVisible()
  await page.screenshot({ path: 'test-results/detail.png' })
  await page.getByRole('link', { name: 'Applications' }).first().click()
  await page.getByRole('link', { name: 'Analytics' }).click()
  await page.getByLabel('Date range').selectOption('all')
  await expect(page.getByText('33.3%')).toBeVisible()
  await page.context().clearCookies()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Welcome back')).toBeVisible()
  await expect(page.getByText('33.3%')).toHaveCount(0)
})
