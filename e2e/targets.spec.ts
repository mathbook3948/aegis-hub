import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { addTarget, expect, goTo, test } from './fixture.ts'

let site: Server
let origin: string

test.beforeAll(async () => {
  site = createServer((_req, res) => res.end('ok'))
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
})

test.afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())))

test.beforeEach(({ page }) => goTo(page, 'Targets'))

test('a target is added only after ownership is confirmed', async ({ page }) => {
  await page.getByRole('button', { name: 'Add target' }).click()
  await page.getByLabel('Target', { exact: true }).fill(origin)
  const add = page.getByRole('button', { name: 'Add', exact: true })
  await expect(add).toBeDisabled()
  await page.getByLabel('I own this host or am authorized to test it').check()
  await add.click()
  await expect(page.getByRole('cell', { name: origin, exact: true })).toBeVisible()
})

test('testing a target shows its HTTP status and removing it clears the list', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('button', { name: `Test ${origin}` }).click()
  await expect(page.getByText('HTTP 200')).toBeVisible()
  await page.getByRole('button', { name: `Remove ${origin}` }).click()
  await expect(page.getByText(origin, { exact: true })).toHaveCount(0)
})

test('clicking a target row opens its detail with the last test and its scans', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('button', { name: `Test ${origin}` }).click()
  await expect(page.getByText('HTTP 200')).toBeVisible()
  await page.getByRole('row', { name: `Open ${origin}` }).click()
  await expect(page.getByRole('heading', { level: 2, name: origin })).toBeVisible()
  await expect(page.getByText('No scans of this target yet.')).toBeVisible()
  await expect(page.getByText('HTTP 200')).toBeVisible()
  await page.getByRole('button', { name: 'All targets' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Targets' })).toBeVisible()
})
