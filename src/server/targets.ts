import type { NewTarget, Page, PageParams, Target, TargetKind, TargetSettings } from '@shared/api'
import type { AegisDb } from './db'
import { decodeCursor, pageLimit, toPage } from './paging'
import type { GuardPolicy } from './guard/guard'
import { InvalidTargetError, normalizeTarget } from './guard/host'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

interface TargetRow {
  id: number
  kind: TargetKind
  value: string
  owner_confirmed_at: string
  rate_per_min: number
  allow_write_methods: number
  note: string
  created_at: string
}

const COLUMNS = 'id, kind, value, owner_confirmed_at, rate_per_min, allow_write_methods, note, created_at'
const MAX_NOTE_LENGTH = 2000
const LIMITS = { rate_per_min: { min: 1, max: 600 } } as const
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
}

export function countTargets(db: AegisDb): TargetCounts {
  return db
    .prepare(
      `SELECT COUNT(*) AS targets, COUNT(s.started_at) AS tested,
         COALESCE(SUM(CASE WHEN s.status IN ('queued', 'running') THEN 1 ELSE 0 END), 0) AS active
       FROM target t LEFT JOIN scan s ON s.target_id = t.id
       WHERE t.kind IN ('url', 'host') AND t.owner_confirmed_at IS NOT NULL`
    )
    .get() as unknown as TargetCounts
}

export interface TargetActivityRow {
  target: Target
  lastActivityAt: string
}

const ACTIVITY = `WITH activity AS (
  SELECT ${COLUMNS.split(', ')
    .map((column) => `t.${column}`)
    .join(', ')},
    CASE WHEN s.status IN ('queued', 'running') AND s.paused_at IS NULL THEN 0 ELSE 1 END AS rank,
    MAX(s.started_at, COALESCE(s.finished_at, ''), COALESCE(s.paused_at, ''),
      COALESCE((SELECT MAX(a.created_at) FROM attempt a WHERE a.scan_id = s.id), ''),
      COALESCE((SELECT MAX(n.created_at) FROM node n WHERE n.scan_id = s.id), '')) AS last_at
  FROM target t JOIN scan s ON s.target_id = t.id
  WHERE t.kind IN ('url', 'host') AND t.owner_confirmed_at IS NOT NULL AND s.started_at IS NOT NULL
)`

export function pageTargetActivity(db: AegisDb, params: PageParams): Page<TargetActivityRow> {
  const limit = pageLimit(params)
  const after = decodeCursor(params.cursor, ['number', 'string', 'number'])
  const rows = db
    .prepare(
      `${ACTIVITY}
       SELECT * FROM activity
       WHERE $rank IS NULL OR rank > $rank OR (rank = $rank AND (last_at < $last OR (last_at = $last AND id < $id)))
       ORDER BY rank, last_at DESC, id DESC
       LIMIT $limit`
    )
    .all({
      rank: after === null ? null : Number(after[0]),
      last: after === null ? '' : String(after[1]),
      id: after === null ? 0 : Number(after[2]),
      limit: limit + 1
    }) as unknown as (TargetRow & { rank: number; last_at: string })[]
  return toPage(
    rows,
    limit,
    (row) => ({ target: toTarget(row), lastActivityAt: row.last_at }),
    (row) => [row.rank, row.last_at, row.id]
  )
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
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (note.length > MAX_NOTE_LENGTH)
    throw new InvalidTargetError(message('target.note_too_long', { max: MAX_NOTE_LENGTH }))
  db.prepare('UPDATE target SET rate_per_min = ?, allow_write_methods = ?, note = ? WHERE id = ?').run(
    rate,
    input.allowWriteMethods === true ? 1 : 0,
    note,
    input.id
  )
  return getTarget(db, input.id)
}

function wholeNumber(value: number, field: keyof typeof LIMITS): number {
  const { min, max } = LIMITS[field]
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new InvalidTargetError(message('target.bad_number', { field, min, max }))
  }
  return value
}

export function removeTarget(db: AegisDb, id: number): boolean {
  return Number(db.prepare(`DELETE FROM target WHERE id = ? AND ${SCANNABLE}`).run(id).changes) > 0
}

export function guardPolicy(target: Target): GuardPolicy {
  return {
    scope: normalizeTarget(target.kind, target.value).scope,
    ratePerMin: target.ratePerMin,
    allowWriteMethods: target.allowWriteMethods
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
    allowWriteMethods: row.allow_write_methods === 1,
    note: row.note,
    createdAt: row.created_at
  }
}
