import { createServer, type AddressInfo, type Server } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { MAX_PORTS, nmap, socketHost, type PortProbe } from './nmap'

const instant: Clock = { now: () => 0, sleep: async () => undefined }
let banner: Server
let silent: Server
let closedPort: number

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))
}

beforeAll(async () => {
  banner = createServer((socket) => socket.end('SSH-2.0-demo\r\n'))
  silent = createServer(() => undefined)
  await Promise.all([listen(banner), listen(silent)])
  const spare = createServer()
  closedPort = await listen(spare)
  await new Promise<void>((resolve) => spare.close(() => resolve()))
})

afterAll(async () => {
  await new Promise<void>((resolve) => banner.close(() => resolve()))
  silent.unref()
  silent.close()
})

function guard(maxRequests = 10): Guard {
  return new Guard(
    { scope: { kind: 'host', host: '127.0.0.1' }, ratePerMin: 600, maxRequests, allowWriteMethods: false },
    instant
  )
}

describe('nmap', () => {
  test('reports open ports with their banner and closed ports', async () => {
    const bannerPort = (banner.address() as AddressInfo).port
    const result = await nmap({ ports: [bannerPort, closedPort], timeoutMs: 2000 }, guard())
    expect(result.ports).toEqual([
      { port: bannerPort, state: 'open', banner: 'SSH-2.0-demo' },
      { port: closedPort, state: 'closed', banner: '' }
    ])
  })

  test('an open port that says nothing is open with an empty banner', async () => {
    const port = (silent.address() as AddressInfo).port
    const result = await nmap({ ports: [port] }, guard())
    expect(result.ports[0]).toEqual({ port, state: 'open', banner: '' })
  })

  test('only ever probes the registered host', async () => {
    const hosts: string[] = []
    const probe: PortProbe = async (host, port) => {
      hosts.push(host)
      return { port, state: 'closed', banner: '' }
    }
    await nmap({ ports: [80, 443] }, guard(), probe)
    expect(hosts).toEqual(['127.0.0.1', '127.0.0.1'])
  })

  test('an origin target scans only its own port', async () => {
    const probed: number[] = []
    const probe: PortProbe = async (_host, port) => {
      probed.push(port)
      return { port, state: 'open', banner: '' }
    }
    const scoped = new Guard(
      {
        scope: { kind: 'origin', host: '127.0.0.1', origin: 'https://127.0.0.1', port: 443 },
        ratePerMin: 600,
        allowWriteMethods: false
      },
      instant
    )
    await nmap({}, scoped, probe)
    expect(probed).toEqual([443])
    await expect(nmap({ ports: [443, 8081] }, scoped, probe)).rejects.toThrow(/Port 8081 is outside/)
    expect(probed).toEqual([443])
  })

  test('each port spends one request and a used up budget keeps the ports already checked', async () => {
    const probe: PortProbe = async (_host, port) => ({ port, state: 'closed', banner: '' })
    const result = await nmap({ ports: [1, 2, 3] }, guard(2), probe)
    expect(result.ports.map((p) => p.port)).toEqual([1, 2])
    expect(result).toMatchObject({ budgetExhausted: true, stoppedEarly: expect.stringMatching(/budget of 2/) })
    await expect(nmap({ ports: [4] }, guard(0), probe)).rejects.toThrow(/budget of 0/)
  })

  test.each([[[0]], [[70_000]], [[1.5]], [[]], [Array.from({ length: MAX_PORTS + 1 }, (_, i) => i + 1)]])(
    'refuses the port list %j',
    async (ports) => {
      await expect(nmap({ ports }, guard())).rejects.toBeInstanceOf(GuardError)
    }
  )

  test('strips the brackets of an IPv6 host', () => {
    expect(socketHost('[::1]')).toBe('::1')
    expect(socketHost('app.example.com')).toBe('app.example.com')
  })
})
