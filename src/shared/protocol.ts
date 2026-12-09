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
  error?: { message: string; code?: string }
}

export interface RpcEvent {
  kind: 'event'
  event: string
  payload: unknown
}

export type ServerMessage = RpcResponse | RpcEvent
export type ClientMessage = RpcRequest

export type ControlMessage = { type: 'connect'; clientId: number } | { type: 'shutdown' } | SecretReply

export type KeyStorage = 'os' | 'basic' | 'unavailable'

export type SecretRequest =
  | { type: 'secret'; id: number; op: 'status' }
  | { type: 'secret'; id: number; op: 'encrypt' | 'decrypt'; text: string }

export type SecretReply =
  | { type: 'secret'; id: number; ok: true; text: string; reencrypt?: boolean }
  | { type: 'secret'; id: number; ok: false; error: string }

export const SERVER_FATAL_EXIT_CODE = 78
