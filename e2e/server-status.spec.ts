import { expect, invoke, readServerPid, test } from './fixture.ts'

test('the server reports a live pid and the platform', async ({ page }) => {
  const pid = await readServerPid(page)
  expect(pid, 'server pid is a live process id').toBeGreaterThan(0)
  expect(() => process.kill(pid, 0), 'the pid belongs to a running process').not.toThrow()
  const reply = await invoke(page, 'system.info')
  expect(reply).toMatchObject({ ok: true, result: { platform: process.platform } })
})

test('the settings page shows no diagnostics', async ({ page }) => {
  await page.locator('[data-sidebar="menu-button"]', { hasText: 'Settings' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Settings' })).toBeVisible()
  await expect(page.getByText('PID', { exact: true })).toHaveCount(0)
})
