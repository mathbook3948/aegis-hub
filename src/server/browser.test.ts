import { describe, expect, test } from 'vitest'
import type { BrowseJob, BrowseRequest, BrowseResult } from '@shared/protocol'
import { MainBrowser } from './browser'

const job: BrowseJob = {
  host: 'app.example.com',
  url: 'https://app.example.com/',
  actions: [],
  maxRequests: 10,
  allowWriteMethods: false,
  intervalMs: 0,
  proxyPort: 1,
  timeoutMs: 10_000
}

const page = { finalUrl: job.url, requests: 1 } as BrowseResult

describe('MainBrowser', () => {
  test('answers each browse request with its own reply', async () => {
    const sent: BrowseRequest[] = []
    const browser = new MainBrowser((request) => sent.push(request))
    const first = browser.browse(job)
    const second = browser.browse({ ...job, url: 'https://app.example.com/b' })
    browser.answer({ type: 'browse', id: 2, ok: false, error: 'net::ERR_CONNECTION_REFUSED' })
    browser.answer({ type: 'browse', id: 1, ok: true, result: page })
    expect(await first).toBe(page)
    await expect(second).rejects.toThrow(/REFUSED/)
    expect(sent.map((r) => r.type)).toEqual(['browse', 'browse'])
  })

  test('an abort cancels the page in the main process', async () => {
    const sent: BrowseRequest[] = []
    const browser = new MainBrowser((request) => sent.push(request))
    const controller = new AbortController()
    const pending = browser.browse(job, controller.signal)
    controller.abort(new Error('cancelled by the user'))
    await expect(pending).rejects.toThrow('cancelled by the user')
    expect(sent.at(-1)).toEqual({ type: 'browse-cancel', id: 1 })
  })
})
