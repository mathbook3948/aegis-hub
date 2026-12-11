import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'
import { portInScope, scopeLabel, type Scope } from '@shared/scope'

export class GuardError extends AppError {}

export class BudgetExhaustedError extends GuardError {}

export interface GuardPolicy {
  scope: Scope
  ratePerMin: number
  maxRequests?: number
  allowWriteMethods: boolean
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
const REQUEST_LINE = /^[ \t]*([A-Za-z]+)[ \t]+\S+[ \t]+HTTP\/\d/gm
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
    const { scope } = this.policy
    if (url.hostname !== scope.host) {
      throw new GuardError(message('guard.host_denied', { host: url.hostname, target: scope.host }))
    }
    if (scope.kind === 'origin' && url.origin !== scope.origin) {
      throw new GuardError(message('guard.origin_denied', { origin: url.origin, target: scope.origin }))
    }
    const method = rawMethod.toUpperCase()
    this.checkWrite(method)
    if (!WRITE_METHODS.has(method) && !READ_METHODS.has(method)) {
      throw new GuardError(message('guard.method_denied', { method }))
    }
    return url
  }

  checkRawRequests(data: string): void {
    for (const [, method] of data.matchAll(REQUEST_LINE)) this.checkWrite(method.toUpperCase())
  }

  private checkWrite(method: string): void {
    if (WRITE_METHODS.has(method) && !this.policy.allowWriteMethods) {
      throw new GuardError(message('guard.method_disabled', { method }))
    }
  }

  checkPort(port: number): void {
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new GuardError(message('guard.bad_port', { port }))
    if (!portInScope(this.policy.scope, port)) {
      throw new GuardError(message('guard.port_denied', { port, target: scopeLabel(this.policy.scope) }))
    }
  }

  get requestsLeft(): number {
    return this.policy.maxRequests === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(0, this.policy.maxRequests - this.used)
  }

  acquire(signal?: AbortSignal): Promise<void> {
    const turn = this.queue.then(() => this.take(signal))
    this.queue = turn.catch(() => undefined)
    return turn
  }

  private async take(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    const max = this.policy.maxRequests
    if (max !== undefined && this.used >= max) {
      throw new BudgetExhaustedError(message('guard.budget_used', { max }))
    }
    const wait = this.nextAt - this.clock.now()
    if (wait > 0) await this.clock.sleep(wait, signal)
    signal?.throwIfAborted()
    this.used += 1
    this.nextAt = this.clock.now() + Math.ceil(60_000 / this.policy.ratePerMin)
  }
}
