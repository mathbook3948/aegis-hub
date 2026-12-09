import { expect, test } from './fixture.ts'

test('the header shows the server as connected once a heartbeat arrives', async ({ page }) => {
  const status = page.locator('[data-server-state]')
  await expect(status).toHaveAttribute('data-server-state', 'online', { timeout: 10_000 })
  await expect(status).toHaveText('Connected')
  await expect(status).toHaveAttribute('title', /^Last heartbeat /)
})
