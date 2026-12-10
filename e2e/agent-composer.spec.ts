import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, launchApp, test } from './fixture.ts'

function seedRunning(file: string) {
  const db = new DatabaseSync(file)
  const project =
    (db.prepare('SELECT id FROM project ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id ??
    Number(db.prepare("INSERT INTO project (name) VALUES ('default')").run().lastInsertRowid)
  const target = Number(
    db.prepare("INSERT INTO target (project_id, kind, value) VALUES (?, 'host', 'app.example.com')").run(project)
      .lastInsertRowid
  )
  const scan = Number(
    db.prepare("INSERT INTO scan (target_id, status) VALUES (?, 'running')").run(target).lastInsertRowid
  )
  db.prepare(
    "INSERT INTO scan_run (scan_id, status, started_at) VALUES (?, 'running', '2026-01-01T00:00:00.000Z')"
  ).run(scan)
  const node = (kind: string, state: string, title: string, payload: object = {}) =>
    Number(
      db
        .prepare('INSERT INTO node (scan_id, kind, state, title, payload_json) VALUES (?, ?, ?, ?, ?)')
        .run(scan, kind, state, title, JSON.stringify(payload)).lastInsertRowid
    )
  const goal = node('goal', 'open', 'Find vulnerabilities on app.example.com')
  const recon = node('intent', 'running', 'recon', { checklist: '01_recon' })
  db.prepare('INSERT INTO edge (src_id, rel, dst_id) VALUES (?, ?, ?)').run(goal, 'spawns', recon)
  db.prepare(
    "INSERT INTO agent_message (scan_id, node_id, agent, model, text, tool_calls_json, stop_reason, input_tokens, output_tokens) VALUES (?, ?, 'worker', 'demo-model', 'Fetching the home page first.', ?, 'toolUse', 1200, 80)"
  ).run(scan, recon, JSON.stringify([{ name: 'curl', args: '{"url":"https://app.example.com/"}' }]))
  db.close()
}

test('a running check turns the send button into a stop button while the input is empty', async () => {
  test.setTimeout(60_000)
  const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
  try {
    const app = await launchApp(profile)
    try {
      const page = await app.firstWindow()
      await expect(page.locator('[data-server-state="online"]')).toBeVisible({ timeout: 20_000 })
      seedRunning(join(profile, 'aegis.db'))
      await page.locator('[data-sidebar="menu-button"]', { hasText: 'Targets' }).click()
      await page.getByRole('row', { name: 'Open app.example.com' }).click()
      await page.getByRole('button', { name: /Recon/ }).click()
      await expect(page.getByText('Fetching the home page first.')).toBeVisible()

      const chat = page.getByRole('heading', { name: 'Recon', level: 3 }).locator('xpath=ancestor::section')
      await expect(chat.getByRole('button', { name: 'Cancel check' })).toHaveCount(1)
      await expect(chat.getByRole('button', { name: 'Send message' })).toHaveCount(0)

      const input = chat.getByRole('textbox')
      await input.fill('Also look at /api/v2.')
      await expect(chat.getByRole('button', { name: 'Send message' })).toBeEnabled()
      await expect(chat.getByRole('button', { name: 'Cancel check' })).toHaveCount(0)

      await input.fill('')
      await expect(chat.getByRole('button', { name: 'Cancel check' })).toBeEnabled()
    } finally {
      await app.close()
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})
