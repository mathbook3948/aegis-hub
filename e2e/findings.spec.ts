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
  const project =
    (db.prepare('SELECT id FROM project ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id ??
    Number(db.prepare("INSERT INTO project (name) VALUES ('default')").run().lastInsertRowid)
  const target = Number(
    db
      .prepare(
        "INSERT INTO target (project_id, kind, value, owner_confirmed_at) VALUES (?, 'host', 'app.example.com', '2026-01-01T00:00:00.000Z')"
      )
      .run(project).lastInsertRowid
  )
  const scan = Number(
    db
      .prepare("INSERT INTO scan (target_id, status, finished_at) VALUES (?, 'done', '2026-01-01T00:10:00.000Z')")
      .run(target).lastInsertRowid
  )
  const node = (kind: string, title: string, detail: string, payload: object) =>
    Number(
      db
        .prepare(
          "INSERT INTO node (scan_id, kind, state, title, detail, payload_json) VALUES (?, ?, 'confirmed', ?, ?, ?)"
        )
        .run(scan, kind, title, detail, JSON.stringify(payload)).lastInsertRowid
    )
  const finding = node('finding', 'Admin panel without login', 'Require a login for /admin.', {
    severity: 'high',
    category: 'A01'
  })
  const evidence = node('fact', 'Evidence: Admin panel without login', 'GET /admin returned 200', {})
  db.prepare("INSERT INTO edge (src_id, rel, dst_id) VALUES (?, 'proves', ?)").run(evidence, finding)
  db.close()
}

test('a finding opens on its own page and its status, severity and note can be changed', async () => {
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
      await page.locator('[data-sidebar="menu-button"]', { hasText: 'Findings' }).click()
      await page.getByRole('row', { name: 'Details of Admin panel without login' }).click()
      await expect(page.getByRole('heading', { level: 2, name: 'Admin panel without login' })).toBeVisible()
      await expect(page.getByText('GET /admin returned 200')).toBeVisible()
      await expect(page.getByText('The agent rated this High.')).toBeVisible()

      await pick(page, 'Status', 'In progress')
      await pick(page, 'Severity', 'Critical')
      await page.getByLabel('Note').fill('Ops owns the fix')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()

      await page.getByRole('button', { name: 'All findings' }).click()
      const row = page.getByRole('row', { name: 'Details of Admin panel without login' })
      await expect(row.getByText('In progress')).toBeVisible()
      await expect(row.getByText('Critical')).toBeVisible()

      await page.getByRole('row', { name: 'Details of Admin panel without login' }).click()
      await pick(page, 'Status', 'False positive')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
      await page.getByRole('button', { name: 'All findings' }).click()
      await expect(page.getByText('No findings match.')).toBeVisible()
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
