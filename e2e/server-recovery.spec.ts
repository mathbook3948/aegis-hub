import { expect, invoke, readServerPid, test } from './fixture.ts'

test('after the server is killed a new pid appears and it answers calls again', async ({ page }) => {
  const oldPid = await readServerPid(page)
  process.kill(oldPid, 'SIGKILL')

  await expect
    .poll(async () => readServerPid(page).catch(() => oldPid), {
      message: 'a replacement server answers with a new pid',
      timeout: 15_000
    })
    .not.toBe(oldPid)

  const reply = await invoke(page, 'echo.say', { text: 'after restart' })
  expect(reply).toEqual({ ok: true, result: { text: 'server says: after restart' } })
  await expect(page.locator('[data-server-state]')).toHaveAttribute('data-server-state', 'online', { timeout: 10_000 })
})
