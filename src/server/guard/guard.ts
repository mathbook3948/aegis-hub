import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export class GuardError extends AppError {}

export class BudgetExhaustedError extends GuardError {}

export interface GuardPolicy {
  host: string
  ratePerMin: number
  maxRequests: number
  allowWriteMethods: boolean
  excludedPaths?: string[]
}

export interface Clock {
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer)
        reject(signal?.reason)
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'POST'])
const WRITE_METHODS = new Set(['PUT', 'PATCH', 'DELETE'])
const WEB_PROTOCOLS = new Set(['http:', 'https:'])

export class Guard {
  private used = 0
  private nextAt = 0
  private queue: Promise<void> = Promise.resolve()

  constructor(
    readonly policy: GuardPolicy,
    private readonly clock: Clock = realClock
  ) {}

  get requestsUsed(): number {
    return this.used
  }

  check(rawUrl: string, rawMethod: string): URL {
    let url: URL
    try {
      url = new URL(rawUrl)
    } catch {
      throw new GuardError(message('guard.bad_url', { url: rawUrl }))
    }
    if (!WEB_PROTOCOLS.has(url.protocol)) throw new GuardError(message('guard.protocol', { protocol: url.protocol }))
    if (url.username || url.password) throw new GuardError(message('guard.url_credentials'))
    if (url.hostname !== this.policy.host) {
      throw new GuardError(message('guard.host_denied', { host: url.hostname, target: this.policy.host }))
    }
    const excluded = this.policy.excludedPaths?.find((path) => isUnder(url.pathname, path))
    if (excluded) throw new GuardError(message('guard.path_excluded', { path: url.pathname }))
    const method = rawMethod.toUpperCase()
    if (WRITE_METHODS.has(method)) {
      if (!this.policy.allowWriteMethods) throw new GuardError(message('guard.method_disabled', { method }))
    } else if (!READ_METHODS.has(method)) {
      throw new GuardError(message('guard.method_denied', { method }))
    }
    return url
  }

  get requestsLeft(): number {
    return Math.max(0, this.policy.maxRequests - this.used)
  }

  acquire(signal?: AbortSignal): Promise<void> {
    const turn = this.queue.then(() => this.take(signal))
    this.queue = turn.catch(() => undefined)
    return turn
  }

  private async take(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    if (this.used >= this.policy.maxRequests) {
      throw new BudgetExhaustedError(message('guard.budget_used', { max: this.policy.maxRequests }))
    }
    const wait = this.nextAt - this.clock.now()
    if (wait > 0) await this.clock.sleep(wait, signal)
    signal?.throwIfAborted()
    this.used += 1
    this.nextAt = this.clock.now() + Math.ceil(60_000 / this.policy.ratePerMin)
  }
}

function isUnder(pathname: string, prefix: string): boolean {
  const path = safeDecode(pathname).toLowerCase()
  const rule = prefix.toLowerCase()
  if (rule.endsWith('/')) return path.startsWith(rule)
  return path === rule || path.startsWith(`${rule}/`)
}

function safeDecode(pathname: string): string {
  try {
    return decodeURIComponent(pathname).replace(/\/{2,}/g, '/')
  } catch {
    return pathname
  }
}
