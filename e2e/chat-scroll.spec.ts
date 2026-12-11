import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { addTarget, expect, goTo, pick, test } from './fixture.ts'

let llm: Server
let baseUrl: string
const streams = new Set<ServerResponse>()

function chunk(content: string) {
  return `data: ${JSON.stringify({
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'stream-model',
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  })}\n\n`
}

test.beforeAll(async () => {
  llm = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'stream-model' }] }))
      return
    }
    req.resume()
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    streams.add(res)
    let n = 0
    const timer = setInterval(() => {
      n += 1
      res.write(chunk(`Line ${n}.\n\n`))
    }, 20)
    res.on('close', () => {
      clearInterval(timer)
      streams.delete(res)
    })
  })
  await new Promise<void>((resolve) => llm.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(llm.address() as AddressInfo).port}/v1`
})

test.afterAll(() => {
  llm.closeAllConnections()
  return new Promise<void>((resolve) => llm.close(() => resolve()))
})

test('scrolling up in a streaming chat stops following until the bottom is reached again', async ({ page }) => {
  test.setTimeout(60_000)
  const target = 'https://app.example.com/'
  await goTo(page, 'Model')
  await page.getByRole('button', { name: 'Add connection' }).click()
  await pick(page, 'Provider', 'OpenAI-compatible')
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Base URL').fill(baseUrl)
  await sheet.getByLabel('Model id').fill('stream-model')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet).toHaveCount(0)

  await goTo(page, 'Targets')
  await addTarget(page, target)
  await page.getByRole('button', { name: `Start testing ${target}` }).click()
  await page.getByRole('tab', { name: /Agents/ }).click()
  await page.getByRole('button', { name: /Planner/ }).click()

  const chat = page.getByRole('heading', { name: 'Planner', level: 3 }).locator('xpath=ancestor::section')
  const viewport = chat.locator('[data-slot="scroll-area-viewport"]')
  const gap = () => viewport.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
  await expect.poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(600)
  await expect.poll(gap).toBeLessThan(2)

  await viewport.hover()
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, -8)
    await page.waitForTimeout(16)
  }
  const after = await viewport.evaluate((el) => el.scrollTop)
  await page.waitForTimeout(500)
  expect(await viewport.evaluate((el) => el.scrollTop)).toBe(after)
  expect(await gap()).toBeGreaterThan(80)

  await page.mouse.wheel(0, 100_000)
  await expect.poll(gap).toBeLessThan(2)
  const height = await viewport.evaluate((el) => el.scrollHeight)
  await expect.poll(() => viewport.evaluate((el) => el.scrollHeight)).toBeGreaterThan(height)
  await expect.poll(gap).toBeLessThan(2)
})
