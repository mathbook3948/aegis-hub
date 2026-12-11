import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, launchApp, pick, readServerPid, test } from './fixture.ts'

const BASE = 'https://app.example.com'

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
  db.prepare(
    "INSERT INTO scan_run (scan_id, status, started_at, finished_at) VALUES (?, 'done', '2026-01-01T00:00:00.000Z', '2026-01-01T00:10:00.000Z')"
  ).run(scan)
  db.prepare(
    "INSERT INTO node (scan_id, kind, state, title, detail, payload_json) VALUES (?, 'finding', 'confirmed', 'Admin panel without login', 'Require a login.', ?)"
  ).run(scan, JSON.stringify({ severity: 'high', category: 'A01', urls: [`${BASE}/admin`] }))
  const asset = db.prepare("INSERT INTO asset (target_id, scan_id, kind, key, detail_json) VALUES (?, ?, 'url', ?, ?)")
  for (const [path, status] of [
    ['/admin', 200],
    ['/api/internal/debug', 500],
    ['/login', 200]
  ] as const) {
    const url = `${BASE}${path}`
    asset.run(target, scan, `GET ${url}`, JSON.stringify({ url, method: 'GET', status, tool: 'curl' }))
  }
  asset.run(
    target,
    scan,
    `POST ${BASE}/api/users`,
    JSON.stringify({
      url: `${BASE}/api/users`,
      method: 'POST',
      status: null,
      tool: 'insert_assets',
      params: ['email', 'role'],
      source: `${BASE}/assets/main.js`
    })
  )
  db.prepare("INSERT INTO asset (target_id, scan_id, kind, key, detail_json) VALUES (?, ?, 'port', '22', ?)").run(
    target,
    scan,
    JSON.stringify({ port: 22, banner: 'SSH-2.0-OpenSSH_9.6' })
  )
  db.close()
}

test('discovered assets split into kinds, filter web paths and open a path with its findings', async () => {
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
      await page.locator('[data-sidebar="menu-button"]', { hasText: 'Targets' }).click()
      await page.getByRole('row', { name: 'Open app.example.com' }).click()
      await page.getByRole('tab', { name: 'Discovered assets' }).click()

      await expect(page.getByRole('radio', { name: /Web paths/ })).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByRole('cell', { name: '/api/internal/debug', exact: true })).toBeVisible()

      await pick(page, 'Status', '5xx server error')
      await expect(page.getByRole('cell', { name: '/admin', exact: true })).toHaveCount(0)
      await pick(page, 'Status', 'All statuses')
      await page.getByLabel('Search paths').fill('adm')
      await expect(page.getByRole('cell', { name: '/login', exact: true })).toHaveCount(0)

      await page.getByRole('row', { name: `Details for GET ${BASE}/admin` }).click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByText(`${BASE}/admin`)).toBeVisible()
      await sheet.getByRole('row', { name: /Admin panel without login/ }).click()
      await expect(page.getByRole('dialog').getByText('Require a login.')).toBeVisible()

      await page.keyboard.press('Escape')
      await page.getByLabel('Search paths').fill('users')
      await page.getByRole('row', { name: `Details for POST ${BASE}/api/users` }).click()
      await expect(page.getByRole('dialog').getByText('email, role')).toBeVisible()
      await expect(page.getByRole('dialog').getByText(`${BASE}/assets/main.js`)).toBeVisible()

      await page.keyboard.press('Escape')
      await page.getByRole('radio', { name: /Open ports/ }).click()
      await page.getByRole('row', { name: 'Details for Port 22' }).click()
      await expect(page.getByRole('dialog').getByText('SSH-2.0-OpenSSH_9.6')).toBeVisible()
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
