import type { Asset, PortAsset, TargetAssets, TlsAsset, UrlAsset } from '@shared/api'
import type { AegisDb } from './db'
import { getTarget } from './targets'

interface AssetRow {
  id: number
  scan_id: number | null
  kind: 'port' | 'url' | 'tls'
  detail_json: string
  first_seen_at: string
  last_seen_at: string
}

export function listAssets(db: AegisDb, targetId: number): TargetAssets {
  getTarget(db, targetId)
  const rows = db
    .prepare(
      'SELECT id, scan_id, kind, detail_json, first_seen_at, last_seen_at FROM asset WHERE target_id = ? ORDER BY kind, key'
    )
    .all(targetId) as unknown as AssetRow[]
  const out: TargetAssets = { ports: [], urls: [], tls: [] }
  for (const row of rows) {
    const base = { id: row.id, scanId: row.scan_id, firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at }
    const detail = JSON.parse(row.detail_json) as unknown
    if (row.kind === 'port') out.ports.push({ ...base, detail: detail as PortAsset } satisfies Asset<PortAsset>)
    else if (row.kind === 'url') out.urls.push({ ...base, detail: detail as UrlAsset } satisfies Asset<UrlAsset>)
    else out.tls.push({ ...base, detail: detail as TlsAsset } satisfies Asset<TlsAsset>)
  }
  out.ports.sort((a, b) => a.detail.port - b.detail.port)
  out.tls.sort((a, b) => a.detail.port - b.detail.port)
  return out
}
