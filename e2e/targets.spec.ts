import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from './fixture.ts'

let site: Server
let origin: string

test.beforeAll(async () => {
  site = createServer((_req, res) => res.end('ok'))
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
})

test.afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())))

test('a target is added only after ownership is confirmed', async ({ page }) => {
  await page.getByLabel('Target', { exact: true }).fill(origin)
  const add = page.getByRole('button', { name: 'Add' })
  await expect(add).toBeDisabled()
  await page.getByLabel('I own this host or am authorized to test it').check()
  await add.click()
  await expect(page.getByRole('listitem').getByText(origin, { exact: true })).toBeVisible()
})

test('testing a target shows its HTTP status and removing it clears the list', async ({ page }) => {
  await page.getByLabel('Target', { exact: true }).fill(origin)
  await page.getByLabel('I own this host or am authorized to test it').check()
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: `Test ${origin}` }).click()
  await expect(page.getByText(`HTTP 200 in`)).toBeVisible()
  await page.getByRole('button', { name: `Remove ${origin}` }).click()
  await expect(page.getByText(origin, { exact: true })).toHaveCount(0)
})
