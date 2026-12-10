import type { Finding, FindingState, FindingStatus, FindingUpdate, Severity, Verification } from '@shared/api'
import { FINDING_STATUSES } from '@shared/api'
import type { AegisDb } from './db'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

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
  created_at: string
  evidence: string | null
  verify_id: number | null
  verify_state: string | null
  verify_payload: string | null
}

const SELECT = `
  SELECT n.id, n.scan_id, s.target_id, t.value AS target, n.title, n.detail, n.state, n.payload_json, n.created_at,
    ft.status, ft.severity AS severity_override, ft.note, ft.updated_at,
    (SELECT f.detail FROM edge e JOIN node f ON f.id = e.src_id WHERE e.dst_id = n.id AND e.rel = 'proves' LIMIT 1) AS evidence,
    v.id AS verify_id, v.state AS verify_state, v.payload_json AS verify_payload
  FROM node n
  JOIN scan s ON s.id = n.scan_id
  JOIN target t ON t.id = s.target_id
  LEFT JOIN finding_triage ft ON ft.node_id = n.id
  LEFT JOIN node v ON v.id = (
    SELECT MAX(i.id) FROM node i
    WHERE i.scan_id = n.scan_id AND i.kind = 'intent' AND json_extract(i.payload_json, '$.verifies') = n.id)
  WHERE n.kind = 'finding'`

export class FindingNotFoundError extends AppError {}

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
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
  ).run(id, status, severity, note)
  db.prepare("UPDATE node SET state = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(
    status === 'false_positive' ? 'dismissed' : 'confirmed',
    id
  )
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
