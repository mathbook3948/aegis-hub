import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { COMMON_PATHS, paths } from './paths'

const instant: Clock = { now: () => 0, sleep: async () => undefined }
let server: Server
let origin: string

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/admin') return res.end('<html><head><title>Admin console</title></head></html>')
    if (req.url === '/login') return res.writeHead(302, { location: '/signin' }).end()
    res.writeHead(404).end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

function guard(maxRequests = 1000): Guard {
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

describe('paths', () => {
  test('probes the built-in list and reports only answers that are not 404', async () => {
    const result = await paths({}, guard())
    expect(result.probed).toBe(new Set(COMMON_PATHS).size)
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
    expect(starved.probed).toBe(1)
    expect(starved.budgetExhausted).toBe(true)
  })

  test('refuses a base URL outside the scope', async () => {
    await expect(paths({ base: 'http://elsewhere.test/' }, guard())).rejects.toThrow(GuardError)
  })
})
