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

export type ControlMessage = { type: 'connect'; clientId: number } | { type: 'shutdown' }

export const SERVER_FATAL_EXIT_CODE = 78
