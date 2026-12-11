import { describe, expect, test } from 'vitest'
import type { BrowseJob, BrowseResult } from '@shared/protocol'
import type { Browse } from '../browser'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { MAX_ACTIONS, playwright } from './playwright'

const instant: Clock = { now: () => 0, sleep: async () => undefined }

function guard(maxRequests = 50, ratePerMin = 600, clock: Clock = instant): Guard {
  return new Guard(
    { scope: { kind: 'host', host: 'app.example.com' }, ratePerMin, maxRequests, allowWriteMethods: false },
    clock
  )
}

function fakePage(requests: number, jobs: BrowseJob[] = []): Browse {
  return async (job, ticket) => {
    jobs.push(job)
    let granted = 0
    const blocked: string[] = []
    for (let i = 0; i < requests; i += 1) {
      const refusal = await ticket()
      if (refusal === null) granted += 1
      else blocked.push(`GET /r${i}: ${refusal}`)
    }
    return {
      finalUrl: job.url,
      status: 200,
      title: 'Home',
      text: 'hello',
      links: [],
      forms: [],
      console: [],
      requests: granted,
      calls: [],
      scripts: [],
      blocked,
      actionErrors: [],
      evaluations: [],
      cookies: [{ name: 'sid', value: 'after' }],
      error: null
    } satisfies BrowseResult
  }
}

describe('playwright', () => {
  test('every request of the page takes a ticket from the scan guard', async () => {
    const jobs: BrowseJob[] = []
    const g = guard()
    const result = await playwright({ url: 'https://app.example.com/login' }, g, fakePage(7, jobs))
    expect(result).toMatchObject({ title: 'Home', requests: 7, budgetExhausted: false })
    expect(g.requestsUsed).toBe(7)
    expect(jobs[0]).toMatchObject({
      scope: { kind: 'host', host: 'app.example.com' },
      url: 'https://app.example.com/login'
    })
    expect(jobs[0].proxyPort).toBeGreaterThan(0)
  })

  test('never opens another host', async () => {
    const jobs: BrowseJob[] = []
    await expect(playwright({ url: 'https://evil.example.com/' }, guard(), fakePage(1, jobs))).rejects.toBeInstanceOf(
      GuardError
    )
    expect(jobs).toEqual([])
  })

  test('refuses requests past the budget and reports it', async () => {
    const g = guard(5)
    const result = await playwright({ url: 'https://app.example.com/' }, g, fakePage(9))
    expect(result.requests).toBe(5)
    expect(result.blocked).toHaveLength(4)
    expect(result.blocked[0]).toMatch(/budget of 5/)
    expect(result.budgetExhausted).toBe(true)
    expect(g.requestsUsed).toBe(5)
  })

  test('refuses a request the rate limit would hold past the page deadline', async () => {
    const g = guard(50, 1, { now: () => Date.now(), sleep: (ms, signal) => realSleep(ms, signal) })
    const result = await playwright({ url: 'https://app.example.com/', timeoutMs: 1000 }, g, fakePage(2))
    expect(result.requests).toBe(1)
    expect(result.blocked[0]).toMatch(/rate limit/)
    expect(g.requestsUsed).toBe(1)
  })

  test('a ticket still waiting when the page call ends is refused and costs nothing', async () => {
    const g = guard(50, 1, { now: () => Date.now(), sleep: (ms, signal) => realSleep(ms, signal) })
    let late: Promise<string | null> = Promise.resolve(null)
    const page: Browse = async (job, ticket) => {
      await ticket()
      late = ticket()
      return { ...(await fakePage(0)(job, ticket)), requests: 1 }
    }
    await playwright({ url: 'https://app.example.com/' }, g, page)
    expect(await late).toBe('the page call is over')
    expect(g.requestsUsed).toBe(1)
  })

  test('opens the page with the cookies of the run and keeps the cookies it ends with', async () => {
    const jobs: BrowseJob[] = []
    const jar = new Map([
      ['sid', 'before'],
      ['gone', 'x']
    ])
    await playwright({ url: 'https://app.example.com/' }, guard(), fakePage(1, jobs), undefined, jar)
    expect(jobs[0].cookies).toEqual([
      { name: 'sid', value: 'before' },
      { name: 'gone', value: 'x' }
    ])
    expect([...jar]).toEqual([['sid', 'after']])
  })

  test('refuses an empty evaluate expression', async () => {
    await expect(
      playwright(
        { url: 'https://app.example.com/', actions: [{ type: 'evaluate', expression: '' }] },
        guard(),
        fakePage(1)
      )
    ).rejects.toBeInstanceOf(GuardError)
  })

  test('refuses too many actions and empty selectors', async () => {
    const many = Array.from({ length: MAX_ACTIONS + 1 }, () => ({ type: 'click' as const, selector: 'a' }))
    await expect(playwright({ url: 'https://app.example.com/', actions: many }, guard(), fakePage(1))).rejects.toThrow(
      /at most/i
    )
    await expect(
      playwright({ url: 'https://app.example.com/', actions: [{ type: 'click', selector: '' }] }, guard(), fakePage(1))
    ).rejects.toThrow(/selector/)
  })
})

function realSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true }
    )
  })
}
