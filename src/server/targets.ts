import type { NewTarget, Target, TargetKind } from '@shared/api'
import type { AegisDb } from './db'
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
  max_requests_per_scan: number
  allow_write_methods: number
  created_at: string
}

const COLUMNS =
  'id, kind, value, owner_confirmed_at, rate_per_min, max_requests_per_scan, allow_write_methods, created_at'
const SCANNABLE = "kind IN ('url', 'host') AND owner_confirmed_at IS NOT NULL"

export class TargetNotFoundError extends AppError {}

export function listTargets(db: AegisDb): Target[] {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM target WHERE ${SCANNABLE} ORDER BY id`).all()
  return rows.map((row) => toTarget(row as unknown as TargetRow))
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

export function removeTarget(db: AegisDb, id: number): boolean {
  return Number(db.prepare(`DELETE FROM target WHERE id = ? AND ${SCANNABLE}`).run(id).changes) > 0
}

export function guardPolicy(target: Target): GuardPolicy {
  return {
    host: target.host,
    ratePerMin: target.ratePerMin,
    maxRequests: target.maxRequestsPerScan,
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
    maxRequestsPerScan: row.max_requests_per_scan,
    allowWriteMethods: row.allow_write_methods === 1,
    createdAt: row.created_at
  }
}
