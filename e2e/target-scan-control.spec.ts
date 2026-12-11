import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { addTarget, expect, goTo, pick, test } from './fixture.ts'

let llm: Server
let baseUrl: string

test.beforeAll(async () => {
  llm = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'slow-model' }] }))
    }
  })
  await new Promise<void>((resolve) => llm.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(llm.address() as AddressInfo).port}/v1`
})

test.afterAll(() => {
  llm.closeAllConnections()
  return new Promise<void>((resolve) => llm.close(() => resolve()))
})

test('the target row button pauses a running scan and resumes a paused one', async ({ page }) => {
  test.setTimeout(60_000)
  const target = 'https://app.example.com/'
  await goTo(page, 'Model')
  await page.getByRole('button', { name: 'Add connection' }).click()
  await pick(page, 'Provider', 'OpenAI-compatible')
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Base URL').fill(baseUrl)
  await sheet.getByLabel('Model id').fill('slow-model')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet).toHaveCount(0)

  await goTo(page, 'Targets')
  await addTarget(page, target)
  await page.getByRole('button', { name: `Start testing ${target}` }).click()
  await expect(page.getByRole('heading', { level: 2, name: target })).toBeVisible()
  await page.getByRole('button', { name: 'All targets' }).click()

  const pause = page.getByRole('button', { name: `Pause testing ${target}` })
  const resume = page.getByRole('button', { name: `Resume testing ${target}` })
  const start = page.getByRole('button', { name: `Start testing ${target}` })
  await expect(pause).toBeEnabled()
  await expect(start).toHaveCount(0)
  await pause.click()
  await expect(resume).toBeVisible()
  await expect(pause).toHaveCount(0)
  await resume.click()
  await expect(pause).toBeVisible()
})

test('a target cannot be removed while its scan is running', async ({ page }) => {
  test.setTimeout(60_000)
  const target = 'https://busy.example.com/'
  await goTo(page, 'Model')
  await page.getByRole('button', { name: 'Add connection' }).click()
  await pick(page, 'Provider', 'OpenAI-compatible')
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Base URL').fill(baseUrl)
  await sheet.getByLabel('Model id').fill('slow-model')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet).toHaveCount(0)

  await goTo(page, 'Targets')
  await addTarget(page, target)
  const remove = page.getByRole('button', { name: `Remove ${target}` })
  await expect(remove).toBeEnabled()
  await page.getByRole('button', { name: `Start testing ${target}` }).click()
  await expect(page.getByRole('heading', { level: 2, name: target })).toBeVisible()
  await expect(remove).toBeDisabled()
  await page.getByRole('button', { name: 'All targets' }).click()
  await expect(remove).toBeDisabled()
  await remove.hover({ force: true })
  await expect(page.getByRole('tooltip')).toHaveText('Cancel the running scan before removing this target')

  await page.getByRole('button', { name: `Pause testing ${target}` }).click()
  await expect(remove).toBeDisabled()
  await page.getByRole('cell', { name: target, exact: true }).click()
  await page.getByRole('button', { name: 'Cancel scan' }).click()
  await expect(remove).toBeEnabled()
})

test('target settings are locked with a notice while the scan is running', async ({ page }) => {
  test.setTimeout(60_000)
  const target = 'https://locked.example.com/'
  await goTo(page, 'Model')
  await page.getByRole('button', { name: 'Add connection' }).click()
  await pick(page, 'Provider', 'OpenAI-compatible')
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Base URL').fill(baseUrl)
  await sheet.getByLabel('Model id').fill('slow-model')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet).toHaveCount(0)

  await goTo(page, 'Targets')
  await addTarget(page, target)
  await page.getByRole('button', { name: `Start testing ${target}` }).click()
  await expect(page.getByRole('heading', { level: 2, name: target })).toBeVisible()
  await page.getByRole('tab', { name: 'Settings' }).click()

  const notice = page.getByRole('alert')
  await expect(notice).toContainText('Settings are locked while a scan is running')
  await expect(page.getByLabel('Requests per minute')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()

  await page.getByRole('button', { name: 'Cancel scan' }).click()
  await expect(notice).toHaveCount(0)
  await expect(page.getByLabel('Requests per minute')).toBeEnabled()
})
