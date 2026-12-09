import type { HandlerMap } from '../rpc'

export const systemHandlers: Pick<HandlerMap, 'system.ping' | 'system.info'> = {
  'system.ping': () => ({ pong: true, at: Date.now() }),
  'system.info': () => ({
    pid: process.pid,
    platform: process.platform,
    nodeVersion: process.versions.node,
    uptimeSec: Math.round(process.uptime()),
    memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024)
  })
}
