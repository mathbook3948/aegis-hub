import type { AppMessage } from './i18n/messages'
import type { Locale } from './i18n/locale'
import type { KeyStorage } from './protocol'

export type { AppMessage } from './i18n/messages'

export interface SystemInfo {
  pid: number
  platform: string
  nodeVersion: string
  uptimeSec: number
  memoryMB: number
}

export type TargetKind = 'url' | 'host'

export interface Target {
  id: number
  kind: TargetKind
  value: string
  host: string
  ratePerMin: number
  allowWriteMethods: boolean
  note: string
  createdAt: string
}

export interface TargetSettings {
  id: number
  ratePerMin: number
  allowWriteMethods: boolean
  note: string
}

export type AssetKind = 'port' | 'url' | 'tls'

export interface PortAsset {
  port: number
  banner: string
}

export interface UrlAsset {
  url: string
  method: string
  status: number | null
  tool: 'curl' | 'playwright' | 'crawl' | 'paths' | 'linkfinder' | 'insert_assets'
  params?: string[]
  source?: string
}

export interface TlsAsset {
  port: number
  versions: string[]
  protocol: string | null
  cipher: string | null
  subject: string | null
  issuer: string | null
  validTo: string | null
  daysLeft: number | null
  selfSigned: boolean | null
  authorized: boolean | null
}

export interface Asset<D> {
  id: number
  scanId: number | null
  firstSeenAt: string
  lastSeenAt: string
  detail: D
}

export interface NewTarget {
  kind: TargetKind
  value: string
  ownerConfirmed: boolean
}

export interface CurlResult {
  url: string
  method: string
  status: number
  headers: Record<string, string>
  body: string
  truncated: boolean
  redirects: string[]
  blockedRedirect: string | null
  durationMs: number
}

export type ScanStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export type NodeKind = 'goal' | 'intent' | 'fact' | 'finding'
export type EdgeRel = 'spawns' | 'derived_from' | 'yields' | 'proves'
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export interface Scan {
  id: number
  targetId: number
  status: ScanStatus
  error: AppMessage | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  pausedAt: string | null
  goal: GoalState
}

export type GoalState = 'open' | 'met'

export type RunStatus = Exclude<ScanStatus, 'queued'>

export interface ScanRun {
  id: number
  number: number
  status: RunStatus
  error: AppMessage | null
  startedAt: string
  finishedAt: string | null
}

export type IntentOutcome =
  | { kind: 'finished'; summary: string; exhausted?: true }
  | { kind: 'stopped'; reason: AppMessage }

export type FindingState = 'confirmed' | 'dismissed'

export type FindingStatus = 'open' | 'in_progress' | 'fixed' | 'accepted' | 'false_positive'

export const FINDING_STATUSES: FindingStatus[] = ['open', 'in_progress', 'fixed', 'accepted', 'false_positive']

export interface FindingUpdate {
  findingId: number
  status?: FindingStatus
  severity?: Severity | null
  note?: string
}

export interface FindingExport {
  fileName: string
  mime: string
  content: string
}

export type VerifyState = 'checking' | 'reproduced' | 'not_reproduced' | 'inconclusive'
export type VerdictResult = Exclude<VerifyState, 'checking'>

export interface Verification {
  nodeId: number
  state: VerifyState
  steps: string
  evidence: string
}

export interface Finding {
  id: number
  scanId: number
  targetId: number
  target: string
  title: string
  severity: Severity
  category: string
  detail: string
  evidence: string
  state: FindingState
  status: FindingStatus
  originalSeverity: Severity
  note: string
  updatedAt: string | null
  statusRetest: StatusRetest | null
  createdAt: string
  verification: Verification | null
}

export interface StatusRetest {
  nodeId: number
  at: string
}

export interface ScanNode {
  id: number
  kind: NodeKind
  state: string
  title: string
  detail: string
  payload: Record<string, unknown>
  createdAt: string
}

export interface ScanEdge {
  srcId: number
  dstId: number
  rel: EdgeRel
}

export interface ScanAttempt {
  id: number
  nodeId: number | null
  tool: string
  request: unknown
  preview: string
  outputCut: boolean
  error: string | null
  durationMs: number
  createdAt: string
}

export interface OutputLine {
  line: number
  text: string
}

export type IntentState = 'open' | 'running' | 'done' | 'blocked'

export interface ScanStats {
  checks: Record<IntentState, number>
  findings: Record<Severity, number>
  attempts: number
}

export interface ScanSummary extends Scan {
  stats: ScanStats
}

export type AgentName = 'planner' | 'worker'

export type AgentPhase = 'idle' | 'waiting' | 'thinking' | 'tool'

