import { afterEach, expect, test } from 'vitest'
import { listAssets } from '../assets'
import { type AegisDb, openDatabase } from '../db'
import { createTarget } from '../targets'
import { ScanStore } from './store'

const dbs: AegisDb[] = []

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
  const assets = listAssets(db, target.id)
  expect(assets.urls).toHaveLength(1000)
  expect(assets.ports).toHaveLength(1)
  expect(assets.urls.find((a) => a.detail.url.endsWith('/p0'))).toMatchObject({
    scanId: second,
    detail: { status: 404 }
  })
})
