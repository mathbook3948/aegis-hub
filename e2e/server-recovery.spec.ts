import { expect, goTo, readServerPid, serverPid, test } from './fixture.ts'

test.beforeEach(({ page }) => goTo(page, 'Settings'))

test('after the server is killed a new pid appears and it answers calls again', async ({ page }) => {
  const oldPid = await readServerPid(page)
  process.kill(oldPid, 'SIGKILL')

  await expect
    .poll(
      async () => {
        await page.getByRole('button', { name: 'Refresh' }).click()
        return serverPid(page).innerText()
      },
      { message: 'a replacement server pid shows up after Refresh', timeout: 15_000 }
    )
    .not.toBe(String(oldPid))

  await expect(serverPid(page)).toHaveText(/^\d+$/)
  const reply = await page.evaluate(() => {
    const { bridge } = globalThis as unknown as {
      bridge: { invoke: (method: string, params: unknown) => Promise<unknown> }
    }
    return bridge.invoke('echo.say', { text: 'after restart' })
  })
  expect(reply).toEqual({ text: 'server says: after restart' })
  await expect(page.locator('[data-server-state]')).toHaveAttribute('data-server-state', 'online', { timeout: 10_000 })
})
