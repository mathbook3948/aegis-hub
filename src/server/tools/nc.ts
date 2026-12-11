import { connect as tcpConnect, isIP, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { GuardError, type Guard } from '../guard/guard'
import { socketHost } from './nmap'
import { message } from '@shared/i18n/messages'

export const MAX_SEND_CHARS = 64 * 1024
export const MAX_READ_BYTES = 256 * 1024
const DEFAULT_TIMEOUT_MS = 5000
const MAX_TIMEOUT_MS = 30_000
const IDLE_MS = 1500

export interface NcInput {
  port?: number
  data?: string
  tls?: boolean
  timeoutMs?: number
}

export type NcEnd = 'closed' | 'idle' | 'timeout' | 'limit' | 'refused' | 'error'

export interface NcExchange {
  received: Buffer
  end: NcEnd
  error: string | null
}

export interface NcResult {
  host: string
  port: number
  tls: boolean
  sent: number
  received: string
  receivedBytes: number
  end: NcEnd
  error: string | null
  durationMs: number
}

export interface NcProbeInput {
  host: string
  port: number
  tls: boolean
  servername: string | undefined
  data: Buffer
  timeoutMs: number
  signal?: AbortSignal
}

export type NcProbe = (input: NcProbeInput) => Promise<NcExchange>

export async function nc(
  input: NcInput,
  guard: Guard,
  probe: NcProbe = exchange,
  signal?: AbortSignal
): Promise<NcResult> {
  const started = Date.now()
  const { scope } = guard.policy
  const port = input.port ?? (scope.kind === 'origin' ? scope.port : undefined)
  if (port === undefined) throw new GuardError(message('guard.no_ports'))
  guard.checkPort(port)
  const data = input.data ?? ''
  if (data.length > MAX_SEND_CHARS) throw new GuardError(message('tool.data_too_long', { max: MAX_SEND_CHARS }))
  guard.checkRawRequests(data)
  const tls = input.tls ?? (scope.kind === 'origin' && scope.origin.startsWith('https:') && port === scope.port)
  const host = socketHost(scope.host)
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 100), MAX_TIMEOUT_MS)
  const payload = Buffer.from(data, 'utf8')
  await guard.acquire(signal)
  const result = await probe({
    host,
    port,
    tls,
    servername: isIP(host) ? undefined : host,
    data: payload,
    timeoutMs,
    signal
  })
  return {
    host: scope.host,
    port,
    tls,
    sent: payload.length,
    received: printable(result.received),
    receivedBytes: result.received.length,
    end: result.end,
    error: result.error,
    durationMs: Date.now() - started
  }
}

export function printable(bytes: Buffer): string {
  return bytes
    .toString('latin1')
    .replace(/[^\x20-\x7e\r\n\t]/g, (ch) => `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
}

export function ncText(r: NcResult): string {
  return [
    `${r.tls ? 'tls' : 'tcp'} ${r.host}:${r.port}, sent ${r.sent} bytes, received ${r.receivedBytes} bytes, ended: ${r.end}${r.error ? ` (${r.error})` : ''}`,
    '',
    r.received
  ].join('\n')
}

export const exchange: NcProbe = ({ host, port, tls, servername, data, timeoutMs, signal }) =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const socket: Socket = tls
      ? tlsConnect({ host, port, servername, rejectUnauthorized: false })
      : tcpConnect({ host, port })
    const chunks: Buffer[] = []
    let size = 0
    let connected = false
    let idle: ReturnType<typeof setTimeout> | undefined
    const finish = (end: NcEnd, error: string | null = null) => {
      clearTimeout(timer)
      clearTimeout(idle)
      signal?.removeEventListener('abort', onAbort)
      socket.destroy()
      resolve({ received: Buffer.concat(chunks).subarray(0, MAX_READ_BYTES), end, error })
    }
    const onAbort = () => {
      clearTimeout(timer)
      clearTimeout(idle)
      socket.destroy()
      reject(signal?.reason)
    }
    const timer = setTimeout(() => finish('timeout'), timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    socket.once(tls ? 'secureConnect' : 'connect', () => {
      connected = true
      if (data.length > 0) socket.write(data)
    })
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      size += chunk.length
      if (size >= MAX_READ_BYTES) return finish('limit')
      clearTimeout(idle)
      idle = setTimeout(() => finish('idle'), IDLE_MS)
    })
    socket.once('end', () => finish('closed'))
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (!connected && error.code === 'ECONNREFUSED') finish('refused', error.message)
      else finish(connected ? 'closed' : 'error', error.message)
    })
  })
