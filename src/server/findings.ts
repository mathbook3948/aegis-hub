import type {
  Finding,
  FindingQuery,
  FindingState,
  FindingStatus,
  FindingSummary,
  FindingUpdate,
  Page,
  Severity,
  Verification,
  VerdictResult
} from '@shared/api'
import { FINDING_STATUSES } from '@shared/api'
import type { AegisDb } from './db'
import { decodeCursor, pageLimit, toPage } from './paging'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info']
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')"

interface FindingRow {
  id: number
  scan_id: number
  target_id: number
  target: string
  title: string
  detail: string
  state: FindingState
  payload_json: string
  status: FindingStatus | null
  severity_override: Severity | null
  note: string | null
  updated_at: string | null
  retest_id: number | null
  retest_at: string | null
  created_at: string
  evidence: string | null
  verify_id: number | null
  verify_state: string | null
  verify_payload: string | null
}

const SELECT = `
  SELECT n.id, n.scan_id, s.target_id, t.value AS target, n.title, n.detail, n.state, n.payload_json, n.created_at,
    ft.status, ft.severity AS severity_override, ft.note, ft.updated_at, ft.retest_id, ft.retest_at,
    (SELECT f.detail FROM edge e JOIN node f ON f.id = e.src_id WHERE e.dst_id = n.id AND e.rel = 'proves' ORDER BY f.id DESC LIMIT 1) AS evidence,
    v.id AS verify_id, v.state AS verify_state, v.payload_json AS verify_payload
  FROM node n
  JOIN scan s ON s.id = n.scan_id
  JOIN target t ON t.id = s.target_id
  LEFT JOIN finding_triage ft ON ft.node_id = n.id
  LEFT JOIN node v ON v.id = (
    SELECT MAX(i.id) FROM node i
    WHERE i.scan_id = n.scan_id AND i.kind = 'intent' AND json_extract(i.payload_json, '$.verifies') = n.id)
  WHERE n.kind = 'finding'`

export const LINKED_FINDING = `
  SELECT s.target_id, j.value AS url, n.id FROM node n
  JOIN scan s ON s.id = n.scan_id
  JOIN json_each(n.payload_json, '$.urls') j
  WHERE n.kind = 'finding'`

export class FindingNotFoundError extends AppError {}

const RANKED = `
  SELECT * FROM (
    SELECT base.*,
      CASE COALESCE(base.severity_override, json_extract(base.payload_json, '$.severity'))
        WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END AS rank,
      COALESCE(base.status, CASE base.state WHEN 'dismissed' THEN 'false_positive' ELSE 'open' END) AS effective_status
    FROM (${SELECT}) AS base
  )`

export function pageFindings(db: AegisDb, params: FindingQuery): Page<Finding> {
  const limit = pageLimit(params)
  const after = decodeCursor(params.cursor, ['number', 'number'])
  const needle = typeof params.query === 'string' ? params.query.trim().toLowerCase() : ''
  const severity = params.severity && params.severity !== 'all' ? SEVERITIES.indexOf(params.severity) : -1
  const status = typeof params.status === 'string' ? params.status : 'all'
  const rows = db
    .prepare(
      `${RANKED}
       WHERE ($target IS NULL OR target_id = $target)
         AND ($severity < 0 OR rank = $severity)
         AND ($status = 'all' OR ($status = 'unresolved' AND effective_status IN ('open', 'in_progress')) OR effective_status = $status)
         AND ($needle = '' OR instr(lower(title || ' ' || detail || ' ' || target || ' ' || COALESCE(json_extract(payload_json, '$.category'), '') || ' ' || COALESCE(note, '')), $needle) > 0)
         AND ($url IS NULL OR id IN (SELECT id FROM (${LINKED_FINDING}) WHERE url = $url))
         AND ($rank IS NULL OR rank > $rank OR (rank = $rank AND id < $id))
       ORDER BY rank, id DESC
       LIMIT $limit`
    )
    .all({
      target: params.targetId ?? null,
      severity,
      status,
      needle,
      url: params.url ?? null,
      rank: after === null ? null : Number(after[0]),
      id: after === null ? 0 : Number(after[1]),
      limit: limit + 1
    }) as unknown as (FindingRow & { rank: number })[]
  return toPage(rows, limit, toFinding, (r) => [r.rank, r.id])
}

export function summarizeFindings(db: AegisDb, targetId?: number): FindingSummary {
  const rows = db
    .prepare(`${RANKED} WHERE ($target IS NULL OR target_id = $target)`)
    .all({ target: targetId ?? null }) as unknown as (FindingRow & { rank: number; effective_status: string })[]
  const unresolved: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  let reproduced = 0
  for (const row of rows) {
    if (row.state !== 'confirmed') continue
    if (row.effective_status === 'open' || row.effective_status === 'in_progress')
      unresolved[SEVERITIES[row.rank] ?? 'info'] += 1
    if (verificationOf(row)?.state === 'reproduced') reproduced += 1
  }
  return { unresolved, reproduced, total: rows.length }
}

export function listFindings(db: AegisDb, targetId?: number): Finding[] {
  const rows = (targetId === undefined
    ? db.prepare(`${SELECT} ORDER BY n.id DESC`).all()
    : db.prepare(`${SELECT} AND s.target_id = ? ORDER BY n.id DESC`).all(targetId)) as unknown as FindingRow[]
  return rows.map(toFinding).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
}

