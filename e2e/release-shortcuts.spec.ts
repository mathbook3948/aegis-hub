import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, launchApp, test } from './fixture.ts'

test('the built app menu has no reload or DevTools items but keeps editing', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
  const app = await launchApp(profile)
  try {
    const page = await app.firstWindow()
    await expect(page.locator('[data-sidebar="menu-button"]').first()).toBeVisible()
    const roles = await app.evaluate(({ Menu }) => {
      const collect = (items: Electron.MenuItem[]): string[] =>
        items.flatMap((item) => [item.role ?? '', ...collect(item.submenu?.items ?? [])])
      return collect(Menu.getApplicationMenu()?.items ?? [])
    })
    expect(roles).toEqual(expect.arrayContaining(['undo', 'cut', 'copy', 'paste', 'selectall']))
    expect(roles).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(reload|forcereload|toggledevtools)$/)]))

    const devToolsOpened = await app.evaluate(({ BrowserWindow }) => {
      const [win] = BrowserWindow.getAllWindows()
      win?.webContents.openDevTools()
      return win?.webContents.isDevToolsOpened()
    })
    expect(devToolsOpened).toBe(false)
  } finally {
    await app.close()
    rmSync(profile, { recursive: true, force: true })
  }
})
