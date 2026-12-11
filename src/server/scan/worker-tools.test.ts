import type { AgentTool } from '@mariozechner/pi-agent-core'
import { afterEach, expect, test } from 'vitest'
import { type AegisDb, openDatabase } from '../db'
import { Guard } from '../guard/guard'
import { createTarget } from '../targets'
import { ScanStore } from './store'
import { workerTools } from './worker-tools'

const dbs: AegisDb[] = []

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

function setup() {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const store = new ScanStore(db)
  const target = createTarget(db, { kind: 'url', value: 'http://localhost/', ownerConfirmed: true })
  const scanId = store.ensureScan(target.id).id
  const intentId = store.addNode(scanId, { kind: 'intent', state: 'running', title: 'XSS' })
  const scope = { kind: 'origin', host: 'localhost', origin: 'http://localhost', port: 80 } as const
  const guard = new Guard({ scope, ratePerMin: 600, allowWriteMethods: false })
  const tools = workerTools(
    { store, guard, scanId, intentId, verifies: null, onBudgetExhausted: () => undefined },
    { summary: null, wrappingUp: false, verdict: null },
    scope
  )
  const report = tools.find((t) => t.name === 'report_finding') as AgentTool
  const call = (params: Record<string, unknown>) => report.execute('call', params as never)
  const run = (name: string, params: Record<string, unknown>) =>
    (tools.find((t) => t.name === name) as AgentTool).execute('call', params as never)
  return { store, scanId, intentId, call, run }
}

const storedXss = {
  title: 'Stored XSS',
  severity: 'medium',
  category: 'A03',
  evidence: 'POST /vulnerabilities/xss_s/ stored <script>',
  detail: 'Escape the message.',
  urls: ['http://localhost/vulnerabilities/xss_s/']
}

test('a second report on an endpoint that already has a finding is refused and names it', async () => {
  const { store, scanId, call } = setup()
  await call(storedXss)
  const [first] = store.nodesOf(scanId, 'finding')
  await expect(call({ ...storedXss, title: 'Stored XSS reproduced' })).rejects.toThrow(`#${first?.id} Stored XSS`)
  expect(store.nodesOf(scanId, 'finding')).toHaveLength(1)
})

test('a different vulnerability on the same endpoint is recorded once the existing one is listed', async () => {
  const { store, scanId, call } = setup()
  await call(storedXss)
  const [first] = store.nodesOf(scanId, 'finding')
  await call({ ...storedXss, title: 'Missing CSRF token', category: 'A01', distinct_from: [first?.id] })
  await call({ ...storedXss, title: 'Other page', urls: ['http://localhost/vulnerabilities/xss_r/?name=x'] })
  expect(store.nodesOf(scanId, 'finding').map((n) => n.title)).toEqual([
    'Stored XSS',
    'Missing CSRF token',
    'Other page'
  ])
})

test('jq and output reads are kept as tool calls, failures with their error', async () => {
  const { store, scanId, intentId, run } = setup()
  const saved = store.addAttempt({
    scanId,
    nodeId: intentId,
    tool: 'curl',
    request: { url: 'http://localhost/api' },
    output: 'GET http://localhost/api\nHTTP 200\n\n{"paths":{"/a":{},"/b":{}}}',
    error: null,
    durationMs: 1
  })
  await run('jq', { call_id: saved, filter: '.paths | length' })
  await expect(run('jq', { call_id: saved, filter: '.paths |' })).rejects.toThrow('jq failed')
  await expect(run('read_output', { call_id: saved + 99 })).rejects.toThrow()
  const calls = store.toolCallsOf(scanId).items.map((c) => store.toolCall(scanId, c.id))
  expect(calls.map((c) => [c.tool, c.error === null])).toEqual([
    ['read_output', false],
    ['jq', false],
    ['jq', true],
    ['curl', true]
  ])
  expect(store.toolOutput(scanId, calls[2].id).trim()).toBe('2')
  expect(store.lastAttempts(scanId, intentId, 30).map((a) => a.tool)).toEqual(['curl'])
})
