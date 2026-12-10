import { expect, readServerPid, test } from './fixture.ts'

test('the server alert shows only while the server stops answering', async ({ page }) => {
  test.setTimeout(60_000)
  const pid = await readServerPid(page)
  const alert = page.getByRole('alert').filter({ hasText: 'The background server is not responding' })
  await expect(page.locator('header')).not.toContainText('Connected')
  await expect(alert).toHaveCount(0)

  process.kill(pid, 'SIGSTOP')
  try {
    await expect(alert).toBeVisible({ timeout: 30_000 })
  } finally {
    process.kill(pid, 'SIGCONT')
  }
  await expect(alert).toHaveCount(0, { timeout: 15_000 })
})
