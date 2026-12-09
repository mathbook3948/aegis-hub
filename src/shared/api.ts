export interface SystemInfo {
  pid: number
  platform: string
  nodeVersion: string
  uptimeSec: number
  memoryMB: number
}

export interface ServerMethods {
  'system.ping': { params: void; result: { pong: true; at: number } }
  'system.info': { params: void; result: SystemInfo }
  'echo.say': { params: { text: string }; result: { text: string } }
}

export interface ServerEvents {
  'system.heartbeat': { at: number }
}

export type MethodName = keyof ServerMethods
export type ParamsOf<M extends MethodName> = ServerMethods[M]['params']
export type ResultOf<M extends MethodName> = ServerMethods[M]['result']
export type EventName = keyof ServerEvents
