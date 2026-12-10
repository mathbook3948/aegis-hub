import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { addTarget, expect, goTo, pick, test } from './fixture.ts'

let llm: Server
let baseUrl: string
const seenKeys: string[] = []

function sse(res: import('node:http').ServerResponse, chunks: object[]) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const chunk of chunks) res.write(`data: ${JSON.stringify(chunk)}\n\n`)
  res.end('data: [DONE]\n\n')
}

test.beforeAll(async () => {
  llm = createServer((req, res) => {
    seenKeys.push(req.headers.authorization ?? '')
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: 'tiny-tools', context_length: 32768 }, { id: 'tiny-chat' }] }))
      return
    }
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      const request = JSON.parse(body) as { model: string; tools?: unknown[] }
      const base = { id: 'c1', object: 'chat.completion.chunk', created: 0, model: request.model }
      if (!request.tools) {
        sse(res, [
          { ...base, choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }] },
          { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }
        ])
      } else if (request.model === 'tiny-tools') {
        sse(res, [
          {
            ...base,
            choices: [
              {
                index: 0,
                delta: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'report_port', arguments: '{"port":443}' }
                    }
                  ]
                },
                finish_reason: null
              }
            ]
          },
          { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }
        ])
      } else {
        sse(res, [
          { ...base, choices: [{ index: 0, delta: { role: 'assistant', content: 'port 443' }, finish_reason: null }] },
          { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }
        ])
      }
    })
  })
  await new Promise<void>((resolve) => llm.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(llm.address() as AddressInfo).port}/v1`
})

test.afterAll(() => new Promise<void>((resolve) => llm.close(() => resolve())))

test.describe.configure({ timeout: 60_000 })

test.beforeEach(({ page }) => goTo(page, 'Model'))

async function openNew(page: Page, provider: string) {
  await page.getByRole('button', { name: 'Add connection' }).click()
  await pick(page, 'Provider', provider)
}

const sheet = (page: Page) => page.getByRole('dialog')

test('a first connection uses the recommended model and takes both roles', async ({ page }) => {
  await expect(page.getByText('No connections yet.')).toBeVisible()
  await openNew(page, 'OpenAI')
  await expect(sheet(page).getByRole('combobox', { name: 'Model' })).toHaveText('Recommended model')
  await expect(
    sheet(page)
      .getByText(/^Context /)
      .first()
  ).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet(page)).toHaveCount(0)
  const row = page.getByRole('row', { name: 'Edit openai' })
  await expect(row.getByText('Planner')).toBeVisible()
  await expect(row.getByText('Checker')).toBeVisible()
  await page.getByRole('button', { name: 'Set roles' }).click()
  await expect(sheet(page).getByRole('combobox', { name: 'Planner First choice' })).toHaveText('openai')
})

test('an OpenAI-compatible server lists its models and the test checks replies and tool calls', async ({ page }) => {
  await openNew(page, 'OpenAI-compatible')
  await sheet(page).getByLabel('Base URL').fill(`${baseUrl}/`)
  await sheet(page).getByLabel('API key').fill('sk-local-e2e')
  await sheet(page).getByRole('button', { name: 'Load models' }).click()
  await expect(sheet(page).getByText('2 models found.')).toBeVisible()
  await pick(page, 'Pick from the list', 'tiny-chat')
  await expect(sheet(page).getByLabel('Model id')).toHaveValue('tiny-chat')

  await sheet(page).getByRole('button', { name: 'Test connection' }).click()
  const result = sheet(page).getByRole('status')
  await expect(result).toContainText('Answers')
  await expect(result).toContainText('did not call the tool')

  await sheet(page).getByLabel('Model id').fill('tiny-tools')
  await expect(sheet(page).getByText('Context 32.8K')).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Test connection' }).click()
  await expect(result).not.toContainText('did not call the tool')
  await expect(result.getByText(/\d+ ms/)).toHaveCount(2)
  expect(seenKeys).toContain('Bearer sk-local-e2e')

  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click()
  const row = page.getByRole('row', { name: 'Edit tiny-tools' })
  await expect(row).toContainText(`tiny-tools @ ${baseUrl}`)
  await expect(row.getByText('Passed')).toBeVisible()
  await expect(page.locator('body')).not.toContainText('sk-local-e2e')
  await row.click()
  await expect(sheet(page).getByLabel('API key')).toHaveAttribute('placeholder', /ending in -e2e/)
})

test('planner and checker can use different connections', async ({ page }) => {
  test.setTimeout(120_000)
  for (const name of ['big', 'small']) {
    await openNew(page, 'OpenAI')
    await sheet(page).getByLabel('Name').fill(name)
    await sheet(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('row', { name: `Edit ${name}` })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Set roles' }).click()
  await pick(page, 'Checker First choice', 'small')
  await pick(page, 'Checker Fallback 1', 'big')
  await sheet(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByRole('row', { name: 'Edit big' }).getByText('Checker', { exact: true })).toBeVisible()
  await expect(page.getByRole('row', { name: 'Edit small' }).getByText('Checker', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Set roles' }).click()
  await pick(page, 'Checker First choice', 'small')
  await pick(page, 'Checker Fallback 1', 'big')
  await pick(page, 'Verifier First choice', 'small')
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByRole('row', { name: 'Edit small' }).getByText('Checker', { exact: true })).toBeVisible()
  await expect(page.getByRole('row', { name: 'Edit big' }).getByText('Checker', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('row', { name: 'Edit big' }).getByText('Checker fallback')).toBeVisible()
  await expect(page.getByRole('row', { name: 'Edit small' }).getByText('Verifier', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Remove small' }).click()
  await expect(page.getByRole('row', { name: 'Edit small' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Set roles' }).click()
  await expect(sheet(page).getByRole('combobox', { name: 'Checker First choice' })).toHaveText('big')
  await expect(sheet(page).getByRole('combobox', { name: 'Verifier First choice' })).toHaveText('Same as Checker')
})

test('starting a scan without an API key explains what is missing', async ({ page }) => {
  await openNew(page, 'Cerebras')
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('row', { name: /Edit / })).toBeVisible()
  await goTo(page, 'Targets')
  await addTarget(page, 'https://app.example.com/')
  await page.getByRole('button', { name: 'Start testing https://app.example.com/' }).click()
  await expect(page.getByText(/no API key for cerebras/i)).toBeVisible()
})

test('an API key is shown only by its last characters and can be deleted', async ({ page }) => {
  await openNew(page, 'Cerebras')
  await sheet(page).getByLabel('API key').fill('csk-e2e-secret')
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click()
  const row = page.getByRole('row', { name: /Edit / })
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('csk-e2e-secret')
  await row.click()
  await expect(sheet(page).getByLabel('API key')).toHaveAttribute('placeholder', /ending in cret/)
  await sheet(page).getByRole('button', { name: 'Delete key' }).click()
  await expect(sheet(page).getByText('API key deleted.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await row.click()
  await expect(sheet(page).getByLabel('API key')).toHaveAttribute('placeholder', 'Paste an API key')
})
