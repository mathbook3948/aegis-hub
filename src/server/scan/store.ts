import type {
  AppMessage,
  EdgeRel,
  NodeKind,
  Scan,
  ScanAttempt,
  ScanDetail,
  ScanEdge,
  ScanNode,
  ScanStatus
} from '@shared/api'
import type { AegisDb } from '../db'
import { AppError } from '@shared/i18n/errors'
import { isAppMessage, message } from '@shared/i18n/messages'

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')"

interface ScanRow {
  id: number
  target_id: number
  status: ScanStatus
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
  retest_of: number | null
}

interface NodeRow {
  id: number
  kind: NodeKind
  state: string
  title: string
  detail: string
  payload_json: string
  created_at: string
}

export class ScanNotFoundError extends AppError {}

export interface NewNode {
  kind: NodeKind
  state: string
  title: string
  detail?: string
  payload?: Record<string, unknown>
}

export interface NewAttempt {
  scanId: number
  nodeId: number | null
  tool: string
  request: unknown
  responseExcerpt: string
  error: string | null
  durationMs: number
}

export class ScanStore {
  constructor(private readonly db: AegisDb) {}

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  targetExists(targetId: number): boolean {
    return this.db.prepare('SELECT 1 FROM target WHERE id = ?').get(targetId) !== undefined
  }

  isActive(targetId: number): boolean {
    return this.listScans(targetId).some((s) => s.status === 'queued' || s.status === 'running')
  }

  createScan(targetId: number, retestOf: number | null = null): Scan {
    const id = Number(
      this.db.prepare('INSERT INTO scan (target_id, retest_of) VALUES (?, ?)').run(targetId, retestOf).lastInsertRowid
    )
    return this.getScan(id)
  }

  getScan(id: number): Scan {
    const row = this.db.prepare('SELECT * FROM scan WHERE id = ?').get(id)
    if (!row) throw new ScanNotFoundError(message('scan.not_found', { id }))
    return toScan(row as unknown as ScanRow)
  }

  listScans(targetId: number): Scan[] {
    const rows = this.db.prepare('SELECT * FROM scan WHERE target_id = ? ORDER BY id DESC').all(targetId)
    return rows.map((row) => toScan(row as unknown as ScanRow))
  }

  markRunning(id: number): void {
    this.db.prepare(`UPDATE scan SET status = 'running', started_at = ${NOW} WHERE id = ?`).run(id)
  }

  finish(id: number, status: Exclude<ScanStatus, 'queued' | 'running'>, error: AppMessage | null = null): void {
    this.db
      .prepare(`UPDATE scan SET status = ?, error = ?, finished_at = ${NOW} WHERE id = ?`)
      .run(status, error === null ? null : JSON.stringify(error), id)
  }

  failInterrupted(): number {
    const result = this.db
      .prepare(
        `UPDATE scan SET status = 'failed', error = ?, finished_at = ${NOW} WHERE status IN ('queued', 'running')`
      )
      .run(JSON.stringify(message('scan.interrupted')))
    return Number(result.changes)
  }

  addNode(scanId: number, node: NewNode): number {
    const result = this.db
      .prepare('INSERT INTO node (scan_id, kind, state, title, detail, payload_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(scanId, node.kind, node.state, node.title, node.detail ?? '', JSON.stringify(node.payload ?? {}))
    return Number(result.lastInsertRowid)
  }

  setNodeState(id: number, state: string, payload?: Record<string, unknown>): void {
    if (payload === undefined) {
      this.db.prepare(`UPDATE node SET state = ?, updated_at = ${NOW} WHERE id = ?`).run(state, id)
    } else {
      this.db
        .prepare(
          `UPDATE node SET state = ?, payload_json = json_patch(payload_json, ?), updated_at = ${NOW} WHERE id = ?`
        )
        .run(state, JSON.stringify(payload), id)
    }
  }

  link(srcId: number, rel: EdgeRel, dstId: number): void {
    this.db.prepare('INSERT OR IGNORE INTO edge (src_id, rel, dst_id) VALUES (?, ?, ?)').run(srcId, rel, dstId)
  }

  openIntents(scanId: number): ScanNode[] {
    const rows = this.db
      .prepare("SELECT * FROM node WHERE scan_id = ? AND kind = 'intent' AND state = 'open' ORDER BY id")
      .all(scanId)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  nodesOf(scanId: number, kind: NodeKind): ScanNode[] {
    const rows = this.db.prepare('SELECT * FROM node WHERE scan_id = ? AND kind = ? ORDER BY id').all(scanId, kind)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  addAttempt(attempt: NewAttempt): void {
    this.db
      .prepare(
        'INSERT INTO attempt (scan_id, node_id, tool, request_json, response_excerpt, error, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        attempt.scanId,
        attempt.nodeId,
        attempt.tool,
        JSON.stringify(attempt.request),
        attempt.responseExcerpt,
        attempt.error,
        attempt.durationMs
      )
  }

  attemptsOf(scanId: number, nodeId: number): ScanAttempt[] {
    this.getScan(scanId)
    return this.db
      .prepare('SELECT * FROM attempt WHERE scan_id = ? AND node_id = ? ORDER BY id')
      .all(scanId, nodeId)
      .map((row) => {
        const r = row as unknown as AttemptRow
        return {
          id: r.id,
          tool: r.tool,
          request: JSON.parse(r.request_json) as unknown,
          responseExcerpt: r.response_excerpt,
          error: r.error,
          durationMs: r.duration_ms,
          createdAt: r.created_at
        }
      })
  }

  countAttempts(scanId: number): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM attempt WHERE scan_id = ?').get(scanId) as { n: number }
    return row.n
  }

  detail(scanId: number): ScanDetail {
    const scan = this.getScan(scanId)
    const nodes = this.db
      .prepare('SELECT * FROM node WHERE scan_id = ? ORDER BY id')
      .all(scanId)
      .map((row) => toNode(row as unknown as NodeRow))
    const edges = this.db
      .prepare(
        'SELECT e.src_id, e.dst_id, e.rel FROM edge e JOIN node n ON n.id = e.src_id WHERE n.scan_id = ? ORDER BY e.src_id, e.dst_id'
      )
      .all(scanId)
      .map((row) => {
        const r = row as { src_id: number; dst_id: number; rel: EdgeRel }
        return { srcId: r.src_id, dstId: r.dst_id, rel: r.rel } satisfies ScanEdge
      })
    return { scan, nodes, edges }
  }
}

interface AttemptRow {
  id: number
  tool: string
  request_json: string
  response_excerpt: string
  error: string | null
  duration_ms: number
  created_at: string
}

function toScan(row: ScanRow): Scan {
  return {
    id: row.id,
    targetId: row.target_id,
    status: row.status,
    error: row.error === null ? null : parseMessage(row.error),
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    retestOf: row.retest_of
  }
}

function toNode(row: NodeRow): ScanNode {
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    title: row.title,
    detail: row.detail,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    createdAt: row.created_at
  }
}

function parseMessage(raw: string): AppMessage {
  try {
    const value: unknown = JSON.parse(raw)
    if (isAppMessage(value)) return value
  } catch {}
  return message('scan.stopped_detail', { detail: raw })
}
