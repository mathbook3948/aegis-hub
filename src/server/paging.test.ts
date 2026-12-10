import type { Finding, Page, PageParams } from '@shared/api'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { type AegisDb, openDatabase } from './db'
import { pageFindings, summarizeFindings, updateFinding } from './findings'
import { decodeCursor, encodeCursor, pageLimit } from './paging'
import { ScanStore } from './scan/store'
import { countTargets, createTarget, pageTargetActivity, pageTargets } from './targets'

let db: AegisDb

beforeEach(() => {
  db = openDatabase(':memory:')
})

afterEach(() => {
  db.close()
})

function collect<T>(load: (params: PageParams) => Page<T>, limit: number): T[] {
  const out: T[] = []
  let cursor: string | null = null
  for (let guard = 0; guard < 1000; guard += 1) {
    const page = load({ cursor, limit })
    out.push(...page.items)
    if (page.next === null) return out
    cursor = page.next
  }
  throw new Error('paging did not end')
}

test('limits are clamped and cursors must match their shape', () => {
  expect(pageLimit({})).toBe(50)
  expect(pageLimit({ limit: 0 })).toBe(50)
  expect(pageLimit({ limit: 5000 })).toBe(200)
  expect(decodeCursor(encodeCursor([3, 'a']), ['number', 'string'])).toEqual([3, 'a'])
  expect(decodeCursor(null, ['number'])).toBeNull()
  expect(() => decodeCursor(encodeCursor(['3']), ['number'])).toThrow()
  expect(() => decodeCursor('%%%', ['number'])).toThrow()
})

test('targets page by id and filter by name', () => {
  const values = ['a.example.com', 'b.example.com', 'c.test.org', 'd.example.com', 'e.test.org']
  for (const value of values) createTarget(db, { kind: 'host', value, ownerConfirmed: true })
  expect(collect((p) => pageTargets(db, p), 2).map((t) => t.value)).toEqual(values)
  expect(collect((p) => pageTargets(db, { ...p, query: ' TEST ' }), 1).map((t) => t.value)).toEqual([
    'c.test.org',
    'e.test.org'
  ])
})

test('target counts include tested and running targets', () => {
  const store = new ScanStore(db)
  const a = createTarget(db, { kind: 'host', value: 'a.example.com', ownerConfirmed: true })
  const b = createTarget(db, { kind: 'host', value: 'b.example.com', ownerConfirmed: true })
  createTarget(db, { kind: 'host', value: 'c.example.com', ownerConfirmed: true })
  store.markRunning(store.ensureScan(a.id).id, 'en', true)
  store.finish(store.scanOf(a.id)?.id ?? 0, 'done')
  store.markRunning(store.ensureScan(b.id).id, 'en', true)
  expect(countTargets(db)).toEqual({ targets: 3, tested: 2, active: 1 })
})

test('target activity lists running targets first, then the most recently active', () => {
  const store = new ScanStore(db)
  const ids = ['a', 'b', 'c', 'd', 'e'].map(
    (name) => createTarget(db, { kind: 'host', value: `${name}.example.com`, ownerConfirmed: true }).id
  )
  const [a, b, c, d] = ids.map((id) => store.ensureScan(id ?? 0).id)
  for (const scan of [a, b, c, d]) store.markRunning(scan ?? 0, 'en', true)
  store.finish(a ?? 0, 'done')
  store.finish(b ?? 0, 'done')
  db.prepare("UPDATE scan SET started_at = '2020-01-01T00:00:00.000Z', finished_at = NULL WHERE id IN (?, ?)").run(
    a ?? 0,
    b ?? 0
  )
  store.addNode(b ?? 0, { kind: 'fact', state: 'confirmed', title: 'later', detail: '', payload: {} })
  db.prepare(
    "UPDATE scan SET started_at = '2021-01-01T00:00:00.000Z', paused_at = '2021-01-02T00:00:00.000Z' WHERE id = ?"
  ).run(d ?? 0)
  const order = collect((p) => pageTargetActivity(db, p), 1).map((row) => row.target.value)
  expect(order).toEqual(['c.example.com', 'b.example.com', 'd.example.com', 'a.example.com'])
})

function seedFindings(): { first: number; second: number } {
  const store = new ScanStore(db)
  const one = createTarget(db, { kind: 'host', value: 'one.example.com', ownerConfirmed: true })
  const two = createTarget(db, { kind: 'host', value: 'two.example.com', ownerConfirmed: true })
  const scans = [store.ensureScan(one.id).id, store.ensureScan(two.id).id]
  const severities = ['low', 'critical', 'high', 'info', 'medium']
  for (let i = 0; i < 25; i += 1) {
    store.addNode(scans[i % 2] ?? 0, {
      kind: 'finding',
      state: 'confirmed',
      title: `Finding ${i}`,
      detail: i === 7 ? 'needle in the detail' : 'plain',
      payload: { severity: severities[i % severities.length], category: 'A01' }
    })
  }
  return { first: one.id, second: two.id }
}

test('findings page in severity order without gaps or repeats', () => {
  seedFindings()
  const all = collect((p) => pageFindings(db, p), 4)
  expect(all).toHaveLength(25)
  expect(new Set(all.map((f) => f.id)).size).toBe(25)
  const rank = (f: Finding) => ['critical', 'high', 'medium', 'low', 'info'].indexOf(f.severity)
  for (let i = 1; i < all.length; i += 1) {
    const prev = all[i - 1] as Finding
    const cur = all[i] as Finding
    expect(rank(prev) < rank(cur) || (rank(prev) === rank(cur) && prev.id > cur.id)).toBe(true)
  }
})

test('findings filter by target, severity, status and text on the server', () => {
  const { first } = seedFindings()
  expect(collect((p) => pageFindings(db, { ...p, targetId: first }), 3).every((f) => f.targetId === first)).toBe(true)
  expect(collect((p) => pageFindings(db, { ...p, severity: 'critical' }), 2)).toHaveLength(5)
  expect(collect((p) => pageFindings(db, { ...p, query: 'NEEDLE' }), 2).map((f) => f.title)).toEqual(['Finding 7'])
  const [fixed] = pageFindings(db, { severity: 'critical', limit: 1 }).items
  updateFinding(db, { findingId: fixed?.id ?? 0, status: 'fixed' })
  expect(collect((p) => pageFindings(db, { ...p, status: 'unresolved' }), 5)).toHaveLength(24)
  expect(pageFindings(db, { status: 'fixed' }).items.map((f) => f.id)).toEqual([fixed?.id])
  const summary = summarizeFindings(db)
  expect(summary).toMatchObject({ total: 25, reproduced: 0 })
  expect(summary.unresolved).toEqual({ critical: 4, high: 5, medium: 5, low: 5, info: 5 })
  expect(Object.values(summarizeFindings(db, first).unresolved).reduce((a, b) => a + b, 0)).toBe(13)
})
