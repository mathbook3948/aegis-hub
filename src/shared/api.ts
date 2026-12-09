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
  ownerConfirmedAt: string
  ratePerMin: number
  maxRequestsPerScan: number
  allowWriteMethods: boolean
  createdAt: string
}

export interface NewTarget {
  kind: TargetKind
  value: string
  ownerConfirmed: boolean
}

export interface CurlResult {
  url: string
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
export type EdgeRel = 'spawns' | 'yields' | 'proves'
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export interface Scan {
  id: number
  targetId: number
  status: ScanStatus
  error: AppMessage | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  retestOf: number | null
}

export type IntentOutcome = { kind: 'finished'; summary: string } | { kind: 'stopped'; reason: AppMessage }

export type FindingState = 'confirmed' | 'dismissed'

export type RetestOutcome = 'running' | 'still-present' | 'fixed' | 'inconclusive'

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
  createdAt: string
  retest: { scanId: number; outcome: RetestOutcome } | null
}

export interface ScanReport {
  fileName: string
  markdown: string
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
  tool: string
  request: unknown
  responseExcerpt: string
  error: string | null
  durationMs: number
  createdAt: string
}

export interface ScanDetail {
  scan: Scan
  nodes: ScanNode[]
  edges: ScanEdge[]
}

export interface LlmModelOption {
  id: string
  name: string
}

export const CUSTOM_PROVIDER = 'openai-compatible'

export interface LlmSettings {
  provider: string
  model: string
  baseUrl: string
  apiKeyFound: boolean
  keySource: 'stored' | 'env' | null
  keyHint: string | null
  keyStorage: KeyStorage
  providers: string[]
  models: LlmModelOption[]
}

export interface LlmCheckRequest {
  provider: string
  model: string
  baseUrl?: string
  apiKey?: string
}

export type LlmCheck = { ok: true; ms: number } | { ok: false; error: AppMessage }

export interface ServerMethods {
  'system.ping': { params: void; result: { pong: true; at: number } }
  'system.info': { params: void; result: SystemInfo }
  'echo.say': { params: { text: string }; result: { text: string } }
  'target.list': { params: void; result: Target[] }
  'target.create': { params: NewTarget; result: Target }
  'target.remove': { params: { id: number }; result: { removed: boolean } }
  'target.test': { params: { id: number }; result: CurlResult }
  'scan.start': { params: { targetId: number }; result: Scan }
  'scan.cancel': { params: { scanId: number }; result: { cancelled: boolean } }
  'scan.list': { params: { targetId: number }; result: Scan[] }
  'scan.get': { params: { scanId: number }; result: ScanDetail }
  'scan.attempts': { params: { scanId: number; nodeId: number }; result: ScanAttempt[] }
  'scan.report': { params: { scanId: number; locale?: Locale }; result: ScanReport }
  'finding.list': { params: { targetId?: number }; result: Finding[] }
  'finding.setState': { params: { findingId: number; state: FindingState }; result: Finding }
  'finding.retest': { params: { findingId: number }; result: Scan }
  'llm.get': { params: { provider?: string }; result: LlmSettings }
  'llm.set': { params: { provider: string; model: string; baseUrl?: string }; result: LlmSettings }
  'llm.setKey': { params: { provider: string; apiKey: string }; result: LlmSettings }
  'llm.clearKey': { params: { provider: string }; result: LlmSettings }
  'llm.check': { params: LlmCheckRequest; result: LlmCheck }
}

export interface ServerEvents {
  'system.heartbeat': { at: number }
  'scan.updated': { scanId: number; status: ScanStatus }
}

export type MethodName = keyof ServerMethods
export type ParamsOf<M extends MethodName> = ServerMethods[M]['params']
export type ResultOf<M extends MethodName> = ServerMethods[M]['result']
export type EventName = keyof ServerEvents
