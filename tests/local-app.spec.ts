import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { z } from 'zod'

const marker = '.local-data/browser-restart-check.json'
const origin = 'http://127.0.0.1:5174'
const starterAccounts = z.array(z.object({ email: z.email(), password: z.string() }))

async function signIn(page: Page, email: string) {
  const accounts = starterAccounts.parse(
    JSON.parse(await readFile('.local-data/starter-accounts.json', 'utf8')),
  )
  const user = accounts.find((account) => account.email === email)
  if (!user) throw Error('Missing local test account')
  await page.goto('./')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}

test('local browser sign-in with isolated accounts and a persistent synthetic application', async ({
  page,
  browser,
}) => {
  const verifyRestart = process.env.JOBTRACKER_PERSISTENCE_PHASE === 'after'
  const heading = verifyRestart
    ? z
        .object({ heading: z.string().regex(/^Restart check [a-f0-9-]{36}$/) })
        .parse(JSON.parse(await readFile(marker, 'utf8'))).heading
    : 'Restart check ' + randomUUID()
  await signIn(page, 'alex@example.test')
  const cookies = await page.context().cookies()
  expect(cookies).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'jobtracker_local', httpOnly: true, sameSite: 'Strict' }),
    ]),
  )
  const privateFile = await page.request.get(
    origin + '/@fs/' + process.cwd().replaceAll('\\', '/') + '/.local-data/starter-accounts.json',
  )
  expect(privateFile.ok()).toBe(false)
  if (verifyRestart) {
    await page.getByRole('navigation').getByRole('link', { name: 'Applications' }).click()
    await page.getByText(heading, { exact: true }).click()
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    await page.getByRole('button', { name: 'Delete application' }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.getByText(heading, { exact: true })).toHaveCount(0)
    await unlink(marker)
  } else {
    const second = await browser.newContext({ baseURL: origin + '/app/' })
    try {
      const other = await second.newPage()
      await signIn(other, 'sam@example.test')
      await expect(other.getByText('Fernbridge Studio')).toBeVisible()
      await expect(other.getByText('Northline Labs')).toHaveCount(0)
    } finally {
      await second.close()
    }
    await page.getByRole('link', { name: /Add/ }).first().click()
    await page.getByLabel('Company name').fill(heading)
    await page.getByLabel('Job title').fill('Synthetic persistence check')
    await page.getByRole('button', { name: 'Save application' }).click()
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    await writeFile(marker, JSON.stringify({ heading }), { flag: 'wx' })
  }
  await page.getByRole('navigation').getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  expect(
    (
      await page.request.get(origin + '/api/v1/profile', { headers: { 'X-JobTracker': '1' } })
    ).status(),
  ).toBe(401)
})
