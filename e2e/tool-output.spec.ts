import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, launchApp, test } from './fixture.ts'

const LINES = 1200

function seed(file: string) {
  const db = new DatabaseSync(file)
  const project =
    (db.prepare('SELECT id FROM project ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id ??
    Number(db.prepare("INSERT INTO project (name) VALUES ('default')").run().lastInsertRowid)
  const target = Number(
    db.prepare("INSERT INTO target (project_id, kind, value) VALUES (?, 'host', 'app.example.com')").run(project)
      .lastInsertRowid
  )
  const scan = Number(
    db
      .prepare("INSERT INTO scan (target_id, status, finished_at) VALUES (?, 'done', '2026-01-01T00:10:00.000Z')")
      .run(target).lastInsertRowid
  )
  const recon = Number(
    db
      .prepare("INSERT INTO node (scan_id, kind, state, title, payload_json) VALUES (?, 'intent', 'done', 'recon', ?)")
      .run(scan, JSON.stringify({ checklist: '01_recon' })).lastInsertRowid
  )
  const output = [
    'GET https://app.example.com/app.js',
    'HTTP 200',
    'content-type: application/javascript',
    '',
    ...Array.from({ length: LINES }, (_, i) => `const line${i + 1} = ${i + 1}`)
  ].join('\n')
  db.prepare(
    "INSERT INTO attempt (scan_id, node_id, tool, request_json, output, duration_ms) VALUES (?, ?, 'curl', ?, ?, 12)"
  ).run(scan, recon, JSON.stringify({ method: 'GET', url: 'https://app.example.com/app.js' }), output)
  db.close()
}

test('a long tool output opens in full and loads more lines as it scrolls', async () => {
  test.setTimeout(60_000)
  const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
  try {
    const first = await launchApp(profile)
    await expect((await first.firstWindow()).locator('[data-server-state="online"]')).toBeVisible({ timeout: 20_000 })
    await first.close()
    seed(join(profile, 'aegis.db'))

    const app = await launchApp(profile)
    try {
      const page = await app.firstWindow()
      await page.locator('[data-sidebar="menu-button"]', { hasText: 'Targets' }).click()
      await page.getByRole('row', { name: 'Open app.example.com' }).click()
      await page.getByRole('button', { name: /Recon/ }).click()
      await page.getByText('GET https://app.example.com/app.js').first().click()
      await page.getByRole('button', { name: 'Show full output' }).click()

      const sheet = page.getByRole('dialog')
      await expect(sheet.getByRole('heading', { name: 'GET https://app.example.com/app.js' })).toBeVisible()
      await expect(sheet.getByText('content-type: application/javascript')).toBeVisible()
      const lines = sheet.locator('li').filter({ hasText: /^\d+const line/ })
      expect(await lines.count()).toBeLessThan(200)
      const last = sheet.getByText(`const line${LINES} = ${LINES}`, { exact: true })
      const viewport = sheet.locator('[data-slot="scroll-area-viewport"]').last()
      await expect(async () => {
        await viewport.evaluate((el) => el.scrollTo(0, el.scrollHeight))
        await expect(last).toBeVisible({ timeout: 500 })
      }).toPass({ timeout: 20_000 })
      expect(await lines.count()).toBeLessThan(200)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