export interface AgentActivity {
  key: string
  agent: AgentName
  nodeId: number | null
  title: string
  phase: AgentPhase
  tool: string | null
  detail: string | null
  thinking: string
  text: string
  turns: number
  startedAt: string | null
  phaseAt: string | null
}

export interface ToolCallSummary {
  id: number
  nodeId: number | null
  tool: string
  summary: string
  error: boolean
  durationMs: number
  createdAt: string
}

export const PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 200

export interface PageParams {
  cursor?: string | null
  limit?: number
}

export interface Page<T> {
  items: T[]
  next: string | null
}

export interface ToolCallPage extends Page<ToolCallSummary> {
  tools: string[]
}

export type AnyAsset =
  | ({ kind: 'port' } & Asset<PortAsset>)
  | ({ kind: 'url'; findings: number } & Asset<UrlAsset>)
  | ({ kind: 'tls' } & Asset<TlsAsset>)

export const HTTP_STATUS_CLASSES = ['2xx', '3xx', '4xx', '5xx', 'none'] as const
export type HttpStatusClass = (typeof HTTP_STATUS_CLASSES)[number]

export interface AssetQuery extends PageParams {
  id: number
  kind: AssetKind
  query?: string
  status?: HttpStatusClass | 'all'
}

export interface TargetRow {
  target: Target
  scan: ScanSummary | null
}

export type FindingFilter = FindingStatus | 'unresolved' | 'all'

export interface FindingQuery extends PageParams {
  targetId?: number
  query?: string
  severity?: Severity | 'all'
  status?: FindingFilter
  url?: string
}

export interface TargetSummary {
  targets: number
  tested: number
  active: number
}

export interface TargetActivity {
  target: Target
  scan: ScanSummary
  lastActivityAt: string
}

export interface FindingSummary {
  unresolved: Record<Severity, number>
  reproduced: number
  total: number
}

export type TimelineEvent =
  | { kind: 'scan'; at: string; phase: 'started' | 'finished'; runId: number }
  | { kind: 'node'; at: string; nodeId: number }
  | { kind: 'owner'; at: string; id: number; nodeId: number; text: string }
  | {
      kind: 'attempt'
      at: string
      id: number
      nodeId: number | null
      tool: string
      summary: string
      error: boolean
      durationMs: number
    }
  | {
      kind: 'message'
      at: string
      id: number
      nodeId: number | null
      agent: AgentName
      text: string
      tools: string[]
      tokens: number
    }

export interface AgentToolCall {
  name: string
  args: string
}

export interface AgentMessage {
  id: number
  agent: AgentName
  model: string
  text: string
  toolCalls: AgentToolCall[]
  stopReason: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  createdAt: string
}

export const USAGE_RANGES = [7, 30, 90] as const
export type UsageRange = (typeof USAGE_RANGES)[number]

export interface UsageTokens {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
}

export interface UsageDay extends UsageTokens {
  day: string
}

export interface UsageModel extends UsageTokens {
  connection: string
  model: string
  calls: number
}

export interface UsageQuery {
  days: UsageRange
  model?: string
}

export interface UsageReport {
  days: UsageDay[]
  models: UsageModel[]
  modelNames: string[]
  totals: UsageTokens & { calls: number }
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  messages: number
}

export const MAX_MESSAGE_LENGTH = 1000
export const MAX_MESSAGES_PER_CHECK = 10

export type ChatEntry =
  | { kind: 'owner'; id: number; at: string; text: string; delivered: boolean }
  | {
      kind: 'agent'
      id: number
      at: string
      thinking: string
      text: string
      toolCalls: AgentToolCall[]
      model: string
      inputTokens: number
      outputTokens: number
    }
  | {
      kind: 'tool'
      id: number
      at: string
      tool: string
      request: unknown
      preview: string
      outputCut: boolean
      error: string | null
      durationMs: number
    }

export interface OwnerMessage {
  id: number
  scanId: number
  nodeId: number
  text: string
  createdAt: string
  deliveredAt: string | null
}

export interface ScanDetail {
  scan: Scan
  nodes: ScanNode[]
  edges: ScanEdge[]
  usage: TokenUsage
}

export const CUSTOM_PROVIDER = 'openai-compatible'

export type LlmRole = 'planner' | 'worker' | 'retest'

export const LLM_ROLES: LlmRole[] = ['planner', 'worker', 'retest']
export const MAX_ROLE_CHAIN = 3

export interface LlmModelInfo {
  id: string
  name: string
  contextWindow: number | null
  maxTokens: number | null
  reasoning: boolean | null
  images: boolean | null
}

export interface LlmConnection {
  id: number
  name: string
  provider: string
  model: string
  baseUrl: string
  temperature: number | null
  maxTokens: number | null
  contextWindow: number | null
  keySource: 'stored' | 'env' | null
  keyHint: string | null
  createdAt: string
}

