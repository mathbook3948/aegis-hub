import { expect, goTo, readServerPid, serverPid, test } from './fixture.ts'

test.beforeEach(({ page }) => goTo(page, 'Server'))

test('after the server is killed a new pid appears and echo still works', async ({ page }) => {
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
  await page.getByPlaceholder('message').fill('after restart')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('server says: after restart')).toBeVisible()
})
