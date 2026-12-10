import { afterEach, expect, test, vi } from 'vitest'
import type { AnyAsset, AssetKind } from '@shared/api'
import { countAssets, pageAssets } from '../assets'
import { type AegisDb, openDatabase } from '../db'
import { createTarget } from '../targets'
import { ScanStore } from './store'

const dbs: AegisDb[] = []

function allAssets(db: AegisDb, targetId: number, kind: AssetKind, limit = 200): AnyAsset[] {
  const out: AnyAsset[] = []
  let cursor: string | undefined
  for (;;) {
    const page = pageAssets(db, targetId, kind, { cursor, limit })
    out.push(...page.items)
    if (page.next === null) return out
    cursor = page.next
  }
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

test('assets are capped per kind, and known assets keep updating at the cap', () => {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const store = new ScanStore(db)
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  const first = store.ensureScan(target.id).id
  for (let i = 0; i < 1001; i += 1) {
    store.recordAsset(first, 'url', `GET /p${i}`, { url: `https://app.example.com/p${i}`, method: 'GET', status: 200 })
  }
  store.recordAsset(first, 'port', '22', { port: 22, banner: '' })
  const second = store.ensureScan(target.id).id
  store.recordAsset(second, 'url', 'GET /p0', { url: 'https://app.example.com/p0', method: 'GET', status: 404 })
  const urls = allAssets(db, target.id, 'url')
  expect(urls).toHaveLength(1000)
  expect(new Set(urls.map((a) => a.id)).size).toBe(1000)
  expect(allAssets(db, target.id, 'port')).toHaveLength(1)
  expect(urls.find((a) => a.kind === 'url' && a.detail.url.endsWith('/p0'))).toMatchObject({
    scanId: second,
    detail: { status: 404 }
  })
})

test('ports page in numeric order across cursors', () => {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const store = new ScanStore(db)
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  const scan = store.ensureScan(target.id).id
  for (const port of [8080, 443, 80, 22]) store.recordAsset(scan, 'port', String(port), { port, banner: '' })
  const ports = allAssets(db, target.id, 'port', 1).map((a) => (a.kind === 'port' ? a.detail.port : 0))
  expect(ports).toEqual([22, 80, 443, 8080])
  expect(() => pageAssets(db, target.id, 'port', { cursor: 'nope' })).toThrow()
})

test('web paths filter by text and status class and sort by URL', () => {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const store = new ScanStore(db)
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  const scan = store.ensureScan(target.id).id
  const paths: [string, string, number | null][] = [
    ['POST', '/api/chat', 200],
    ['GET', '/admin', 403],
    ['GET', '/api/chat', 500],
    ['GET', '/old', null]
  ]
  for (const [method, path, status] of paths) {
    const url = `https://app.example.com${path}`
    store.recordAsset(scan, 'url', `${method} ${url}`, { url, method, status, tool: 'curl' })
  }
  const list = (params: Parameters<typeof pageAssets>[3]) =>
    pageAssets(db, target.id, 'url', params).items.map((a) =>
      a.kind === 'url' ? `${a.detail.method} ${new URL(a.detail.url).pathname}` : ''
    )
  expect(list({ limit: 1 })).toEqual(['GET /admin'])
  expect(allAssets(db, target.id, 'url', 1).map((a) => (a.kind === 'url' ? a.detail.url : ''))).toEqual([
    'https://app.example.com/admin',
    'https://app.example.com/api/chat',
    'https://app.example.com/api/chat',
    'https://app.example.com/old'
  ])
  expect(list({ query: 'API/' })).toEqual(['POST /api/chat', 'GET /api/chat'])
  expect(list({ query: 'example' })).toEqual([])
  expect(list({ query: 'get' })).toEqual([])
  expect(list({ status: '5xx' })).toEqual(['GET /api/chat'])
  expect(list({ status: '4xx' })).toEqual(['GET /admin'])
  expect(list({ status: 'none' })).toEqual(['GET /old'])
  expect(countAssets(db, target.id)).toEqual({ port: 0, url: 4, tls: 0 })
})

test('a chat keeps the order entries were written in when they share a millisecond', () => {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const store = new ScanStore(db)
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  const scan = store.ensureScan(target.id).id
  const node = store.addNode(scan, { kind: 'intent', state: 'running', title: 'Recon' })
  const reply = (text: string) =>
    store.recordMessage(scan, node, 'worker', {
      connection: 'c',
      model: 'm',
      thinking: `thought about ${text}`,
      text,
      toolCalls: [],
      stopReason: 'stop',
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0
    })
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-10T00:00:00.000Z'))
  try {
    reply('first')
    store.addAttempt({
      scanId: scan,
      nodeId: node,
      tool: 'curl',
      request: { url: 'https://app.example.com/' },
      responseExcerpt: 'ok',
      error: null,
      durationMs: 1
    })
    store.addOwnerMessage(scan, node, 'look here')
    reply('second')
  } finally {
    now.mockRestore()
  }
  const items = store.chat(scan, node).items
  expect(items.map((e) => e.kind)).toEqual(['agent', 'owner', 'tool', 'agent'])
  expect(items[0]).toMatchObject({ thinking: 'thought about second', text: 'second' })
})

test('cited evidence must be a fact or finding of the same graph', () => {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const store = new ScanStore(db)
  const scan = store.ensureScan(createTarget(db, { kind: 'host', value: 'a.example.com', ownerConfirmed: true }).id).id
  const other = store.ensureScan(createTarget(db, { kind: 'host', value: 'b.example.com', ownerConfirmed: true }).id).id
  const intent = store.addNode(scan, { kind: 'intent', state: 'open', title: 'i', detail: '' })
  const fact = store.addNode(scan, { kind: 'fact', state: 'confirmed', title: 'f', detail: '' })
  const finding = store.addNode(scan, { kind: 'finding', state: 'confirmed', title: 'x', detail: '' })
  const elsewhere = store.addNode(other, { kind: 'fact', state: 'confirmed', title: 'g', detail: '' })
  expect(store.evidence(scan, [fact, finding, fact]).map((n) => n.id)).toEqual([fact, finding])
  expect(() => store.evidence(scan, [intent])).toThrow(`Node ${intent} is not a fact or finding of this graph.`)
  expect(() => store.evidence(scan, [elsewhere])).toThrow()
  expect(() => store.evidence(scan, [finding], true)).toThrow(`Node ${finding} is not a fact of this graph.`)
})
