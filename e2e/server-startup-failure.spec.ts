import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test } from '@playwright/test'

test('a database that cannot be opened stops the server without a restart loop', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'aegis-e2e-'))
  mkdirSync(join(profile, 'aegis.db'))
  const app = await _electron.launch({ args: ['.', `--user-data-dir=${profile}`, '--hidden-window'] })
  let log = ''
  app.process().stdout?.on('data', (chunk) => (log += chunk))
  app.process().stderr?.on('data', (chunk) => (log += chunk))
  try {
    await app.firstWindow()
    await expect.poll(() => log, { message: 'main reports the failed start' }).toContain('not restarting')
    await new Promise((resolve) => setTimeout(resolve, 3000))
    expect(log.match(/cannot open the database/g), 'the server tried to open the database once').toHaveLength(1)
  } finally {
    await app.close()
    rmSync(profile, { recursive: true, force: true })
  }
})
