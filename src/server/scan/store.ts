import type {
  OwnerMessage,
  Page,
  PageParams,
  AgentMessage,
  AgentName,
  AgentToolCall,
  AppMessage,
  AssetKind,
  UrlAsset,
  ChatEntry,
  EdgeRel,
  IntentState,
  NodeKind,
  Scan,
  ScanAttempt,
  ScanDetail,
  ScanEdge,
  ScanNode,
  ScanRun,
  ScanStats,
  ScanStatus,
  ScanSummary,
  Severity,
  TimelineEvent,
  TokenUsage,
  ToolCallPage,
  OutputLine,
  VerdictResult
} from '@shared/api'
import type { AegisDb } from '../db'
import { AppError } from '@shared/i18n/errors'
import { isLocale, type Locale } from '@shared/i18n/locale'
import { isAppMessage, message } from '@shared/i18n/messages'
import { addUsage } from '../usage'
import { applyRetest } from '../findings'
import { isRetest, verifiesOf } from './verify'
import { decodeCursor, pageLimit, toPage } from '../paging'
import { outputLines } from './tool-output'

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')"

interface ScanRow {
  id: number
  target_id: number
  status: ScanStatus
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
  paused_at: string | null
  goal: string | null
}

const SCAN_SELECT = `SELECT s.*, (SELECT g.state FROM node g WHERE g.scan_id = s.id AND g.kind = 'goal' ORDER BY g.id LIMIT 1) AS goal FROM scan s`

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

export interface IntentTopic {
  id: number
  title: string
  summary: string
  intentIds: number[]
}

export interface TopicChange {
  topicId: number | null
  title: string
  summary: string
  intentIds: readonly number[]
}

export interface InterruptedRun {
  scanId: number
  targetId: number
  locale: Locale
  planned: boolean
  resumes: number
}

export interface NewAttempt {
  scanId: number
  nodeId: number | null
  tool: string
  request: unknown
  output: string
  error: string | null
  durationMs: number
}

export class ScanStore {
  private lastStamp = 0

  constructor(private readonly db: AegisDb) {}

