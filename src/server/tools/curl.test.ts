import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { curl, MAX_BODY_BYTES } from './curl'

const instant: Clock = { now: () => 0, sleep: async () => undefined }
let server: Server
let origin: string

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/hop') return res.writeHead(302, { location: '/final' }).end()
    if (req.url === '/tls') return res.writeHead(302, { location: `https://${req.headers.host}/` }).end()
    if (req.url === '/port') return res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end()
    if (req.url === '/away') return res.writeHead(302, { location: 'http://elsewhere.test/' }).end()
    if (req.url === '/post') return res.writeHead(303, { location: '/final' }).end()
    if (req.url === '/login')
      return res.writeHead(302, { location: '/whoami', 'set-cookie': ['sid=abc; Path=/; HttpOnly', 'lang=ko'] }).end()
    if (req.url === '/logout') return res.writeHead(200, { 'set-cookie': 'sid=gone; Max-Age=0' }).end('bye')
    if (req.url === '/whoami') return res.end(`cookie ${req.headers.cookie ?? '-'}`)
    if (req.url === '/big') return res.end('x'.repeat(MAX_BODY_BYTES + 1024))
    res.setHeader('x-method', req.method ?? '')
    res.end(`hello ${req.url}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

function guard(maxRequests = 10): Guard {
  return new Guard(
    { scope: { kind: 'host', host: '127.0.0.1' }, ratePerMin: 600, maxRequests, allowWriteMethods: false },
    instant
  )
}

describe('curl', () => {
  test('returns status, headers and body', async () => {
    const result = await curl({ url: `${origin}/ok` }, guard())
    expect(result).toMatchObject({ status: 200, body: 'hello /ok', truncated: false, redirects: [] })
    expect(result.headers['x-method']).toBe('GET')
  })

  test('keeps cookies across redirects and later calls of the same jar, like curl -b -c', async () => {
    const jar = new Map<string, string>()
    const login = await curl({ url: `${origin}/login` }, guard(), fetch, undefined, jar)
    expect(login.body).toBe('cookie sid=abc; lang=ko')
    const later = await curl(
      { url: `${origin}/whoami`, headers: { cookie: 'lang=en; extra=1' } },
      guard(),
      fetch,
      undefined,
      jar
    )
    expect(later.body).toBe('cookie sid=abc; lang=en; extra=1')
    const anonymous = await curl({ url: `${origin}/whoami`, cookies: false }, guard(), fetch, undefined, jar)
    expect(anonymous.body).toBe('cookie -')
    await curl({ url: `${origin}/logout` }, guard(), fetch, undefined, jar)
    expect([...jar.keys()]).toEqual(['lang'])
  })

  test('follows a redirect on the same host', async () => {
    const result = await curl({ url: `${origin}/hop` }, guard())
    expect(result).toMatchObject({ status: 200, body: 'hello /final', redirects: [`${origin}/final`] })
  })

  test('stops at a redirect to another host and reports it', async () => {
    const result = await curl({ url: `${origin}/away` }, guard())
    expect(result).toMatchObject({ status: 302, blockedRedirect: 'http://elsewhere.test/' })
  })

  test('stops at a redirect to another port of an origin target', async () => {
    const port = Number(new URL(origin).port)
    const scoped = new Guard(
      {
        scope: { kind: 'origin', host: '127.0.0.1', origin, port },
        ratePerMin: 600,
        allowWriteMethods: false
      },
      instant
    )
    const result = await curl({ url: `${origin}/port` }, scoped)
    expect(result).toMatchObject({ status: 302, redirects: [], blockedRedirect: 'http://127.0.0.1:1/' })
    const upgrade = await curl({ url: `${origin}/tls` }, scoped)
    expect(upgrade).toMatchObject({
      status: 302,
      redirects: [],
      blockedRedirect: `${origin.replace('http:', 'https:')}/`
    })
    await expect(curl({ url: 'http://127.0.0.1:1/' }, scoped)).rejects.toThrow(GuardError)
  })

  test('turns a POST into a GET after a 303', async () => {
    const result = await curl({ url: `${origin}/post`, method: 'POST', body: 'a=1' }, guard())
    expect(result.headers['x-method']).toBe('GET')
  })

  test('truncates a large body', async () => {
    const result = await curl({ url: `${origin}/big` }, guard())
    expect(result.body.length).toBe(MAX_BODY_BYTES)
    expect(result.truncated).toBe(true)
  })

  test('names a header fetch cannot send instead of a bare fetch failure, before using the budget', async () => {
    const g = guard(1)
    await expect(curl({ url: `${origin}/ws`, headers: { Upgrade: 'websocket' } }, g)).rejects.toThrow(
      'curl cannot send the Upgrade header. Write the request by hand with nc'
    )
    await expect(curl({ url: `${origin}/`, headers: { 'transfer-encoding': 'chunked' } }, g)).rejects.toThrow(
      'transfer-encoding header'
    )
    expect(g.requestsUsed).toBe(0)
  })

  test('reports why a request failed to connect', async () => {
    const closed = createServer()
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
    const { port } = closed.address() as AddressInfo
    await new Promise<void>((resolve) => closed.close(() => resolve()))
    await expect(curl({ url: `http://127.0.0.1:${port}/` }, guard())).rejects.toThrow(
      /^The request failed: .*ECONNREFUSED/
    )
  })

  test('refuses a host other than the target before sending', async () => {
    await expect(curl({ url: 'http://elsewhere.test/' }, guard())).rejects.toThrow(GuardError)
  })

  test('counts every hop against the request budget', async () => {
    await expect(curl({ url: `${origin}/hop` }, guard(1))).rejects.toThrow(/budget/)
  })
})
