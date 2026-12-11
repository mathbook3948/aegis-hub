import type { Scope } from './scope'
import type { AppMessage } from './i18n/messages'

export interface RpcRequest {
  kind: 'request'
  id: number
  method: string
  params: unknown
}

export interface RpcResponse {
  kind: 'response'
  id: number
  ok: boolean
  result?: unknown
  error?: AppMessage
}

export interface RpcEvent {
  kind: 'event'
  event: string
  payload: unknown
}

export type ServerMessage = RpcResponse | RpcEvent
export type ClientMessage = RpcRequest

export type ControlMessage =
  | { type: 'connect'; clientId: number }
  | { type: 'shutdown' }
  | SecretReply
  | BrowseReply
  | TicketAsk

export type KeyStorage = 'os' | 'basic' | 'unavailable'

export type SecretRequest =
  | { type: 'secret'; id: number; op: 'status' }
  | { type: 'secret'; id: number; op: 'encrypt' | 'decrypt'; text: string }

export type SecretReply =
  | { type: 'secret'; id: number; ok: true; text: string; reencrypt?: boolean }
  | { type: 'secret'; id: number; ok: false; error: string; unavailable?: boolean }

export const SERVER_FATAL_EXIT_CODE = 78

export type BrowseAction =
  | { type: 'click'; selector: string }
  | { type: 'fill'; selector: string; value: string }
  | { type: 'evaluate'; expression: string }

export interface BrowseCookie {
  name: string
  value: string
}

export interface BrowseJob {
  scope: Scope
  url: string
  actions: BrowseAction[]
  cookies: BrowseCookie[]
  maxRequests: number
  allowWriteMethods: boolean
  proxyPort: number
  timeoutMs: number
}

export interface BrowseForm {
  action: string
  method: string
  fields: { name: string; type: string }[]
}

export interface BrowseCall {
  method: string
  url: string
  status: number
}

export interface BrowseResult {
  finalUrl: string
  status: number | null
  title: string
  text: string
  links: string[]
  forms: BrowseForm[]
  console: string[]
  requests: number
  calls: BrowseCall[]
  scripts: string[]
  blocked: string[]
  actionErrors: string[]
  evaluations: string[]
  cookies: BrowseCookie[]
  error: string | null
}

export type BrowseRequest =
  | { type: 'browse'; id: number; job: BrowseJob }
  | { type: 'browse-cancel'; id: number }
  | TicketAnswer

export interface TicketAsk {
  type: 'ticket-ask'
  id: number
  ticket: number
}

export interface TicketAnswer {
  type: 'ticket-answer'
  id: number
  ticket: number
  ok: boolean
  reason: string | null
}

export type BrowseReply =
  | { type: 'browse'; id: number; ok: true; result: BrowseResult }
  | { type: 'browse'; id: number; ok: false; error: string }