  private stamp(): string {
    this.lastStamp = Math.max(Date.now(), this.lastStamp + 1)
    return new Date(this.lastStamp).toISOString()
  }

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
    const scan = this.scanOf(targetId)
    return scan !== null && (scan.status === 'queued' || scan.status === 'running')
  }

  ensureScan(targetId: number): Scan {
    this.db.prepare('INSERT INTO scan (target_id) VALUES (?) ON CONFLICT(target_id) DO NOTHING').run(targetId)
    const scan = this.scanOf(targetId)
    if (!scan) throw new ScanNotFoundError(message('scan.not_found', { id: targetId }))
    return scan
  }

  scanOf(targetId: number): Scan | null {
    const row = this.db.prepare(`${SCAN_SELECT} WHERE s.target_id = ?`).get(targetId)
    return row ? toScan(row as unknown as ScanRow) : null
  }

  getScan(id: number): Scan {
    const row = this.db.prepare(`${SCAN_SELECT} WHERE s.id = ?`).get(id)
    if (!row) throw new ScanNotFoundError(message('scan.not_found', { id }))
    return toScan(row as unknown as ScanRow)
  }

  summaryOf(targetId: number): ScanSummary | null {
    const scan = this.scanOf(targetId)
    return scan ? { ...scan, stats: this.statsOf(scan.id) } : null
  }

  statsOf(scanId: number): ScanStats {
    const stats = emptyStats()
    const nodes = this.db
      .prepare(
        `SELECT n.kind, n.state, COALESCE((SELECT ft.severity FROM finding_triage ft WHERE ft.node_id = n.id), json_extract(n.payload_json, '$.severity')) AS severity
         FROM node n WHERE n.scan_id = ? AND n.kind IN ('intent', 'finding')`
      )
      .all(scanId) as { kind: string; state: string; severity: unknown }[]
    for (const n of nodes) {
      if (n.kind === 'intent') {
        if (INTENT_STATES.includes(n.state as IntentState)) stats.checks[n.state as IntentState] += 1
      } else if (n.state === 'confirmed') {
        const severity = SEVERITY_KEYS.includes(n.severity as Severity) ? (n.severity as Severity) : 'info'
        stats.findings[severity] += 1
      }
    }
    stats.attempts = this.countAttempts(scanId)
    return stats
  }

  runsOf(scanId: number, params: PageParams = {}): Page<ScanRun> {
    this.getScan(scanId)
    const limit = pageLimit(params)
    const after = decodeCursor(params.cursor, ['number'])
    const rows = this.db
      .prepare(
        `SELECT run.*, (SELECT COUNT(*) FROM scan_run prior WHERE prior.scan_id = run.scan_id AND prior.id <= run.id) AS number
         FROM scan_run run WHERE run.scan_id = ? AND run.id < ? ORDER BY run.id DESC LIMIT ?`
      )
      .all(scanId, after?.[0] ?? Number.MAX_SAFE_INTEGER, limit + 1) as unknown as RunRow[]
    return toPage(rows, limit, toRun, (r) => [r.id])
  }

  countRuns(scanId: number): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM scan_run WHERE scan_id = ?').get(scanId) as { n: number }).n
  }

  markRunning(id: number, locale: Locale, planned: boolean): void {
    this.db
      .prepare(
        `UPDATE scan SET status = 'running', error = NULL, started_at = ${NOW}, finished_at = NULL, paused_at = NULL WHERE id = ?`
      )
      .run(id)
    this.db
      .prepare('INSERT INTO scan_run (scan_id, locale, planned, started_at) VALUES (?, ?, ?, ?)')
      .run(id, locale, planned ? 1 : 0, this.stamp())
  }

  finish(id: number, status: Exclude<ScanStatus, 'queued' | 'running'>, error: AppMessage | null = null): void {
    const json = error === null ? null : JSON.stringify(error)
    this.db
      .prepare(`UPDATE scan SET status = ?, error = ?, finished_at = ${NOW}, paused_at = NULL WHERE id = ?`)
      .run(status, json, id)
    this.db
      .prepare(`UPDATE scan_run SET status = ?, error = ?, finished_at = ? WHERE scan_id = ? AND status = 'running'`)
      .run(status, json, this.stamp(), id)
  }

  goalOf(scanId: number): ScanNode | null {
    const row = this.db
      .prepare("SELECT * FROM node WHERE scan_id = ? AND kind = 'goal' ORDER BY id LIMIT 1")
      .get(scanId)
    return row ? toNode(row as unknown as NodeRow) : null
  }

  setPaused(id: number, paused: boolean): boolean {
    const result = this.db
      .prepare(
        paused
          ? `UPDATE scan SET paused_at = ${NOW} WHERE id = ? AND status = 'running' AND paused_at IS NULL`
          : `UPDATE scan SET paused_at = NULL WHERE id = ? AND paused_at IS NOT NULL`
      )
      .run(id)
    return Number(result.changes) > 0
  }

  isPaused(id: number): boolean {
    const row = this.db.prepare('SELECT paused_at FROM scan WHERE id = ?').get(id) as
      | { paused_at: string | null }
      | undefined
    return row?.paused_at !== null && row?.paused_at !== undefined
  }

  intentOf(scanId: number, nodeId: number): ScanNode | null {
    const row = this.db
      .prepare("SELECT * FROM node WHERE id = ? AND scan_id = ? AND kind = 'intent'")
      .get(nodeId, scanId)
    return row ? toNode(row as unknown as NodeRow) : null
  }

  reopenIntent(nodeId: number): void {
    this.transaction(() => {
      this.db
        .prepare(
          `UPDATE node SET state = 'open', payload_json = json_remove(payload_json, '$.outcome', '$.verdict', '$.resume'), updated_at = ${NOW}
           WHERE id = ? AND kind = 'intent' AND state IN ('done', 'blocked')`
        )
        .run(nodeId)
      const left = this.db
        .prepare('DELETE FROM intent_topic_member WHERE node_id = ? RETURNING topic_id')
        .get(nodeId) as { topic_id: number } | undefined
      if (left)
        this.db
          .prepare(
            'DELETE FROM intent_topic WHERE id = ? AND NOT EXISTS (SELECT 1 FROM intent_topic_member WHERE topic_id = ?)'
          )
          .run(left.topic_id, left.topic_id)
    })
  }

  topicsOf(scanId: number): IntentTopic[] {
    const topics = this.db
      .prepare('SELECT id, title, summary FROM intent_topic WHERE scan_id = ? ORDER BY id')
      .all(scanId) as unknown as { id: number; title: string; summary: string }[]
    const members = this.db
      .prepare(
        `SELECT m.topic_id, m.node_id FROM intent_topic_member m JOIN intent_topic t ON t.id = m.topic_id
         WHERE t.scan_id = ? ORDER BY m.node_id`
      )
      .all(scanId) as unknown as { topic_id: number; node_id: number }[]
    return topics.map((t) => ({
      ...t,
      intentIds: members.filter((m) => m.topic_id === t.id).map((m) => m.node_id)
    }))
  }

  saveTopics(scanId: number, changes: readonly TopicChange[]): void {
    this.transaction(() => {
      for (const change of changes) {
        const updated =
          change.topicId === null
            ? undefined
            : (this.db
                .prepare(
                  `UPDATE intent_topic SET title = ?, summary = ?, updated_at = ${NOW} WHERE id = ? AND scan_id = ? RETURNING id`
                )
                .get(change.title, change.summary, change.topicId, scanId) as { id: number } | undefined)
        const id =
          updated?.id ??
          (
            this.db
              .prepare('INSERT INTO intent_topic (scan_id, title, summary) VALUES (?, ?, ?) RETURNING id')
              .get(scanId, change.title, change.summary) as { id: number }
          ).id
        const join = this.db.prepare(
          `INSERT OR IGNORE INTO intent_topic_member (node_id, topic_id)
           SELECT id, ? FROM node WHERE id = ? AND scan_id = ? AND kind = 'intent' AND state IN ('done', 'blocked')`
        )
        for (const nodeId of change.intentIds) join.run(id, nodeId, scanId)
        this.db
          .prepare(
            'DELETE FROM intent_topic WHERE id = ? AND NOT EXISTS (SELECT 1 FROM intent_topic_member WHERE topic_id = ?)'
          )
          .run(id, id)
      }
    })
  }

  recordMessage(scanId: number, nodeId: number | null, agent: AgentName, entry: NewAgentMessage): void {
    this.db
      .prepare(
        `INSERT INTO agent_message (scan_id, node_id, agent, model, thinking, text, tool_calls_json, stop_reason, input_tokens, output_tokens, cache_read_tokens, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM agent_message WHERE scan_id = ? AND created_at >= (SELECT started_at FROM scan WHERE id = ?)) < ?`
      )
      .run(
        scanId,
        nodeId,
        agent,
        entry.model.slice(0, 200),
        entry.thinking.slice(0, MAX_THINKING_TEXT),
        entry.text.slice(0, MAX_MESSAGE_TEXT),
        JSON.stringify(
          entry.toolCalls
            .slice(0, MAX_TOOL_CALLS)
            .map((c) => ({ name: c.name.slice(0, 100), args: c.args.slice(0, MAX_TOOL_ARGS) }))
        ),
        entry.stopReason.slice(0, 40),
        tokens(entry.inputTokens),
        tokens(entry.outputTokens),
        tokens(entry.cacheReadTokens),
        this.stamp(),
        scanId,
        scanId,
        MAX_MESSAGES_PER_RUN
      )
    addUsage(this.db, {
      connection: entry.connection,
      model: entry.model,
      agent,
      inputTokens: tokens(entry.inputTokens),
      outputTokens: tokens(entry.outputTokens),
      cacheReadTokens: tokens(entry.cacheReadTokens)
    })
  }

  messagesOf(scanId: number, nodeId: number | null, params: PageParams = {}): Page<AgentMessage> {
    const limit = pageLimit(params)
    const after = Number(decodeCursor(params.cursor, ['number'])?.[0] ?? 0)
    const rows = this.db
      .prepare(
        nodeId === null
          ? `SELECT * FROM agent_message WHERE scan_id = ? AND agent = 'planner' AND id > ? ORDER BY id LIMIT ?`
          : `SELECT * FROM agent_message WHERE scan_id = ? AND node_id = ? AND id > ? ORDER BY id LIMIT ?`
      )
      .all(
        ...(nodeId === null ? [scanId, after, limit + 1] : [scanId, nodeId, after, limit + 1])
      ) as unknown as AgentMessageRow[]
    return toPage(
      rows,
      limit,
      (r) => ({
        id: r.id,
        agent: r.agent,
        model: r.model,
        text: r.text,
        toolCalls: JSON.parse(r.tool_calls_json) as AgentToolCall[],
        stopReason: r.stop_reason,
        inputTokens: r.input_tokens,
        outputTokens: r.output_tokens,
        cacheReadTokens: r.cache_read_tokens,
        createdAt: r.created_at
      }),
      (r) => [r.id]
    )
  }

  usageOf(scanId: number): TokenUsage {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(input_tokens), 0) AS i, COALESCE(SUM(output_tokens), 0) AS o,
                COALESCE(SUM(cache_read_tokens), 0) AS c, COUNT(*) AS n
         FROM agent_message WHERE scan_id = ?`
      )
      .get(scanId) as { i: number; o: number; c: number; n: number }
    return { inputTokens: row.i, outputTokens: row.o, cacheReadTokens: row.c, messages: row.n }
  }

  interruptedRuns(): InterruptedRun[] {
    const rows = this.db
      .prepare(
        `SELECT s.id, s.target_id, COALESCE(r.locale, 'en') AS locale, COALESCE(r.planned, 1) AS planned, COALESCE(r.resumes, 0) AS resumes
         FROM scan s LEFT JOIN scan_run r ON r.id = (SELECT MAX(id) FROM scan_run WHERE scan_id = s.id AND status = 'running')
         WHERE s.status IN ('queued', 'running') ORDER BY s.id`
      )
      .all() as { id: number; target_id: number; locale: string; planned: number; resumes: number }[]
    return rows.map((r) => ({
      scanId: r.id,
      targetId: r.target_id,
      locale: isLocale(r.locale) ? r.locale : 'en',
      planned: r.planned === 1,
      resumes: r.resumes
    }))
  }

  requeueInterrupted(scanId: number): boolean {
    const result = this.db
      .prepare(
        `UPDATE node SET state = 'open', payload_json = json_set(payload_json, '$.resume', json('true')), updated_at = ${NOW}
         WHERE scan_id = ? AND kind = 'intent' AND state = 'running'`
      )
      .run(scanId)
    if (Number(result.changes) === 0) return false
    this.db.prepare(`UPDATE scan_run SET resumes = resumes + 1 WHERE scan_id = ? AND status = 'running'`).run(scanId)
    return true
  }

  markProgress(scanId: number): void {
    this.db.prepare(`UPDATE scan_run SET resumes = 0 WHERE scan_id = ? AND status = 'running'`).run(scanId)
  }

  lastAttempts(scanId: number, nodeId: number, limit: number): ScanAttempt[] {
    const rows = this.db
      .prepare(
        `SELECT ${ATTEMPT_COLUMNS} FROM attempt WHERE scan_id = ? AND node_id = ? AND tool NOT IN ${LOCAL_TOOLS} ORDER BY id DESC LIMIT ?`
      )
      .all(scanId, nodeId, limit) as unknown as AttemptRow[]
    return rows.reverse().map(toAttempt)
  }

  factsOf(intentId: number): ScanNode[] {
    const rows = this.db
      .prepare(
        `SELECT n.* FROM node n JOIN edge e ON e.dst_id = n.id
         WHERE e.src_id = ? AND e.rel = 'yields' AND n.kind = 'fact' ORDER BY n.id`
      )
      .all(intentId)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  addNode(scanId: number, node: NewNode): number {
    const result = this.db
      .prepare('INSERT INTO node (scan_id, kind, state, title, detail, payload_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(scanId, node.kind, node.state, node.title, node.detail ?? '', JSON.stringify(node.payload ?? {}))
    return Number(result.lastInsertRowid)
  }

  setVerdict(intentId: number, verdict: { result: VerdictResult; steps: string; evidence: string }): void {
    this.transaction(() => {
      const row = this.db
        .prepare(
          `UPDATE node SET payload_json = json_set(payload_json, '$.verdict', json(?)), updated_at = ${NOW}
           WHERE id = ? AND kind = 'intent' RETURNING payload_json`
        )
        .get(JSON.stringify(verdict), intentId) as { payload_json: string } | undefined
      const payload = row ? (JSON.parse(row.payload_json) as Record<string, unknown>) : {}
      const findingId = verifiesOf(payload)
      if (findingId !== null && isRetest(payload)) applyRetest(this.db, findingId, intentId, verdict.result)
    })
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
      .prepare(
        `SELECT * FROM node WHERE scan_id = ? AND kind = 'intent' AND state = 'open'
         ORDER BY CASE json_extract(payload_json, '$.priority') WHEN 'high' THEN 0 WHEN 'low' THEN 2 ELSE 1 END, id`
      )
      .all(scanId)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  nodesOf(scanId: number, kind: NodeKind): ScanNode[] {
    const rows = this.db.prepare('SELECT * FROM node WHERE scan_id = ? AND kind = ? ORDER BY id').all(scanId, kind)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  evidence(scanId: number, ids: readonly number[], factsOnly = false): ScanNode[] {
    const kinds: NodeKind[] = factsOnly ? ['fact'] : ['fact', 'finding']
    const get = this.db.prepare('SELECT * FROM node WHERE id = ? AND scan_id = ?')
    return [...new Set(ids)].map((id) => {
      const node = get.get(id, scanId) as NodeRow | undefined
      if (!node || !kinds.includes(node.kind))
        throw new AppError(message(factsOnly ? 'graph.not_fact' : 'graph.not_evidence', { id }))
      return toNode(node)
    })
  }

  proofsOf(findingId: number): ScanNode[] {
    const rows = this.db
      .prepare(
        "SELECT n.* FROM edge e JOIN node n ON n.id = e.src_id WHERE e.dst_id = ? AND e.rel = 'proves' AND n.kind = 'fact' ORDER BY n.id"
      )
      .all(findingId)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  derivedFrom(nodeId: number): ScanNode[] {
    const rows = this.db
      .prepare(
        "SELECT n.* FROM edge e JOIN node n ON n.id = e.src_id WHERE e.dst_id = ? AND e.rel = 'derived_from' ORDER BY n.id"
      )
      .all(nodeId)
    return rows.map((row) => toNode(row as unknown as NodeRow))
  }

  addAttempt(attempt: NewAttempt): number {
    const { lastInsertRowid } = this.db
      .prepare(
        'INSERT INTO attempt (scan_id, node_id, tool, request_json, output, error, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        attempt.scanId,
        attempt.nodeId,
        attempt.tool,
        JSON.stringify(attempt.request),
        attempt.output,
        attempt.error,
        attempt.durationMs,
        this.stamp()
      )
    return Number(lastInsertRowid)
  }

  attemptsOf(scanId: number, nodeId: number, params: PageParams = {}): Page<ScanAttempt> {
    this.getScan(scanId)
    const limit = pageLimit(params)
    const after = Number(decodeCursor(params.cursor, ['number'])?.[0] ?? 0)
    const rows = this.db
      .prepare(
        `SELECT ${ATTEMPT_COLUMNS} FROM attempt WHERE scan_id = ? AND node_id = ? AND id > ? ORDER BY id LIMIT ?`
      )
      .all(scanId, nodeId, after, limit + 1) as unknown as AttemptRow[]
    return toPage(rows, limit, toAttempt, (r) => [r.id])
  }

  toolCall(scanId: number, callId: number): ScanAttempt {
    const row = this.db
      .prepare(`SELECT ${ATTEMPT_COLUMNS} FROM attempt WHERE scan_id = ? AND id = ?`)
      .get(scanId, callId)
    if (!row) throw new ScanNotFoundError(message('scan.call_not_found', { id: callId }))
    return toAttempt(row as unknown as AttemptRow)
  }

  toolOutput(scanId: number, callId: number): string {
    const row = this.db.prepare('SELECT output FROM attempt WHERE scan_id = ? AND id = ?').get(scanId, callId) as
      | { output: string }
      | undefined
    if (!row) throw new ScanNotFoundError(message('scan.call_not_found', { id: callId }))
    return row.output
  }

  toolOutputPage(scanId: number, callId: number, params: PageParams = {}): Page<OutputLine> {
    const limit = pageLimit(params)
    const after = Number(decodeCursor(params.cursor, ['number'])?.[0] ?? 0)
    const rows = outputLines(this.toolOutput(scanId, callId))
      .slice(after, after + limit + 1)
      .map((text, i) => ({ line: after + i + 1, text }))
    return toPage(
      rows,
      limit,
      (row) => row,
      (row) => [row.line]
    )
  }

  toolCallsOf(scanId: number, params: PageParams & { tool?: string } = {}): ToolCallPage {
    this.getScan(scanId)
    const limit = pageLimit(params)
    const before = Number(decodeCursor(params.cursor, ['number'])?.[0] ?? Number.MAX_SAFE_INTEGER)
    const tool = typeof params.tool === 'string' && params.tool !== '' ? params.tool : null
    const rows = this.db
      .prepare(
        `SELECT id, node_id, tool, error IS NOT NULL AS failed, duration_ms, created_at, ${ATTEMPT_SUMMARY} AS summary
         FROM attempt WHERE scan_id = ? AND id < ? AND (? IS NULL OR tool = ?) ORDER BY id DESC LIMIT ?`
      )
      .all(scanId, before, tool, tool, limit + 1) as {
      id: number
      node_id: number | null
      tool: string
      failed: number
      duration_ms: number
      created_at: string
      summary: string
    }[]
    const tools = (
      this.db.prepare('SELECT DISTINCT tool FROM attempt WHERE scan_id = ? ORDER BY tool').all(scanId) as {
        tool: string
      }[]
    ).map((r) => r.tool)
    return {
      ...toPage(
        rows,
        limit,
        (r) => ({
          id: r.id,
          nodeId: r.node_id,
          tool: r.tool,
          summary: r.summary,
          error: r.failed === 1,
          durationMs: r.duration_ms,
          createdAt: r.created_at
        }),
        (r) => [r.id]
      ),
      tools
    }
  }

  addOwnerMessage(scanId: number, nodeId: number, text: string): OwnerMessage {
    const id = Number(
      this.db
        .prepare('INSERT INTO owner_message (scan_id, node_id, text, created_at) VALUES (?, ?, ?, ?)')
        .run(scanId, nodeId, text, this.stamp()).lastInsertRowid
    )
    const saved = this.ownerMessages(scanId).find((m) => m.id === id)
    if (!saved) throw new Error('message was not saved')
    return saved
  }

  ownerMessages(scanId: number, nodeId?: number): OwnerMessage[] {
    const rows = (
      nodeId === undefined
        ? this.db.prepare(`SELECT * FROM owner_message WHERE scan_id = ? ORDER BY id`).all(scanId)
        : this.db
            .prepare(`SELECT * FROM owner_message WHERE scan_id = ? AND node_id = ? ORDER BY id`)
            .all(scanId, nodeId)
    ) as {
      id: number
      scan_id: number
      node_id: number
      text: string
      created_at: string
      delivered_at: string | null
    }[]
    return rows.map((r) => ({
      id: r.id,
      scanId: r.scan_id,
      nodeId: r.node_id,
      text: r.text,
      createdAt: r.created_at,
      deliveredAt: r.delivered_at
    }))
  }

  markDelivered(ids: number[]): void {
    const mark = this.db.prepare(`UPDATE owner_message SET delivered_at = ${NOW} WHERE id = ? AND delivered_at IS NULL`)
    for (const id of ids) mark.run(id)
  }

  timeline(scanId: number, params: PageParams = {}): Page<TimelineEvent> {
    this.getScan(scanId)
    const limit = pageLimit(params)
    const after = decodeCursor(params.cursor, ['string', 'number', 'number'])
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT 'started' AS k, 0 AS r, id, started_at AS at, NULL AS node_id, NULL AS a, NULL AS b, NULL AS c, 0 AS n1, 0 AS n2
             FROM scan_run WHERE scan_id = $scan
           UNION ALL
           SELECT 'node', 1, id, created_at, id, NULL, NULL, NULL, 0, 0 FROM node WHERE scan_id = $scan
           UNION ALL
           SELECT 'owner', 2, id, created_at, node_id, NULL, text, NULL, 0, 0 FROM owner_message WHERE scan_id = $scan
           UNION ALL
           SELECT 'message', 3, id, created_at, node_id, agent, substr(text, 1, ${TIMELINE_TEXT}), tool_calls_json,
                  input_tokens + cache_read_tokens + output_tokens, 0
             FROM agent_message WHERE scan_id = $scan
           UNION ALL
           SELECT 'attempt', 4, id, created_at, node_id, tool, ${ATTEMPT_SUMMARY}, NULL, error IS NOT NULL, duration_ms
             FROM attempt WHERE scan_id = $scan
           UNION ALL
           SELECT 'finished', 5, id, finished_at, NULL, NULL, NULL, NULL, 0, 0
             FROM scan_run WHERE scan_id = $scan AND finished_at IS NOT NULL
         )
         WHERE $at IS NULL OR (at, r, id) < ($at, $r, $id)
         ORDER BY at DESC, r DESC, id DESC
         LIMIT $limit`
      )
      .all({
        scan: scanId,
        at: after === null ? null : String(after[0]),
        r: after === null ? 0 : Number(after[1]),
        id: after === null ? 0 : Number(after[2]),
        limit: limit + 1
      }) as unknown as TimelineRow[]
    return toPage(rows, limit, toEvent, (row) => [row.at, row.r, row.id])
  }

  chat(scanId: number, nodeId: number | null, params: PageParams = {}): Page<ChatEntry> {
    this.getScan(scanId)
    const limit = pageLimit(params)
    const after = decodeCursor(params.cursor, ['string', 'number', 'number'])
    const owner = nodeId ?? this.goalOf(scanId)?.id ?? null
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT 'owner' AS k, 0 AS r, id, created_at AS at, NULL AS a, text AS b, NULL AS c, NULL AS d,
                  delivered_at IS NOT NULL AS n1, 0 AS n2, 0 AS n3
             FROM owner_message WHERE scan_id = $scan AND node_id IS $owner
           UNION ALL
           SELECT 'agent', 1, id, created_at, model, text, tool_calls_json, thinking,
                  input_tokens + cache_read_tokens, output_tokens, 0
             FROM agent_message WHERE scan_id = $scan AND node_id IS $node
           UNION ALL
           SELECT 'tool', 2, id, created_at, tool, substr(output, 1, ${PREVIEW_CHARS}), request_json, error, duration_ms,
                  length(output) > ${PREVIEW_CHARS}, 0
             FROM attempt WHERE scan_id = $scan AND $node IS NOT NULL AND node_id = $node
         )
         WHERE $at IS NULL OR (at, r, id) < ($at, $r, $id)
         ORDER BY at DESC, r DESC, id DESC
         LIMIT $limit`
      )
      .all({
        scan: scanId,
        owner,
        node: nodeId,
        at: after === null ? null : String(after[0]),
        r: after === null ? 0 : Number(after[1]),
        id: after === null ? 0 : Number(after[2]),
        limit: limit + 1
      }) as unknown as ChatRow[]
    return toPage(rows, limit, toChat, (row) => [row.at, row.r, row.id])
  }

  recordAsset(scanId: number, kind: AssetKind, key: string, detail: object): void {
    const clipped = key.slice(0, MAX_ASSET_KEY)
    const before = this.assetRow(scanId, kind, clipped)
    const json = JSON.stringify({ ...discoveredPart(before?.detail), ...detail })
    const updated = this.db
      .prepare(
        `UPDATE asset SET scan_id = ?, detail_json = ?, last_seen_at = ${NOW}
         WHERE kind = ? AND key = ? AND target_id = (SELECT target_id FROM scan WHERE id = ?)`
      )
      .run(scanId, json, kind, clipped, scanId)
    if (Number(updated.changes) > 0) return
    this.db
      .prepare(
        `INSERT INTO asset (target_id, scan_id, kind, key, detail_json)
         SELECT s.target_id, s.id, ?, ?, ? FROM scan s
         WHERE s.id = ? AND (SELECT COUNT(*) FROM asset a WHERE a.target_id = s.target_id AND a.kind = ?) < ?
         ON CONFLICT(target_id, kind, key) DO NOTHING`
      )
      .run(kind, clipped, json, scanId, kind, MAX_ASSETS_PER_KIND)
  }

  discoverUrl(
    scanId: number,
    detail: Required<Pick<UrlAsset, 'url' | 'method' | 'params' | 'source'>>
  ): 'added' | 'known' | 'full' {
    const key = `${detail.method} ${detail.url}`.slice(0, MAX_ASSET_KEY)
    const before = this.assetRow(scanId, 'url', key)
    if (before) {
      const old = before.detail as Partial<UrlAsset>
      const params = [...new Set([...(old.params ?? []), ...detail.params])].slice(0, MAX_ASSET_PARAMS)
      const merged = { ...old, ...(params.length ? { params } : {}), source: old.source ?? detail.source }
      this.db.prepare('UPDATE asset SET detail_json = ? WHERE id = ?').run(JSON.stringify(merged), before.id)
      return 'known'
    }
    const discovered = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM asset a JOIN scan s ON s.target_id = a.target_id
         WHERE s.id = ? AND a.kind = 'url' AND json_extract(a.detail_json, '$.tool') = 'insert_assets'`
      )
      .get(scanId) as { n: number }
    if (discovered.n >= MAX_DISCOVERED_URLS) return 'full'
    const fresh: UrlAsset = {
      url: detail.url,
      method: detail.method,
      status: null,
      tool: 'insert_assets',
      ...(detail.params.length ? { params: detail.params.slice(0, MAX_ASSET_PARAMS) } : {}),
      ...(detail.source ? { source: detail.source } : {})
    }
    this.recordAsset(scanId, 'url', key, fresh)
    return this.assetRow(scanId, 'url', key) === null ? 'full' : 'added'
  }

  assetsOf(scanId: number, kind: AssetKind): { id: number; detail: Record<string, unknown> }[] {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.detail_json FROM asset a JOIN scan s ON s.target_id = a.target_id
         WHERE s.id = ? AND a.kind = ? ORDER BY a.id`
      )
      .all(scanId, kind) as { id: number; detail_json: string }[]
    return rows.map((row) => ({ id: row.id, detail: JSON.parse(row.detail_json) as Record<string, unknown> }))
  }

  private assetRow(scanId: number, kind: AssetKind, key: string): { id: number; detail: object } | null {
    const row = this.db
      .prepare(
        `SELECT a.id, a.detail_json FROM asset a JOIN scan s ON s.target_id = a.target_id
         WHERE s.id = ? AND a.kind = ? AND a.key = ?`
      )
      .get(scanId, kind, key) as { id: number; detail_json: string } | undefined
    return row ? { id: row.id, detail: JSON.parse(row.detail_json) as object } : null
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
    return {
      scan,
      nodes,
      edges: this.edgesOf(scanId),
      usage: this.usageOf(scanId)
    }
  }

  edgesOf(scanId: number): ScanEdge[] {
    return this.db
      .prepare(
        'SELECT e.src_id, e.dst_id, e.rel FROM edge e JOIN node n ON n.id = e.src_id WHERE n.scan_id = ? ORDER BY e.src_id, e.dst_id'
      )
      .all(scanId)
      .map((row) => {
        const r = row as { src_id: number; dst_id: number; rel: EdgeRel }
        return { srcId: r.src_id, dstId: r.dst_id, rel: r.rel } satisfies ScanEdge
      })
  }
}

const SEVERITY_KEYS: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

const INTENT_STATES: IntentState[] = ['open', 'running', 'done', 'blocked']

function emptyStats(): ScanStats {
  return {
    checks: { open: 0, running: 0, done: 0, blocked: 0 },
    findings: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    attempts: 0
  }
}

const MAX_ASSETS_PER_KIND = 1000
const MAX_ASSET_PARAMS = 50
const MAX_DISCOVERED_URLS = 500

function discoveredPart(detail: object | undefined): Partial<UrlAsset> {
  const old = (detail ?? {}) as Partial<UrlAsset>
  return { ...(old.params ? { params: old.params } : {}), ...(old.source ? { source: old.source } : {}) }
}
const MAX_MESSAGE_TEXT = 8000
const MAX_THINKING_TEXT = 20_000
const MAX_MESSAGES_PER_RUN = 1500
const TIMELINE_TEXT = 240
const SUMMARY_CHARS = 300
const PREVIEW_CHARS = 2048
const ATTEMPT_COLUMNS = `id, node_id, tool, request_json, substr(output, 1, ${PREVIEW_CHARS}) AS preview,
  length(output) > ${PREVIEW_CHARS} AS output_cut, error, duration_ms, created_at`
const LOCAL_TOOLS = "('jq', 'read_output', 'grep_output')"

const ATTEMPT_SUMMARY = `substr(trim(
  COALESCE(json_extract(request_json, '$.method'), '') || ' ' ||
  COALESCE(json_extract(request_json, '$.url'), json_extract(request_json, '$.host'),
           json_extract(request_json, '$.target'), substr(request_json, 1, ${SUMMARY_CHARS}))
), 1, ${SUMMARY_CHARS})`

interface ChatRow {
  k: 'owner' | 'agent' | 'tool'
  r: number
  id: number
  at: string
  a: string | null
  b: string | null
  c: string | null
  d: string | null
  n1: number
  n2: number
}

function toChat(row: ChatRow): ChatEntry {
  if (row.k === 'owner') return { kind: 'owner', id: row.id, at: row.at, text: row.b ?? '', delivered: row.n1 === 1 }
  if (row.k === 'agent')
    return {
      kind: 'agent',
      id: row.id,
      at: row.at,
      thinking: row.d ?? '',
      text: row.b ?? '',
      toolCalls: JSON.parse(row.c ?? '[]') as AgentToolCall[],
      model: row.a ?? '',
      inputTokens: row.n1,
      outputTokens: row.n2
    }
  return {
    kind: 'tool',
    id: row.id,
    at: row.at,
    tool: row.a ?? '',
    request: JSON.parse(row.c ?? 'null') as unknown,
    preview: row.b ?? '',
    outputCut: row.n2 === 1,
    error: row.d,
    durationMs: row.n1
  }
}

interface TimelineRow {
  k: 'started' | 'node' | 'owner' | 'message' | 'attempt' | 'finished'
  r: number
  id: number
  at: string
  node_id: number | null
  a: string | null
  b: string | null
  c: string | null
  n1: number
  n2: number
}

function toEvent(row: TimelineRow): TimelineEvent {
  switch (row.k) {
    case 'started':
    case 'finished':
      return { kind: 'scan', at: row.at, phase: row.k, runId: row.id }
    case 'node':
      return { kind: 'node', at: row.at, nodeId: row.id }
    case 'owner':
      return { kind: 'owner', at: row.at, id: row.id, nodeId: row.node_id ?? 0, text: row.b ?? '' }
    case 'message':
      return {
        kind: 'message',
        at: row.at,
        id: row.id,
        nodeId: row.node_id,
        agent: row.a === 'planner' ? 'planner' : 'worker',
        text: row.b ?? '',
        tools: (JSON.parse(row.c ?? '[]') as AgentToolCall[]).map((c) => c.name),
        tokens: row.n1
      }
    case 'attempt':
      return {
        kind: 'attempt',
        at: row.at,
        id: row.id,
        nodeId: row.node_id,
        tool: row.a ?? '',
        summary: row.b ?? '',
        error: row.n1 === 1,
        durationMs: row.n2
      }
  }
}
const MAX_TOOL_CALLS = 20
const MAX_TOOL_ARGS = 2000

const tokens = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)

export interface NewAgentMessage {
  connection: string
  model: string
  thinking: string
  text: string
  toolCalls: AgentToolCall[]
  stopReason: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
}

interface AgentMessageRow {
  id: number
  agent: AgentName
  model: string
  text: string
  tool_calls_json: string
  stop_reason: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  created_at: string
}
const MAX_ASSET_KEY = 1000

interface AttemptRow {
  id: number
  node_id: number | null
  tool: string
  request_json: string
  preview: string
  output_cut: number
  error: string | null
  duration_ms: number
  created_at: string
}

function toAttempt(r: AttemptRow): ScanAttempt {
  return {
    id: r.id,
    nodeId: r.node_id,
    tool: r.tool,
    request: JSON.parse(r.request_json) as unknown,
    preview: r.preview,
    outputCut: r.output_cut === 1,
    error: r.error,
    durationMs: r.duration_ms,
    createdAt: r.created_at
  }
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
    pausedAt: row.paused_at,
    goal: row.goal === 'met' ? 'met' : 'open'
  }
}

interface RunRow {
  id: number
  number: number
  status: ScanRun['status']
  error: string | null
  started_at: string
  finished_at: string | null
}

function toRun(row: RunRow): ScanRun {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    error: row.error === null ? null : parseMessage(row.error),
    startedAt: row.started_at,
    finishedAt: row.finished_at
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
