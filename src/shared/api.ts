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

export interface ServerMethods {
  'system.ping': { params: void; result: { pong: true; at: number } }
  'system.info': { params: void; result: SystemInfo }
  'echo.say': { params: { text: string }; result: { text: string } }
  'target.list': { params: void; result: Target[] }
  'target.create': { params: NewTarget; result: Target }
  'target.remove': { params: { id: number }; result: { removed: boolean } }
  'target.test': { params: { id: number }; result: CurlResult }
}

export interface ServerEvents {
  'system.heartbeat': { at: number }
}

export type MethodName = keyof ServerMethods
export type ParamsOf<M extends MethodName> = ServerMethods[M]['params']
export type ResultOf<M extends MethodName> = ServerMethods[M]['result']
export type EventName = keyof ServerEvents
