import { expect, goTo, readServerPid, serverPid, test } from './fixture.ts'

test.beforeEach(({ page }) => goTo(page, 'Settings'))

test('status card shows the server pid and platform', async ({ page }) => {
  const pid = await readServerPid(page)
  expect(pid, 'server pid is a live process id').toBeGreaterThan(0)
  expect(() => process.kill(pid, 0), 'the pid shown in the UI belongs to a running process').not.toThrow()
  await expect(page.locator('div:has(> dt:text-is("Platform")) > dd')).toHaveText(process.platform)
  await expect(serverPid(page)).toBeVisible()
})
