import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test as base, type Page } from '@playwright/test'

export { expect }

export const test = base.extend<{ page: Page }>({
  page: async ({ browserName: _browserName }, use) => {
    const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
    const app = await _electron.launch({ args: ['.', `--user-data-dir=${profile}`, '--hidden-window'] })
    try {
      const page = await app.firstWindow()
      await expect(page.getByRole('heading', { name: 'Aegis Hub' })).toBeVisible()
      await use(page)
    } finally {
      await app.close()
      rmSync(profile, { recursive: true, force: true })
    }
  }
})

export function serverPid(page: Page) {
  return page.locator('div:has(> dt:text-is("PID")) > dd')
}

export async function readServerPid(page: Page): Promise<number> {
  await expect(serverPid(page)).toHaveText(/^\d+$/)
  return Number(await serverPid(page).innerText())
}
