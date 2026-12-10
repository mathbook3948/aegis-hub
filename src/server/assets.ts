import type { AnyAsset, AssetKind, AssetQuery, Page, PortAsset, TlsAsset, UrlAsset } from '@shared/api'
import { HTTP_STATUS_CLASSES } from '@shared/api'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'
import type { AegisDb } from './db'
import { LINKED_FINDING } from './findings'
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
  findings: number
}

const KINDS: AssetKind[] = ['port', 'url', 'tls']

const SORT: Record<AssetKind, string> = {
  port: 'CAST(a.key AS INTEGER)',
  tls: 'CAST(a.key AS INTEGER)',
  url: "json_extract(a.detail_json, '$.url')"
}

const STATUS = "json_extract(a.detail_json, '$.status')"

const PATH =
  "substr(json_extract(a.detail_json, '$.url'), instr(substr(json_extract(a.detail_json, '$.url'), 9), '/') + 8)"

export function pageAssets(
  db: AegisDb,
  targetId: number,
  kind: AssetKind,
  params: Omit<AssetQuery, 'id' | 'kind'> = {}
): Page<AnyAsset> {
  getTarget(db, targetId)
  if (!KINDS.includes(kind)) throw new AppError(message('page.bad_cursor'))
  const limit = pageLimit(params)
  const after = decodeCursor(params.cursor, [kind === 'url' ? 'string' : 'number', 'number'])
  const sort = SORT[kind]
  const needle = typeof params.query === 'string' ? params.query.trim().toLowerCase() : ''
  const status = HTTP_STATUS_CLASSES.find((c) => c === params.status) ?? 'all'
  const findings =
    kind === 'url'
      ? `(SELECT COUNT(*) FROM (${LINKED_FINDING}) WHERE target_id = a.target_id AND url = json_extract(a.detail_json, '$.url'))`
      : '0'
  const rows = db
    .prepare(
      `SELECT a.id, a.scan_id, a.kind, ${sort} AS sort, a.detail_json, a.first_seen_at, a.last_seen_at, ${findings} AS findings
       FROM asset a
       WHERE a.target_id = $target AND a.kind = $kind
         AND ($needle = '' OR instr(lower(${kind === 'url' ? PATH : 'a.key'}), $needle) > 0)
         AND ($status = 'all'
           OR ($status = 'none' AND ${STATUS} IS NULL)
           OR (${STATUS} / 100) = CAST(substr($status, 1, 1) AS INTEGER))
         AND ($id IS NULL OR ${sort} > $sort OR (${sort} = $sort AND a.id > $id))
       ORDER BY ${sort}, a.id LIMIT $limit`
    )
    .all({
      target: targetId,
      kind,
      needle,
      status,
      sort: after === null ? null : after[0],
      id: after === null ? null : Number(after[1]),
      limit: limit + 1
    }) as unknown as AssetRow[]
  return toPage(rows, limit, toAsset, (r) => [r.sort, r.id])
}

export function countAssets(db: AegisDb, targetId: number): Record<AssetKind, number> {
  getTarget(db, targetId)
  const counts: Record<AssetKind, number> = { port: 0, url: 0, tls: 0 }
  const rows = db
    .prepare('SELECT kind, COUNT(*) AS n FROM asset WHERE target_id = ? GROUP BY kind')
    .all(targetId) as unknown as { kind: AssetKind; n: number }[]
  for (const row of rows) counts[row.kind] = row.n
  return counts
}

function toAsset(row: AssetRow): AnyAsset {
  const base = { id: row.id, scanId: row.scan_id, firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at }
  const detail = JSON.parse(row.detail_json) as unknown
  if (row.kind === 'port') return { kind: 'port', ...base, detail: detail as PortAsset }
  if (row.kind === 'url') return { kind: 'url', ...base, findings: row.findings, detail: detail as UrlAsset }
  return { kind: 'tls', ...base, detail: detail as TlsAsset }
}
