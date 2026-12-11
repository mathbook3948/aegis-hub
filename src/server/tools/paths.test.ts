import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { COMMON_PATHS, paths } from './paths'

const instant: Clock = { now: () => 0, sleep: async () => undefined }
let server: Server
let origin: string
let spa: Server
let spaOrigin: string

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/admin') return res.end('<html><head><title>Admin console</title></head></html>')
    if (req.url === '/login') return res.writeHead(302, { location: '/signin' }).end()
    res.writeHead(404).end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  spa = createServer((req, res) => {
    if (req.url === '/.env') return res.end('SECRET_KEY=hunter2')
    if (req.url?.startsWith('/big/')) {
      const shell = `<html><body>${'<p>shared layout</p>'.repeat(400)}`
      if (req.url === '/big/report') return res.end(`${shell}<table>${'<tr><td>row</td></tr>'.repeat(200)}</table>`)
      return res.end(`${shell}<script nonce="${Math.random()}"></script></body></html>`)
    }
    if (req.url?.startsWith('/bare/')) return res.end(req.url === '/bare/.env' ? 'TOKEN=abc' : 'ok')
    if (req.url === '/admin') return res.writeHead(302, { location: '/login' }).end()
    res.end(`<html><head><title>App</title></head><body><div id="root"></div><!-- ${req.url} --></body></html>`)
  })
  await new Promise<void>((resolve) => spa.listen(0, '127.0.0.1', resolve))
  spaOrigin = `http://127.0.0.1:${(spa.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await new Promise<void>((resolve) => spa.close(() => resolve()))
})

function guard(maxRequests = 1000, at = origin): Guard {
  const port = Number(new URL(at).port)
  return new Guard(
    {
      scope: { kind: 'origin', host: '127.0.0.1', origin: at, port },
      ratePerMin: 600,
      maxRequests,
      allowWriteMethods: false
    },
    instant
  )
}

describe('paths', () => {
  test('probes the built-in list and reports only answers that are not 404', async () => {
    const result = await paths({}, guard())
    expect(result.probed).toBe(new Set(COMMON_PATHS).size)
    expect(result.catchAll).toBeNull()
    expect(result.hits.find((hit) => hit.path === '/admin')).toMatchObject({
      status: 200,
      title: 'Admin console'
    })
    expect(result.hits.find((hit) => hit.path === '/login')).toMatchObject({
      status: 302,
      location: '/signin'
    })
    expect(result.hits.every((hit) => hit.status !== 404)).toBe(true)
    expect(result.missing).toBe(result.probed - result.hits.length)
    expect(result.budgetExhausted).toBe(false)
  })

  test('probes a custom name list and stops at the request budget', async () => {
    const custom = await paths({ names: ['admin', 'nope'] }, guard())
    expect(custom.probed).toBe(2)
    expect(custom.hits.map((hit) => hit.path)).toEqual(['/admin'])
    expect(custom.missing).toBe(1)

    const starved = await paths({ names: ['admin', 'login'] }, guard(1))
    expect(starved.probed).toBe(0)
    expect(starved.budgetExhausted).toBe(true)
  })

  test('leaves out answers that match what an unknown path gets', async () => {
    const result = await paths({ names: ['admin', '.env', 'dashboard', 'settings/profile'] }, guard(1000, spaOrigin))
    expect(result.catchAll).toMatchObject({ status: 200, matched: 2 })
    expect(result.hits.map((hit) => hit.path)).toEqual(['/admin', '/.env'])
  })

  test('keeps a short answer that differs from a short catch-all answer', async () => {
    const result = await paths({ base: `${spaOrigin}/bare/`, names: ['.env', 'admin'] }, guard(1000, spaOrigin))
    expect(result.catchAll).toMatchObject({ status: 200, matched: 1 })
    expect(result.hits.map((hit) => hit.path)).toEqual(['/bare/.env'])
  })

  test('compares past the shared head of large pages without a title', async () => {
    const result = await paths(
      { base: `${spaOrigin}/big/`, names: ['report', 'nothing', 'else'] },
      guard(1000, spaOrigin)
    )
    expect(result.catchAll).toMatchObject({ status: 200, matched: 2 })
    expect(result.hits.map((hit) => hit.path)).toEqual(['/big/report'])
  })

  test('resolves names under a base without a trailing slash', async () => {
    const result = await paths({ base: `${spaOrigin}/bare`, names: ['.env'] }, guard(1000, spaOrigin))
    expect(result.base).toBe(`${spaOrigin}/bare/`)
    expect(result.hits.map((hit) => hit.url)).toEqual([`${spaOrigin}/bare/.env`])
  })

  test('counts failed probes apart from missing paths and says when the catch-all check failed', async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      if (String(input).includes('/aegis-') || String(input).endsWith('/slow')) throw new TypeError('fetch failed')
      return fetch(input, init)
    }
    const result = await paths({ names: ['admin', 'slow', 'nope'] }, guard(), fetchImpl)
    expect(result.catchAllUnchecked).toBe(true)
    expect(result.failed).toBe(1)
    expect(result.missing).toBe(1)
    expect(result.hits.map((hit) => hit.path)).toEqual(['/admin'])
  })

  test('refuses names that resolve outside the scope', async () => {
    const result = await paths({ names: ['https://other.test/a', 'http://elsewhere.test/', 'admin'] }, guard())
    expect(result.refused).toBe(2)
    expect(result.hits.map((hit) => hit.url)).toEqual([`${origin}/admin`])
  })

  test('the built-in list leaves out paths that make the server do heavy work', () => {
    expect(COMMON_PATHS).not.toContain('actuator/heapdump')
    expect(COMMON_PATHS).not.toContain('cron')
  })

  test('refuses a base URL outside the scope', async () => {
    await expect(paths({ base: 'http://elsewhere.test/' }, guard())).rejects.toThrow(GuardError)
  })
})
