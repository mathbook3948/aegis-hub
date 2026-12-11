import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { addTarget, expect, goTo, invoke, test } from './fixture.ts'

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

test('adding a target twice explains it instead of showing the database error', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('button', { name: 'Add target' }).click()
  await page.getByLabel('Target', { exact: true }).fill(origin)
  await page.getByLabel('I own this host or am authorized to test it').check()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('This target is already added.')).toBeVisible()
  await expect(page.getByText(/UNIQUE constraint/)).toHaveCount(0)
})

test('removing a target clears it from the list', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('button', { name: `Remove ${origin}` }).click()
  await expect(page.getByText(origin, { exact: true })).toHaveCount(0)
})

test('clicking a target row opens its work view', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('row', { name: `Open ${origin}` }).click()
  await expect(page.getByRole('heading', { level: 2, name: origin })).toBeVisible()
  await expect(page.getByText('No agent is running.')).toBeVisible()
  await page.getByRole('tab', { name: 'Tool calls' }).click()
  await expect(page.getByText('No tool calls yet.')).toBeVisible()
  await expect(page.getByText('Not started', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Overview' }).click()
  await expect(page.getByRole('definition').filter({ hasText: origin })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Test/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'All targets' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Targets' })).toBeVisible()
})

test('target settings save limits and the note, and reject a bad value', async ({ page }) => {
  await addTarget(page, origin)
  await page.getByRole('row', { name: `Open ${origin}` }).click()
  await page.getByRole('tab', { name: 'Settings' }).click()
  await expect(page.getByLabel('Note', { exact: true })).toHaveCSS('resize', 'none')
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeDisabled()
  await page.getByLabel('Requests per minute').fill('0')
  await save.click()
  await expect(page.getByText(/from 1 to 600/)).toBeVisible()
  await page.getByLabel('Requests per minute').fill('30')
  await page.getByLabel('Note', { exact: true }).fill('staging only')
  await save.click()
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled()
  await page.getByLabel('Note', { exact: true }).fill('staging only, weekdays')
  await expect(save).toBeEnabled()
  await page.getByLabel('Note', { exact: true }).fill('staging only')
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled()
  await page.getByRole('tab', { name: 'Overview' }).click()
  await expect(page.getByText('30/min')).toBeVisible()
  await expect(page.getByText('staging only')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Discovered assets' }).click()
  await expect(page.getByText('No web paths found yet.')).toBeVisible()
  await expect(page.getByRole('radio', { name: /TLS/ })).toBeVisible()
  await expect(page.getByRole('radio', { name: /Open ports/ })).toHaveCount(0)
})

test('a long target list loads more rows as it scrolls and only draws the visible ones', async ({ page }) => {
  for (let i = 0; i < 120; i += 1) {
    const value = `host-${String(i).padStart(3, '0')}.example.com`
    const created = await invoke(page, 'target.create', { kind: 'host', value, ownerConfirmed: true })
    expect(created.ok).toBe(true)
  }
  await goTo(page, 'Dashboard')
  await goTo(page, 'Targets')
  await expect(page.getByRole('cell', { name: 'host-000.example.com', exact: true })).toBeVisible()
  const rows = page.locator('tbody tr[data-index]')
  expect(await rows.count()).toBeLessThan(60)
  const viewport = page.locator('[data-slot="scroll-area-viewport"]').first()
  for (let i = 0; i < 20; i += 1) {
    await viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    if (await page.getByRole('cell', { name: 'host-119.example.com', exact: true }).isVisible()) break
    await page.waitForTimeout(200)
  }
  await expect(page.getByRole('cell', { name: 'host-119.example.com', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'host-000.example.com', exact: true })).toHaveCount(0)
  expect(await rows.count()).toBeLessThan(60)
})
