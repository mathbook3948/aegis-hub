export class GuardError extends Error {}

export class BudgetExhaustedError extends GuardError {}

export interface GuardPolicy {
  host: string
  ratePerMin: number
  maxRequests: number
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
      throw new GuardError(`not a valid url: ${rawUrl}`)
    }
    if (!WEB_PROTOCOLS.has(url.protocol)) throw new GuardError(`protocol ${url.protocol} is not allowed`)
    if (url.username || url.password) throw new GuardError('urls with credentials are not allowed')
    if (url.hostname !== this.policy.host) {
      throw new GuardError(`host ${url.hostname} is not the registered target ${this.policy.host}`)
    }
    const method = rawMethod.toUpperCase()
    if (WRITE_METHODS.has(method)) {
      if (!this.policy.allowWriteMethods) throw new GuardError(`${method} is not enabled for this target`)
    } else if (!READ_METHODS.has(method)) {
      throw new GuardError(`method ${method} is not allowed`)
    }
    return url
  }

  get requestsLeft(): number {
    return Math.max(0, this.policy.maxRequests - this.used)
  }

  reserve(requests: number): number {
    const granted = Math.min(Math.max(0, requests), this.requestsLeft)
    this.used += granted
    return granted
  }

  refund(requests: number): void {
    this.used = Math.max(0, this.used - Math.max(0, requests))
  }

  acquire(signal?: AbortSignal): Promise<void> {
    const turn = this.queue.then(() => this.take(signal))
    this.queue = turn.catch(() => undefined)
    return turn
  }

  private async take(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    if (this.used >= this.policy.maxRequests) {
      throw new BudgetExhaustedError(`request budget of ${this.policy.maxRequests} is used up`)
    }
    const wait = this.nextAt - this.clock.now()
    if (wait > 0) await this.clock.sleep(wait, signal)
    signal?.throwIfAborted()
    this.used += 1
    this.nextAt = this.clock.now() + Math.ceil(60_000 / this.policy.ratePerMin)
  }
}
