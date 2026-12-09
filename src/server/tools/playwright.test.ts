import { describe, expect, test } from 'vitest'
import type { BrowseJob, BrowseResult } from '@shared/protocol'
import type { Browse } from '../browser'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { MAX_ACTIONS, playwright } from './playwright'

const instant: Clock = { now: () => 0, sleep: async () => undefined }

function guard(maxRequests = 50): Guard {
  return new Guard({ host: 'app.example.com', ratePerMin: 600, maxRequests, allowWriteMethods: false }, instant)
}

function fakeBrowse(requests: number, jobs: BrowseJob[] = [], blocked: string[] = []): Browse {
  return async (job) => {
    jobs.push(job)
    return {
      finalUrl: job.url,
      status: 200,
      title: 'Home',
      text: 'hello',
      links: [],
      forms: [],
      console: [],
      requests: Math.min(requests, job.maxRequests),
      blocked,
      budgetHit: blocked.length > 0,
      actionErrors: [],
      error: null
    } satisfies BrowseResult
  }
}

describe('playwright', () => {
  test('opens a page of the registered host and charges every request it made', async () => {
    const jobs: BrowseJob[] = []
    const g = guard()
    const result = await playwright({ url: 'https://app.example.com/login' }, g, fakeBrowse(7, jobs))
    expect(result.title).toBe('Home')
    expect(g.requestsUsed).toBe(7)
    expect(jobs[0]).toMatchObject({ host: 'app.example.com', url: 'https://app.example.com/login', maxRequests: 50 })
  })

  test('never opens another host', async () => {
    const jobs: BrowseJob[] = []
    await expect(playwright({ url: 'https://evil.example.com/' }, guard(), fakeBrowse(1, jobs))).rejects.toBeInstanceOf(
      GuardError
    )
    expect(jobs).toEqual([])
  })

  test('gives the page only what is left of the budget', async () => {
    const jobs: BrowseJob[] = []
    const g = guard(5)
    const result = await playwright({ url: 'https://app.example.com/' }, g, fakeBrowse(99, jobs, ['GET x: budget']))
    expect(jobs[0].maxRequests).toBe(5)
    expect(g.requestsUsed).toBe(5)
    expect(result.budgetExhausted).toBe(true)
  })

  test('keeps the whole reservation when the page fails part way', async () => {
    const g = guard(20)
    const failing: Browse = async () => {
      throw new Error('the browser did not answer')
    }
    await expect(playwright({ url: 'https://app.example.com/' }, g, failing)).rejects.toThrow(/did not answer/)
    expect(g.requestsUsed).toBe(20)
  })

  test('refuses too many actions and empty selectors', async () => {
    const many = Array.from({ length: MAX_ACTIONS + 1 }, () => ({ type: 'click' as const, selector: 'a' }))
    await expect(
      playwright({ url: 'https://app.example.com/', actions: many }, guard(), fakeBrowse(1))
    ).rejects.toThrow(/at most/)
    await expect(
      playwright(
        { url: 'https://app.example.com/', actions: [{ type: 'click', selector: '' }] },
        guard(),
        fakeBrowse(1)
      )
    ).rejects.toThrow(/selector/)
  })
})
