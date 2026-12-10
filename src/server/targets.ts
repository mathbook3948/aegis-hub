import type { NewTarget, Page, PageParams, Target, TargetKind, TargetSettings } from '@shared/api'
import type { AegisDb } from './db'
import { decodeCursor, pageLimit, toPage } from './paging'
import type { GuardPolicy } from './guard/guard'
import { InvalidTargetError, normalizeTarget } from './guard/host'
import { AppError } from '@shared/i18n/errors'
import { normalizePath } from '@shared/paths'
import { message } from '@shared/i18n/messages'

interface TargetRow {
  id: number
  kind: TargetKind
  value: string
  owner_confirmed_at: string
  rate_per_min: number
  max_requests_per_scan: number
  allow_write_methods: number
  excluded_paths_json: string
  note: string
  created_at: string
}

const COLUMNS =
  'id, kind, value, owner_confirmed_at, rate_per_min, max_requests_per_scan, allow_write_methods, excluded_paths_json, note, created_at'
const MAX_PATHS = 50
const MAX_PATH_LENGTH = 200
const MAX_NOTE_LENGTH = 2000
const LIMITS = { rate_per_min: { min: 1, max: 600 }, max_requests: { min: 1, max: 100_000 } } as const
const SCANNABLE = "kind IN ('url', 'host') AND owner_confirmed_at IS NOT NULL"

export class TargetNotFoundError extends AppError {}

export function listTargets(db: AegisDb): Target[] {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM target WHERE ${SCANNABLE} ORDER BY id`).all()
  return rows.map((row) => toTarget(row as unknown as TargetRow))
}

export function pageTargets(db: AegisDb, params: PageParams & { query?: string }): Page<Target> {
  const limit = pageLimit(params)
  const after = Number(decodeCursor(params.cursor, ['number'])?.[0] ?? 0)
  const needle = typeof params.query === 'string' ? params.query.trim().toLowerCase() : ''
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM target WHERE ${SCANNABLE} AND id > ? AND (? = '' OR instr(lower(value), ?) > 0) ORDER BY id LIMIT ?`
    )
    .all(after, needle, needle, limit + 1) as unknown as TargetRow[]
  return toPage(rows, limit, toTarget, (r) => [r.id])
}

export interface TargetCounts {
  targets: number
  tested: number
  active: number
  recent: Target[]
}

export function countTargets(db: AegisDb, recent: number): TargetCounts {
  const counts = db
    .prepare(
      `SELECT COUNT(*) AS targets, COUNT(s.started_at) AS tested,
         COALESCE(SUM(CASE WHEN s.status IN ('queued', 'running') THEN 1 ELSE 0 END), 0) AS active
       FROM target t LEFT JOIN scan s ON s.target_id = t.id
       WHERE t.kind IN ('url', 'host') AND t.owner_confirmed_at IS NOT NULL`
    )
    .get() as { targets: number; tested: number; active: number }
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM target
       JOIN (SELECT target_id, started_at, id AS scan_id FROM scan WHERE started_at IS NOT NULL) s ON s.target_id = target.id
       WHERE ${SCANNABLE} ORDER BY s.started_at DESC, s.scan_id DESC LIMIT ?`
    )
    .all(recent) as unknown as TargetRow[]
  return { ...counts, recent: rows.map(toTarget) }
}

export function getTarget(db: AegisDb, id: number): Target {
  const row = db.prepare(`SELECT ${COLUMNS} FROM target WHERE id = ? AND ${SCANNABLE}`).get(id)
  if (!row) throw new TargetNotFoundError(message('target.not_found', { id }))
  return toTarget(row as unknown as TargetRow)
}

export function createTarget(db: AegisDb, input: NewTarget): Target {
  if (input.ownerConfirmed !== true) {
    throw new InvalidTargetError(message('target.owner_required'))
  }
  const { value } = normalizeTarget(input.kind, input.value)
  const projectId = defaultProjectId(db)
  const result = db
    .prepare(
      "INSERT INTO target (project_id, kind, value, owner_confirmed_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
    )
    .run(projectId, input.kind, value)
  return getTarget(db, Number(result.lastInsertRowid))
}

export function updateTarget(db: AegisDb, input: TargetSettings): Target {
  getTarget(db, input.id)
  const rate = wholeNumber(input.ratePerMin, 'rate_per_min')
  const max = wholeNumber(input.maxRequestsPerScan, 'max_requests')
  const paths = parsePaths(input.excludedPaths)
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (note.length > MAX_NOTE_LENGTH)
    throw new InvalidTargetError(message('target.note_too_long', { max: MAX_NOTE_LENGTH }))
  db.prepare(
    'UPDATE target SET rate_per_min = ?, max_requests_per_scan = ?, allow_write_methods = ?, excluded_paths_json = ?, note = ? WHERE id = ?'
  ).run(rate, max, input.allowWriteMethods === true ? 1 : 0, JSON.stringify(paths), note, input.id)
  return getTarget(db, input.id)
}

function wholeNumber(value: number, field: keyof typeof LIMITS): number {
  const { min, max } = LIMITS[field]
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new InvalidTargetError(message('target.bad_number', { field, min, max }))
  }
  return value
}

function parsePaths(raw: string[]): string[] {
  if (!Array.isArray(raw)) throw new InvalidTargetError(message('target.bad_path', { path: '' }))
  const out: string[] = []
  for (const item of raw) {
    const typed = typeof item === 'string' ? item.trim() : ''
    if (!typed) continue
    const path = typed.startsWith('/') && !/[\s?#]/.test(typed) ? normalizePath(typed) : null
    if (path === null || path === '/' || typed.length > MAX_PATH_LENGTH) {
      throw new InvalidTargetError(message('target.bad_path', { path: typed.slice(0, MAX_PATH_LENGTH) }))
    }
    if (!out.includes(path)) out.push(path)
  }
  if (out.length > MAX_PATHS) throw new InvalidTargetError(message('target.too_many_paths', { max: MAX_PATHS }))
  return out
}

export function removeTarget(db: AegisDb, id: number): boolean {
  return Number(db.prepare(`DELETE FROM target WHERE id = ? AND ${SCANNABLE}`).run(id).changes) > 0
}

export function guardPolicy(target: Target): GuardPolicy {
  return {
    host: target.host,
    ratePerMin: target.ratePerMin,
    maxRequests: target.maxRequestsPerScan,
    allowWriteMethods: target.allowWriteMethods,
    excludedPaths: target.excludedPaths
  }
}

function defaultProjectId(db: AegisDb): number {
  const row = db.prepare('SELECT id FROM project ORDER BY id LIMIT 1').get() as { id: number } | undefined
  if (row) return row.id
  return Number(db.prepare('INSERT INTO project (name) VALUES (?)').run('default').lastInsertRowid)
}

function toTarget(row: TargetRow): Target {
  return {
    id: row.id,
    kind: row.kind,
    value: row.value,
    host: normalizeTarget(row.kind, row.value).host,
    ownerConfirmedAt: row.owner_confirmed_at,
    ratePerMin: row.rate_per_min,
    maxRequestsPerScan: row.max_requests_per_scan,
    allowWriteMethods: row.allow_write_methods === 1,
    excludedPaths: JSON.parse(row.excluded_paths_json) as string[],
    note: row.note,
    createdAt: row.created_at
  }
}
