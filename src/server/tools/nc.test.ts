import { createServer, type AddressInfo, type Server } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { nc, ncText } from './nc'

const instant: Clock = { now: () => 0, sleep: async () => undefined }
let echo: Server
let banner: Server
let echoPort: number
let bannerPort: number

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))
}

beforeAll(async () => {
  echo = createServer((socket) =>
    socket.once('data', (chunk: Buffer) =>
      socket.end(Buffer.concat([Buffer.from('echo:'), chunk, Buffer.from([0, 1])]))
    )
  )
  banner = createServer((socket) => socket.end('220 mail ready\r\n'))
  ;[echoPort, bannerPort] = await Promise.all([listen(echo), listen(banner)])
})

afterAll(async () => {
  await Promise.all([echo, banner].map((s) => new Promise<void>((resolve) => s.close(() => resolve()))))
})

function hostGuard(): Guard {
  return new Guard({ scope: { kind: 'host', host: '127.0.0.1' }, ratePerMin: 600, allowWriteMethods: false }, instant)
}

describe('nc', () => {
  test('sends data and returns the reply with control bytes escaped', async () => {
    const result = await nc({ port: echoPort, data: 'GET / HTTP/1.0\r\n\r\n' }, hostGuard())
    expect(result.end).toBe('closed')
    expect(result.received).toBe('echo:GET / HTTP/1.0\r\n\r\n\\x00\\x01')
    expect(ncText(result)).toContain(`tcp 127.0.0.1:${echoPort}, sent 18 bytes`)
  })

  test('reads a banner without sending anything', async () => {
    const result = await nc({ port: bannerPort }, hostGuard())
    expect(result.received).toBe('220 mail ready\r\n')
    expect(result.sent).toBe(0)
  })

  test('only connects to the port of a URL target', async () => {
    const g = new Guard(
      {
        scope: { kind: 'origin', host: '127.0.0.1', origin: `http://127.0.0.1:${bannerPort}`, port: bannerPort },
        ratePerMin: 600,
        allowWriteMethods: false
      },
      instant
    )
    await expect(nc({ port: echoPort }, g)).rejects.toThrow(GuardError)
    const result = await nc({}, g)
    expect(result).toMatchObject({ port: bannerPort, tls: false, received: '220 mail ready\r\n' })
  })

  test('refuses write requests in the raw data unless the target allows write methods', async () => {
    const pipelined = 'GET /a HTTP/1.1\r\nHost: x\r\n\r\nDELETE /api/secrets HTTP/1.1\r\nHost: x\r\n\r\n'
    await expect(nc({ port: echoPort, data: pipelined }, hostGuard())).rejects.toThrow('DELETE is not enabled')
    await expect(nc({ port: echoPort, data: 'patch /x http/1.1\n\n' }, hostGuard())).rejects.toThrow(GuardError)
    await expect(nc({ port: echoPort, data: 'MOVE /a HTTP/1.1\r\n\r\n' }, hostGuard())).rejects.toThrow('MOVE')
    await expect(nc({ port: echoPort, data: 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n' }, hostGuard())).rejects.toThrow('PRI')
    const writable = new Guard(
      { scope: { kind: 'host', host: '127.0.0.1' }, ratePerMin: 600, allowWriteMethods: true },
      instant
    )
    const result = await nc({ port: echoPort, data: pipelined }, writable)
    expect(result.end).toBe('closed')
  })

  test('needs a port for a host target', async () => {
    await expect(nc({}, hostGuard())).rejects.toThrow(GuardError)
  })
})