export function getFinding(db: AegisDb, id: number): Finding {
  const row = db.prepare(`${SELECT} AND n.id = ?`).get(id) as unknown as FindingRow | undefined
  if (!row) throw new FindingNotFoundError(message('finding.not_found', { id }))
  return toFinding(row)
}

export function updateFinding(db: AegisDb, input: FindingUpdate): Finding {
  const current = getFinding(db, input.findingId)
  if (input.status !== undefined && !FINDING_STATUSES.includes(input.status)) {
    throw new AppError(message('finding.bad_status'))
  }
  if (input.severity !== undefined && input.severity !== null && !SEVERITIES.includes(input.severity)) {
    throw new AppError(message('finding.bad_severity'))
  }
  if (input.note !== undefined && typeof input.note !== 'string') {
    throw new AppError(message('finding.bad_note'))
  }
  if (input.note !== undefined && input.note.length > MAX_NOTE) {
    throw new AppError(message('finding.note_too_long', { max: MAX_NOTE }))
  }
  const status = input.status ?? current.status
  const severity =
    input.severity === undefined
      ? current.severity === current.originalSeverity
        ? null
        : current.severity
      : input.severity === current.originalSeverity
        ? null
        : input.severity
  const note = input.note === undefined ? current.note : input.note.trim()
  db.exec('BEGIN')
  try {
    writeTriage(db, input.findingId, status, severity, note)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return getFinding(db, input.findingId)
}

function writeTriage(db: AegisDb, id: number, status: FindingStatus, severity: Severity | null, note: string): void {
  db.prepare(
    `INSERT INTO finding_triage (node_id, status, severity, note) VALUES (?, ?, ?, ?)
     ON CONFLICT(node_id) DO UPDATE SET status = excluded.status, severity = excluded.severity, note = excluded.note,
       retest_id = CASE WHEN excluded.status = finding_triage.status THEN finding_triage.retest_id END,
       retest_at = CASE WHEN excluded.status = finding_triage.status THEN finding_triage.retest_at END,
       updated_at = ${NOW}`
  ).run(id, status, severity, note)
  db.prepare(`UPDATE node SET state = ?, updated_at = ${NOW} WHERE id = ?`).run(
    status === 'false_positive' ? 'dismissed' : 'confirmed',
    id
  )
}

const RETEST_MOVES: Record<VerdictResult, Partial<Record<FindingStatus, FindingStatus>>> = {
  not_reproduced: { open: 'fixed', in_progress: 'fixed', accepted: 'fixed' },
  reproduced: { fixed: 'open' },
  inconclusive: {}
}

export function applyRetest(db: AegisDb, findingId: number, retestId: number, result: VerdictResult): void {
  const row = db
    .prepare(
      `SELECT COALESCE(ft.status, CASE n.state WHEN 'dismissed' THEN 'false_positive' ELSE 'open' END) AS status
       FROM node n LEFT JOIN finding_triage ft ON ft.node_id = n.id WHERE n.id = ? AND n.kind = 'finding'`
    )
    .get(findingId) as { status: FindingStatus } | undefined
  const next = row && RETEST_MOVES[result][row.status]
  if (!next) return
  db.prepare(
    `INSERT INTO finding_triage (node_id, status, retest_id, retest_at) VALUES (?, ?, ?, ${NOW})
     ON CONFLICT(node_id) DO UPDATE SET status = excluded.status, retest_id = excluded.retest_id,
       retest_at = excluded.retest_at, updated_at = excluded.retest_at`
  ).run(findingId, next, retestId)
}

const MAX_NOTE = 4000

function toFinding(row: FindingRow): Finding {
  const payload = JSON.parse(row.payload_json) as { severity?: unknown; category?: unknown }
  const originalSeverity = SEVERITIES.includes(payload.severity as Severity) ? (payload.severity as Severity) : 'info'
  const severity = row.severity_override ?? originalSeverity
  return {
    id: row.id,
    scanId: row.scan_id,
    targetId: row.target_id,
    target: row.target,
    title: row.title,
    severity,
    originalSeverity,
    status: row.status ?? (row.state === 'dismissed' ? 'false_positive' : 'open'),
    note: row.note ?? '',
    updatedAt: row.updated_at,
    statusRetest:
      row.retest_id === null || row.retest_at === null ? null : { nodeId: row.retest_id, at: row.retest_at },
    category: typeof payload.category === 'string' ? payload.category : '',
    detail: row.detail,
    evidence: row.evidence ?? '',
    state: row.state,
    createdAt: row.created_at,
    verification: verificationOf(row)
  }
}

function verificationOf(row: FindingRow): Verification | null {
  if (row.verify_id === null || row.verify_state === null) return null
  const payload = JSON.parse(row.verify_payload ?? '{}') as {
    verdict?: { result?: unknown; steps?: unknown; evidence?: unknown }
  }
  const verdict = payload.verdict
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const state =
    row.verify_state === 'open' || row.verify_state === 'running'
      ? 'checking'
      : verdict?.result === 'reproduced' || verdict?.result === 'not_reproduced'
        ? verdict.result
        : 'inconclusive'
  return {
    nodeId: row.verify_id,
    state,
    steps: state === 'checking' ? '' : text(verdict?.steps),
    evidence: state === 'checking' ? '' : text(verdict?.evidence)
  }
}
