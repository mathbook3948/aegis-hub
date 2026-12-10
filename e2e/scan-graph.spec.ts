import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, launchApp, test } from './fixture.ts'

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
  db.prepare(
    "INSERT INTO scan_run (scan_id, status, started_at, finished_at) VALUES (?, 'done', '2026-01-01T00:00:00.000Z', '2026-01-01T00:10:00.000Z')"
  ).run(scan)
  const node = (kind: string, state: string, title: string, payload: object = {}) =>
    Number(
      db
        .prepare('INSERT INTO node (scan_id, kind, state, title, payload_json) VALUES (?, ?, ?, ?, ?)')
        .run(scan, kind, state, title, JSON.stringify(payload)).lastInsertRowid
    )
  const link = (src: number, rel: string, dst: number) =>
    db.prepare('INSERT INTO edge (src_id, rel, dst_id) VALUES (?, ?, ?)').run(src, rel, dst)
  const goal = node('goal', 'met', 'Find vulnerabilities on app.example.com')
  const recon = node('intent', 'done', 'recon', {
    checklist: '01_recon',
    outcome: { kind: 'finished', summary: 'Mapped the site' }
  })
  const fact = node('fact', 'confirmed', 'Server header reveals nginx')
  link(goal, 'spawns', recon)
  link(recon, 'yields', fact)
  db.prepare(
    "INSERT INTO attempt (scan_id, node_id, tool, request_json, response_excerpt, duration_ms) VALUES (?, ?, 'curl', ?, 'HTTP 200', 12)"
  ).run(scan, recon, JSON.stringify({ method: 'GET', url: 'https://app.example.com/' }))
  db.prepare(
    "INSERT INTO agent_message (scan_id, node_id, agent, model, text, tool_calls_json, stop_reason, input_tokens, output_tokens) VALUES (?, ?, 'worker', 'demo-model', 'Fetching the home page first.', ?, 'toolUse', 1200, 80)"
  ).run(scan, recon, JSON.stringify([{ name: 'curl', args: '{"url":"https://app.example.com/"}' }]))
  db.prepare(
    "INSERT INTO owner_message (scan_id, node_id, text, created_at, delivered_at) VALUES (?, ?, 'Also look at /api/v2.', '2026-01-01T00:01:00.000Z', '2026-01-01T00:02:00.000Z')"
  ).run(scan, recon)
  db.close()
}

test('a target shows its graph and a node opens its details and tool calls', async () => {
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
      await expect(page.getByText('Fetching the home page first.')).toBeVisible()
      await expect(page.getByText('Also look at /api/v2.')).toBeVisible()
      await page.getByRole('tab', { name: 'Overview' }).click()
      await expect(page.getByText('Goal met').first()).toBeVisible()
      await expect(page.getByText('1,200 in, 80 out')).toBeVisible()
      await page.getByRole('tab', { name: 'Node graph' }).click()
      const graph = page.getByTestId('scan-graph')
      await expect(graph.locator('.react-flow__node')).toHaveCount(3)
      await expect(graph.locator('.react-flow__edge')).toHaveCount(2)

      await graph.getByRole('button', { name: 'Intent: Recon' }).click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByRole('heading', { name: 'Recon' })).toBeVisible()
      await expect(sheet.getByText('Mapped the site')).toBeVisible()
      await expect(sheet.getByRole('heading', { name: 'Tool calls', exact: true })).toBeVisible()
      await sheet.getByText('GET https://app.example.com/').click()
      await expect(sheet.getByText('HTTP 200')).toBeVisible()
      await expect(sheet.getByRole('heading', { name: 'Agent messages', exact: true })).toBeVisible()
      await sheet.getByText('Fetching the home page first.').first().click()
      await expect(sheet.getByText('"url": "https://app.example.com/"')).toHaveCount(2)
      await expect(sheet.getByRole('button', { name: 'Run again' })).toHaveCount(0)
      await expect(sheet.getByText('Also look at /api/v2.')).toBeVisible()
      await expect(sheet.getByText('Delivered')).toBeVisible()
      await expect(sheet.getByRole('button', { name: 'Send message' })).toHaveCount(0)

      await sheet.getByRole('button', { name: /Server header reveals nginx/ }).click()
      await expect(sheet.getByRole('heading', { name: 'Server header reveals nginx' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)

      await graph.getByRole('button', { name: /^Goal:/ }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog').getByText('Leads to')).toBeVisible()
      await page.keyboard.press('Escape')

      await page.getByRole('tab', { name: 'Timeline' }).click()
      await expect(page.getByText('Run started')).toBeVisible()
      await expect(page.getByText('Run finished')).toBeVisible()
      await expect(page.getByText('Also look at /api/v2.')).toBeVisible()
      await expect(page.getByText('Fetching the home page first.')).toBeVisible()
      await page.getByRole('tab', { name: 'Tool calls' }).click()
      const callRow = page.getByRole('row', { name: 'Open GET https://app.example.com/' })
      await expect(callRow.getByText('OK', { exact: true })).toBeVisible()
      await callRow.click()
      const call = page.getByRole('dialog')
      await expect(call.getByRole('heading', { name: 'GET https://app.example.com/' })).toBeVisible()
      await expect(call.getByText('HTTP 200')).toBeVisible()
      await call.getByRole('button', { name: /Recon/ }).click()
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Recon' })).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByRole('tab', { name: 'Findings' }).click()
      await expect(page.getByText('No findings yet.').first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Report' })).toHaveCount(0)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
