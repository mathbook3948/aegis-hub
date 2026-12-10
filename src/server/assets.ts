import type { AnyAsset, AssetKind, Page, PageParams, PortAsset, TlsAsset, UrlAsset } from '@shared/api'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'
import type { AegisDb } from './db'
import { decodeCursor, pageLimit, toPage } from './paging'
import { getTarget } from './targets'

interface AssetRow {
  id: number
  scan_id: number | null
  kind: AssetKind
  sort: string | number
  detail_json: string
  first_seen_at: string
  last_seen_at: string
}

const KINDS: AssetKind[] = ['port', 'url', 'tls']

export function pageAssets(db: AegisDb, targetId: number, kind: AssetKind, params: PageParams = {}): Page<AnyAsset> {
  getTarget(db, targetId)
  if (!KINDS.includes(kind)) throw new AppError(message('page.bad_cursor'))
  const limit = pageLimit(params)
  const numeric = kind !== 'url'
  const after = decodeCursor(params.cursor, [numeric ? 'number' : 'string', 'number'])
  const sort = numeric ? 'CAST(key AS INTEGER)' : 'key'
  const rows = db
    .prepare(
      `SELECT id, scan_id, kind, ${sort} AS sort, detail_json, first_seen_at, last_seen_at FROM asset
       WHERE target_id = $target AND kind = $kind AND ($id IS NULL OR ${sort} > $sort OR (${sort} = $sort AND id > $id))
       ORDER BY ${sort}, id LIMIT $limit`
    )
    .all({
      target: targetId,
      kind,
      sort: after === null ? null : after[0],
      id: after === null ? null : Number(after[1]),
      limit: limit + 1
    }) as unknown as AssetRow[]
  return toPage(rows, limit, toAsset, (r) => [r.sort, r.id])
}

function toAsset(row: AssetRow): AnyAsset {
  const base = { id: row.id, scanId: row.scan_id, firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at }
  const detail = JSON.parse(row.detail_json) as unknown
  if (row.kind === 'port') return { kind: 'port', ...base, detail: detail as PortAsset }
  if (row.kind === 'url') return { kind: 'url', ...base, detail: detail as UrlAsset }
  return { kind: 'tls', ...base, detail: detail as TlsAsset }
}
