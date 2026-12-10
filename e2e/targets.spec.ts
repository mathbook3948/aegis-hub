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

test('clicking a target row opens its work view with the last test', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('button', { name: `Test ${origin}` }).click()
  await expect(page.getByText('HTTP 200')).toBeVisible()
  await page.getByRole('row', { name: `Open ${origin}` }).click()
  await expect(page.getByRole('heading', { level: 2, name: origin })).toBeVisible()
  await expect(page.getByText('Not started. Start to build the graph.')).toBeVisible()
  await page.getByRole('tab', { name: 'Overview' }).click()
  await expect(page.getByText('Not started yet.').first()).toBeVisible()
  await expect(page.getByText('HTTP 200')).toBeVisible()
  await page.getByRole('button', { name: 'All targets' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Targets' })).toBeVisible()
})

test('target settings save limits and excluded paths, and reject a bad value', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('row', { name: `Open ${origin}` }).click()
  await page.getByRole('tab', { name: 'Settings' }).click()
  const save = page.getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  await page.getByLabel('Requests per minute').fill('0')
  await save.click()
  await expect(page.getByText(/from 1 to 600/)).toBeVisible()
  await page.getByLabel('Requests per minute').fill('30')
  await page.getByLabel('Excluded paths').fill('/logout\n/admin/delete')
  await page.getByLabel('Note', { exact: true }).fill('staging only')
  await save.click()
  await expect(page.getByText('Saved')).toBeVisible()
  await page.getByRole('tab', { name: 'Overview' }).click()
  await expect(page.getByText('30/min, 1000 per scan')).toBeVisible()
  await expect(page.getByText('/admin/delete')).toBeVisible()
  await expect(page.getByText('staging only')).toBeVisible()
  await page.getByRole('tab', { name: 'Discovered assets' }).click()
  await expect(page.getByText('No open ports found yet.')).toBeVisible()
})
