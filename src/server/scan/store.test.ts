import { afterEach, expect, test } from 'vitest'
import type { AnyAsset, AssetKind } from '@shared/api'
import { pageAssets } from '../assets'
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
