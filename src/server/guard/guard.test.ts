import { describe, expect, test } from 'vitest'
import { BudgetExhaustedError, Guard, GuardError, type Clock, type GuardPolicy } from './guard'

const policy: GuardPolicy = {
  scope: { kind: 'host', host: 'app.example.com' },
  ratePerMin: 60,
  maxRequests: 3,
  allowWriteMethods: false
}

function fakeClock(): Clock & { slept: number[] } {
  let now = 0
  const slept: number[] = []
  return {
    slept,
    now: () => now,
    sleep: async (ms) => {
      slept.push(ms)
      now += ms
    }
  }
}

describe('Guard.check', () => {
  const guard = new Guard(policy)

  test('allows any path and port on the registered host', () => {
    expect(guard.check('https://app.example.com:8443/admin?q=1', 'get').href).toBe(
      'https://app.example.com:8443/admin?q=1'
    )
  })

  test.each([
    'https://evil.example.com/',
    'https://example.com/',
    'https://app.example.com.evil.test/',
    'file:///etc/passwd',
    'ftp://app.example.com/',
    'https://user:pw@app.example.com/',
    'nonsense'
  ])('blocks %s', (url) => {
    expect(() => guard.check(url, 'GET')).toThrow(GuardError)
  })

  test('blocks write methods unless the target enables them', () => {
    expect(() => guard.check('https://app.example.com/', 'DELETE')).toThrow(/not enabled/)
    expect(new Guard({ ...policy, allowWriteMethods: true }).check('https://app.example.com/', 'DELETE')).toBeTruthy()
  })

  test('blocks methods outside the known set', () => {
    expect(() => guard.check('https://app.example.com/', 'TRACE')).toThrow(/not allowed/)
  })
})

describe('Guard with an origin scope', () => {
  const guard = new Guard({
    ...policy,
    scope: { kind: 'origin', host: 'app.example.com', origin: 'https://app.example.com', port: 443 }
  })

  test('allows any path at the registered origin', () => {
    expect(guard.check('https://app.example.com/admin?q=1', 'GET').href).toBe('https://app.example.com/admin?q=1')
    expect(guard.check('https://app.example.com:443/x', 'GET').href).toBe('https://app.example.com/x')
  })

  test.each(['https://app.example.com:8081/', 'http://app.example.com/', 'http://app.example.com:443/'])(
    'blocks %s on the same host',
    (url) => {
      expect(() => guard.check(url, 'GET')).toThrow(/outside the registered/)
    }
  )

  test('allows only the port of the origin', () => {
    expect(() => guard.checkPort(443)).not.toThrow()
    expect(() => guard.checkPort(8081)).toThrow(/outside the registered address https:\/\/app.example.com/)
    expect(() => new Guard(policy).checkPort(8081)).not.toThrow()
  })
})

describe('Guard.acquire', () => {
  test('spaces requests by the per minute rate', async () => {
    const clock = fakeClock()
    const guard = new Guard(policy, clock)
    await guard.acquire()
    await guard.acquire()
    expect(clock.slept).toEqual([1000])
  })

  test('stops once the request budget is used up', async () => {
    const guard = new Guard(policy, fakeClock())
    await Promise.all([guard.acquire(), guard.acquire(), guard.acquire()])
    await expect(guard.acquire()).rejects.toBeInstanceOf(BudgetExhaustedError)
    expect(guard.requestsUsed).toBe(3)
  })

  test('an abort ends the rate limit wait and does not spend the budget', async () => {
    const guard = new Guard({ ...policy, ratePerMin: 1 })
    await guard.acquire()
    const controller = new AbortController()
    const waiting = guard.acquire(controller.signal)
    controller.abort(new Error('cancelled'))
    await expect(waiting).rejects.toThrow('cancelled')
    expect(guard.requestsUsed).toBe(1)
  })

  test('serializes concurrent callers', async () => {
    const clock = fakeClock()
    const guard = new Guard({ ...policy, ratePerMin: 30 }, clock)
    await Promise.all([guard.acquire(), guard.acquire(), guard.acquire()])
    expect(clock.slept).toEqual([2000, 2000])
  })
})