export type LlmRoles = Record<LlmRole, number[]>

export interface LlmOverview {
  connections: LlmConnection[]
  roles: LlmRoles
  providers: string[]
  keyStorage: KeyStorage
}

export interface LlmConnectionDraft {
  id?: number
  name: string
  provider: string
  model: string
  baseUrl: string
  apiKey?: string
  temperature: number | null
  maxTokens: number | null
  contextWindow: number | null
}

export interface LlmModelQuery {
  provider: string
  baseUrl?: string
  apiKey?: string
  connectionId?: number
}

export type LlmProbe = { ok: true; ms: number } | { ok: false; error: AppMessage }

export interface LlmTest {
  reply: LlmProbe
  tools: LlmProbe | null
}

export interface ServerMethods {
  'system.ping': { params: void; result: { pong: true; at: number } }
  'system.info': { params: void; result: SystemInfo }
  'echo.say': { params: { text: string }; result: { text: string } }
  'target.list': { params: void; result: Target[] }
  'target.get': { params: { id: number }; result: Target }
  'target.summary': { params: void; result: TargetSummary }
  'target.activity': { params: PageParams; result: Page<TargetActivity> }
  'target.page': { params: PageParams & { query?: string }; result: Page<TargetRow> }
  'target.create': { params: NewTarget; result: Target }
  'target.remove': { params: { id: number }; result: { removed: boolean } }
  'target.update': { params: TargetSettings; result: Target }
  'target.assets': { params: AssetQuery; result: Page<AnyAsset> }
  'target.assetCounts': { params: { id: number }; result: Record<AssetKind, number> }
  'scan.start': { params: { targetId: number; locale?: Locale }; result: Scan }
  'scan.cancel': { params: { scanId: number }; result: { cancelled: boolean } }
  'scan.ofTarget': { params: { targetId: number }; result: ScanSummary | null }
  'scan.runs': { params: PageParams & { scanId: number }; result: Page<ScanRun> }
  'scan.get': { params: { scanId: number }; result: ScanDetail }
  'scan.attempts': { params: PageParams & { scanId: number; nodeId: number }; result: Page<ScanAttempt> }
  'scan.toolCall': { params: { scanId: number; callId: number }; result: ScanAttempt }
  'scan.toolOutput': { params: PageParams & { scanId: number; callId: number }; result: Page<OutputLine> }
  'scan.toolCalls': { params: PageParams & { scanId: number; tool?: string }; result: ToolCallPage }
  'scan.timeline': { params: PageParams & { scanId: number }; result: Page<TimelineEvent> }
  'scan.messages': { params: PageParams & { scanId: number; nodeId: number | null }; result: Page<AgentMessage> }
  'scan.pause': { params: { scanId: number }; result: { paused: boolean } }
  'scan.resume': { params: { scanId: number }; result: { resumed: boolean } }
  'scan.cancelIntent': { params: { scanId: number; nodeId: number }; result: { cancelled: boolean } }
  'scan.message': { params: { scanId: number; nodeId: number | null; text: string }; result: OwnerMessage }
  'scan.chat': { params: PageParams & { scanId: number; nodeId: number | null }; result: Page<ChatEntry> }
  'scan.activity': { params: { scanId: number }; result: AgentActivity[] }
  'finding.page': { params: FindingQuery; result: Page<Finding> }
  'finding.summary': { params: { targetId?: number }; result: FindingSummary }
  'finding.get': { params: { findingId: number }; result: Finding }
  'finding.update': { params: FindingUpdate; result: Finding }
  'finding.export': { params: { targetId?: number; locale?: Locale }; result: FindingExport }
  'finding.verify': { params: { findingId: number; locale?: Locale }; result: Scan }
  'llm.overview': { params: void; result: LlmOverview }
  'llm.models': { params: LlmModelQuery; result: LlmModelInfo[] }
  'llm.save': { params: LlmConnectionDraft; result: LlmOverview }
  'llm.remove': { params: { id: number }; result: LlmOverview }
  'llm.clearKey': { params: { id: number }; result: LlmOverview }
  'llm.setRoles': { params: LlmRoles; result: LlmOverview }
  'llm.test': { params: LlmConnectionDraft; result: LlmTest }
  'llm.usage': { params: UsageQuery; result: UsageReport }
}

export interface ServerEvents {
  'system.heartbeat': { at: number }
  'scan.updated': { scanId: number; status: ScanStatus }
  'scan.activity': { scanId: number; agents: AgentActivity[]; at: number }
  'scan.message': { scanId: number }
}

export type MethodName = keyof ServerMethods
export type ParamsOf<M extends MethodName> = ServerMethods[M]['params']
export type ResultOf<M extends MethodName> = ServerMethods[M]['result']
export type EventName = keyof ServerEvents
