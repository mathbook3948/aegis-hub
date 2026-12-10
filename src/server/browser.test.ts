import { describe, expect, test } from 'vitest'
import type { BrowseJob, BrowseRequest, BrowseResult } from '@shared/protocol'
import type { Ticket } from './browser'
import { MainBrowser } from './browser'

const job: BrowseJob = {
  scope: { kind: 'origin', host: 'app.example.com', origin: 'https://app.example.com', port: 443 },
  url: 'https://app.example.com/',
  actions: [],
  cookies: [],
  maxRequests: 10,
  allowWriteMethods: false,
  proxyPort: 1,
  timeoutMs: 10_000
}

const page = { finalUrl: job.url, requests: 1 } as BrowseResult
const free: Ticket = async () => null

describe('MainBrowser', () => {
  test('answers each browse request with its own reply', async () => {
    const sent: BrowseRequest[] = []
    const browser = new MainBrowser((request) => sent.push(request))
    const first = browser.browse(job, free)
    const second = browser.browse({ ...job, url: 'https://app.example.com/b' }, free)
    browser.answer({ type: 'browse', id: 2, ok: false, error: 'net::ERR_CONNECTION_REFUSED' })
    browser.answer({ type: 'browse', id: 1, ok: true, result: page })
    expect(await first).toBe(page)
    await expect(second).rejects.toThrow(/REFUSED/)
    expect(sent.map((r) => r.type)).toEqual(['browse', 'browse'])
  })

  test('answers ticket asks for a running page and refuses them after it ends', async () => {
    const sent: BrowseRequest[] = []
    const browser = new MainBrowser((request) => sent.push(request))
    const pending = browser.browse(job, async () => 'request budget of 1 is used up')
    browser.askTicket({ type: 'ticket-ask', id: 1, ticket: 7 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    browser.answer({ type: 'browse', id: 1, ok: true, result: page })
    await pending
    browser.askTicket({ type: 'ticket-ask', id: 1, ticket: 8 })
    expect(sent.slice(1)).toEqual([
      { type: 'ticket-answer', id: 1, ticket: 7, ok: false, reason: 'request budget of 1 is used up' },
      { type: 'ticket-answer', id: 1, ticket: 8, ok: false, reason: 'the page call is over' }
    ])
  })

  test('an abort cancels the page in the main process', async () => {
    const sent: BrowseRequest[] = []
    const browser = new MainBrowser((request) => sent.push(request))
    const controller = new AbortController()
    const pending = browser.browse(job, free, controller.signal)
    controller.abort(new Error('cancelled by the user'))
    await expect(pending).rejects.toThrow('cancelled by the user')
    expect(sent.at(-1)).toEqual({ type: 'browse-cancel', id: 1 })
  })
})
