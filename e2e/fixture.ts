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

export type PageName = 'Dashboard' | 'Targets' | 'Scans' | 'Findings' | 'Model' | 'Server'

export async function goTo(page: Page, name: PageName) {
  await page.locator('[data-sidebar="menu-button"]', { hasText: name }).click()
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
}

export async function addTarget(page: Page, value: string) {
  await page.getByRole('button', { name: 'Add target' }).click()
  await page.getByLabel('Target', { exact: true }).fill(value)
  await page.getByLabel('I own this host or am authorized to test it').check()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('cell', { name: value, exact: true })).toBeVisible()
}

export function serverPid(page: Page) {
  return page.locator('div:has(> dt:text-is("PID")) > dd')
}

export async function readServerPid(page: Page): Promise<number> {
  await expect(serverPid(page)).toHaveText(/^\d+$/)
  return Number(await serverPid(page).innerText())
}
