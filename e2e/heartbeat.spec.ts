import { expect, test } from './fixture.ts'

test('a heartbeat time replaces the placeholder within one interval', async ({ page }) => {
  const heartbeat = page.getByText(/^heartbeat:/)
  await expect(heartbeat).toBeVisible()
  await expect(heartbeat).not.toHaveText('heartbeat: -', { timeout: 10_000 })
})
