import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { crawl } from './crawl'

const instant: Clock = { now: () => 0, sleep: async () => undefined }
let server: Server
let origin: string

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/') {
      res.end(
        [
          '<html><head><title>Home</title></head><body>',
          '<a href="/about">About</a><a href="/search?q=1">Search</a><a href="http://elsewhere.test/x">Away</a>',
          '<script src="/js/app.js"></script>',
          '</body></html>'
        ].join('\n')
      )
      return
    }
    if (req.url === '/about') {
      res.end(
        '<html><head><title>About</title></head><body><form action="/contact" method="POST">' +
          '<input name="email"><select name="topic"><option>a</option></select></form><a href="/">Home</a></body></html>'
      )
      return
    }
    if (req.url === '/hop') return res.writeHead(302, { location: '/about' }).end()
    if (req.url === '/more') {
      res.end(
        '<html><body><a class="x" href="/about#team">Team</a><a href="/logout">Out</a>' +
          '<a data-href="/hidden" href="/broken">Broken</a><a href="/bad-hop">Bad</a><a href="/away">Away</a></body></html>'
      )
      return
    }
    if (req.url === '/bad-hop') return res.writeHead(302, { location: 'http://[bad' }).end()
    if (req.url === '/away') return res.writeHead(302, { location: 'http://elsewhere.test/' }).end()
    res.writeHead(404).end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

function guard(maxRequests = 100): Guard {
  const port = Number(new URL(origin).port)
  return new Guard(
    {
      scope: { kind: 'origin', host: '127.0.0.1', origin, port },
      ratePerMin: 600,
      maxRequests,
      allowWriteMethods: false
    },
    instant
  )
}

describe('crawl', () => {
  test('walks same-scope links, records routes and skips out-of-scope links', async () => {
    const result = await crawl({ start: `${origin}/`, maxPages: 10 }, guard())
    expect(result.pages.map((page) => page.url)).toEqual([`${origin}/`, `${origin}/about`, `${origin}/search`])
    expect(result.pages.at(1)?.title).toBe('About')
    expect(result.pages.at(2)?.status).toBe(404)
    expect(result.routes).toContainEqual({ method: 'GET', url: `${origin}/`, params: [] })
    expect(result.routes).toContainEqual({ method: 'GET', url: `${origin}/about`, params: [] })
    expect(result.routes).toContainEqual({ method: 'POST', url: `${origin}/contact`, params: ['email', 'topic'] })
    expect(result.scripts).toEqual([`${origin}/js/app.js`])
    expect(result.skipped).toBeGreaterThan(0)
    expect(result.budgetExhausted).toBe(false)
  })

  test('follows a same-scope redirect and keeps walking', async () => {
    const result = await crawl({ start: `${origin}/hop`, maxPages: 2 }, guard())
    expect(result.pages.map((page) => page.url)).toEqual([`${origin}/about`, `${origin}/`])
  })

  test('stops at the page limit and at the request budget', async () => {
    const limited = await crawl({ start: `${origin}/`, maxPages: 1 }, guard())
    expect(limited.pages).toHaveLength(1)
    const starved = await crawl({ start: `${origin}/`, maxPages: 10 }, guard(1))
    expect(starved.pages).toHaveLength(1)
    expect(starved.budgetExhausted).toBe(true)
  })

  test('keeps walking past failures and does not follow links that look like they change state', async () => {
    const visited: string[] = []
    const fetchImpl: typeof fetch = async (input, init) => {
      visited.push(new URL(String(input)).pathname)
      if (String(input).endsWith('/broken')) throw new TypeError('fetch failed')
      return fetch(input, init)
    }
    const result = await crawl({ start: `${origin}/more`, maxPages: 10 }, guard(), fetchImpl)
    expect(visited).not.toContain('/logout')
    expect(visited).not.toContain('/hidden')
    expect(result.avoided).toBe(1)
    expect(result.failed).toBe(1)
    expect(result.pages.map((page) => page.url)).toEqual(
      expect.arrayContaining([`${origin}/more`, `${origin}/about`, `${origin}/bad-hop`, `${origin}/away`])
    )
    expect(result.pages.find((page) => page.url === `${origin}/away`)?.status).toBe(302)
  })

  test('refuses a start URL outside the scope', async () => {
    await expect(crawl({ start: 'http://elsewhere.test/' }, guard())).rejects.toThrow(GuardError)
  })
})
