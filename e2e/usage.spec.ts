import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron, expect, test } from '@playwright/test'
import { pick } from './fixture.ts'

const launch = (profile: string) =>
  _electron.launch({ args: ['.', '--lang=en-US', `--user-data-dir=${profile}`, '--hidden-window'] })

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
    const first = await launch(profile)
    await expect((await first.firstWindow()).locator('[data-server-state="online"]')).toBeVisible({ timeout: 20_000 })
    await first.close()
    seed(join(profile, 'aegis.db'))

    const app = await launch(profile)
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
