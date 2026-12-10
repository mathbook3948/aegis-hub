import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test as base, type Page } from '@playwright/test'

export { expect }

const windowArgs = process.env['CI'] ? [] : ['--hidden-window']

export const launchApp = (profile: string, args: string[] = ['--lang=en-US']) =>
  _electron.launch({ args: ['.', ...args, `--user-data-dir=${profile}`, ...windowArgs] })

export const test = base.extend<{ page: Page }>({
  page: async ({ browserName: _browserName }, use) => {
    const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
    const app = await launchApp(profile)
    try {
      const page = await app.firstWindow()
      await expect(page.locator('[data-sidebar="menu-button"]').first()).toBeVisible()
      await use(page)
    } finally {
      await app.close()
      rmSync(profile, { recursive: true, force: true })
    }
  }
})

export type PageName = 'Dashboard' | 'Targets' | 'Findings' | 'Model' | 'Settings'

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

export async function pick(page: Page, label: string, option: string) {
  const select = page.getByRole('combobox', { name: label })
  await select.click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(page.getByRole('option')).toHaveCount(0)
}

type InvokeResult = { ok: true; result: unknown } | { ok: false; error: unknown }

export async function invoke(page: Page, method: string, params?: unknown): Promise<InvokeResult> {
  return page.evaluate(
    ([m, p]) => {
      const { bridge } = globalThis as unknown as {
        bridge: { invoke: (method: string, params: unknown) => Promise<InvokeResult> }
      }
      return bridge.invoke(m as string, p)
    },
    [method, params] as const
  )
}

export async function readServerPid(page: Page): Promise<number> {
  const reply = await invoke(page, 'system.info')
  if (!reply.ok) throw new Error(`system.info failed: ${JSON.stringify(reply.error)}`)
  return (reply.result as { pid: number }).pid
}
