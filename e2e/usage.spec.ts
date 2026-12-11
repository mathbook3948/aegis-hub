import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, launchApp, pick, readServerPid, test } from './fixture.ts'

function seed(file: string) {
  const db = new DatabaseSync(file)
  const add = db.prepare(
    `INSERT INTO llm_usage (day, connection, model, agent, call_count, input_tokens, output_tokens, cache_read_tokens)
     VALUES (date('now', 'localtime', ?), ?, ?, ?, ?, ?, ?, ?)`
  )
  add.run('-0 days', 'Main', 'claude-test-large', 'worker', 12, 120000, 8000, 40000)
  add.run('-3 days', 'Main', 'claude-test-large', 'planner', 3, 30000, 2000, 0)
  add.run('-20 days', 'Local', 'local-small', 'worker', 5, 5000, 500, 0)
  db.close()
}

test('the dashboard charts token usage per day and model', async () => {
  test.setTimeout(60_000)
  const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
  try {
    const first = await launchApp(profile)
    await readServerPid(await first.firstWindow())
    await first.close()
    seed(join(profile, 'aegis.db'))

    const app = await launchApp(profile)
    try {
      const page = await app.firstWindow()
      await page.locator('[data-sidebar="menu-button"]', { hasText: 'Dashboard' }).click()
      await expect(page.getByText('Model calls: 20')).toBeVisible()
      await expect(page.getByText('205,500')).toBeVisible()
      await expect(page.getByRole('img', { name: 'Token usage per day' })).toBeVisible()
      const table = page.getByRole('table').filter({ hasText: 'Cache read' })
      await expect(table.getByText('local-small')).toBeVisible()
      await expect(table.getByText('150K')).toBeVisible()

      await page.getByRole('radio', { name: '7 days' }).click()
      await expect(table.getByText('local-small')).toHaveCount(0)

      await pick(page, 'Model', 'claude-test-large')
      await expect(table.getByText('claude-test-large')).toBeVisible()
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})

test('the dashboard fits the window without a page scrollbar', async () => {
  test.setTimeout(60_000)
  const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
  try {
    const first = await launchApp(profile)
    await readServerPid(await first.firstWindow())
    await first.close()
    const db = new DatabaseSync(join(profile, 'aegis.db'))
    const add = db.prepare(
      `INSERT INTO llm_usage (day, connection, model, agent, call_count, input_tokens, output_tokens, cache_read_tokens)
       VALUES (date('now', 'localtime'), 'Main', ?, 'worker', 1, 1000, 100, 0)`
    )
    for (let i = 0; i < 8; i++) add.run(`model-${i}`)
    db.close()

    const app = await launchApp(profile)
    try {
      const page = await app.firstWindow()
      await page.locator('[data-sidebar="menu-button"]', { hasText: 'Dashboard' }).click()
      await expect(page.getByText('Model calls: 8')).toBeVisible()
      const main = page.locator('main main')
      for (const [width, height] of [
        [1440, 900],
        [1200, 760]
      ] as const) {
        await app.evaluate(
          ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w, h),
          [width, height]
        )
        await expect.poll(() => main.evaluate((el) => el.clientHeight)).toBe(height - 64)
        expect(await main.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
      }
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
