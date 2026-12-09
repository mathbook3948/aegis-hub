import { connect } from 'node:net'
import { BudgetExhaustedError, GuardError, type Guard } from '../guard/guard'
import { message } from '@shared/i18n/messages'

export type PortState = 'open' | 'closed' | 'filtered'

export interface PortResult {
  port: number
  state: PortState
  banner: string
}

export interface NmapInput {
  ports?: number[]
  timeoutMs?: number
}

export interface NmapResult {
  host: string
  ports: PortResult[]
  stoppedEarly: string | null
  budgetExhausted: boolean
  durationMs: number
}

export type PortProbe = (host: string, port: number, timeoutMs: number, signal?: AbortSignal) => Promise<PortResult>

export const COMMON_PORTS = [
  21, 22, 23, 25, 53, 80, 110, 111, 135, 139, 143, 443, 445, 465, 587, 993, 995, 1433, 1521, 2049, 2375, 2376, 3000,
  3306, 3389, 5000, 5432, 5601, 5672, 5900, 5984, 6379, 6443, 8000, 8080, 8081, 8443, 8888, 9000, 9090, 9200, 9300,
  11211, 15672, 27017
]

export const MAX_PORTS = 100
const DEFAULT_TIMEOUT_MS = 3000
const MAX_TIMEOUT_MS = 10_000
const BANNER_WAIT_MS = 1500
const BANNER_BYTES = 256

export async function nmap(
  input: NmapInput,
  guard: Guard,
  probe: PortProbe = tcpProbe,
  signal?: AbortSignal
): Promise<NmapResult> {
  const started = Date.now()
  const ports = [...new Set(input.ports ?? COMMON_PORTS)]
  if (ports.length === 0) throw new GuardError(message('guard.no_ports'))
  if (ports.length > MAX_PORTS) throw new GuardError(message('guard.too_many_ports', { max: MAX_PORTS }))
  for (const port of ports) {
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new GuardError(message('guard.bad_port', { port }))
  }
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 100), MAX_TIMEOUT_MS)
  const host = socketHost(guard.policy.host)
  const results: PortResult[] = []
  let stoppedEarly: string | null = null
  for (const port of ports) {
    try {
      await guard.acquire(signal)
    } catch (error) {
      if (!(error instanceof BudgetExhaustedError) || results.length === 0) throw error
      stoppedEarly = error.message
      break
    }
    results.push(await probe(host, port, timeoutMs, signal))
  }
  return {
    host: guard.policy.host,
    ports: results,
    stoppedEarly,
    budgetExhausted: stoppedEarly !== null,
    durationMs: Date.now() - started
  }
}

export function socketHost(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

export const tcpProbe: PortProbe = (host, port, timeoutMs, signal) =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const socket = connect({ host, port })
    let opened = false
    const chunks: Buffer[] = []
    const done = (state: PortState) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      socket.destroy()
      const banner = Buffer.concat(chunks)
        .subarray(0, BANNER_BYTES)
        .toString('latin1')
        .replace(/[^\x20-\x7e\r\n\t]/g, '.')
      resolve({ port, state, banner: banner.trim() })
    }
    const onAbort = () => {
      clearTimeout(timer)
      socket.destroy()
      reject(signal?.reason)
    }
    let timer = setTimeout(() => done('filtered'), timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    socket.once('connect', () => {
      opened = true
      clearTimeout(timer)
      timer = setTimeout(() => done('open'), BANNER_WAIT_MS)
    })
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      if (Buffer.concat(chunks).length >= BANNER_BYTES) done('open')
    })
    socket.once('end', () => {
      if (opened) done('open')
    })
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (opened) done('open')
      else done(error.code === 'ECONNREFUSED' ? 'closed' : 'filtered')
    })
  })
