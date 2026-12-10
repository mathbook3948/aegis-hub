import { createServer, get, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { parseAuthority, startHostProxy } from './host-proxy'

let site: Server
let sitePort: number

beforeAll(async () => {
  site = createServer((req, res) => res.end(`site ${req.method} ${req.url}`))
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  sitePort = (site.address() as AddressInfo).port
})

afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())))

function viaProxy(proxyPort: number, url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port: proxyPort, path: url, headers: { host: new URL(url).host } }, (res) => {
      let body = ''
      res.on('data', (chunk: Buffer) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    }).on('error', reject)
  })
}

function tunnel(proxyPort: number, authority: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: proxyPort }, () =>
      socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`)
    )
    socket.once('data', (chunk: Buffer) => {
      resolve(chunk.toString().split('\r\n')[0])
      socket.destroy()
    })
    socket.on('error', reject)
  })
}

describe('host proxy', () => {
  test('forwards plain http to the registered host only', async () => {
    const proxy = await startHostProxy({ kind: 'host', host: '127.0.0.1' })
    try {
      expect(await viaProxy(proxy.port, `http://127.0.0.1:${sitePort}/a?b=1`)).toEqual({
        status: 200,
        body: 'site GET /a?b=1'
      })
      expect((await viaProxy(proxy.port, `http://localhost:${sitePort}/`)).status).toBe(403)
      expect(proxy.refused).toEqual([`GET http://localhost:${sitePort}/`])
    } finally {
      await proxy.close()
    }
  })

  test('opens tunnels to the registered host only', async () => {
    const proxy = await startHostProxy({ kind: 'host', host: '127.0.0.1' })
    try {
      expect(await tunnel(proxy.port, `127.0.0.1:${sitePort}`)).toBe('HTTP/1.1 200 Connection Established')
      expect(await tunnel(proxy.port, `localhost:${sitePort}`)).toBe('HTTP/1.1 403 Forbidden')
      expect(await tunnel(proxy.port, '169.254.169.254:80')).toBe('HTTP/1.1 403 Forbidden')
    } finally {
      await proxy.close()
    }
  })

  test('keeps an origin target to its own port', async () => {
    const origin = `http://127.0.0.1:${sitePort}`
    const proxy = await startHostProxy({ kind: 'origin', host: '127.0.0.1', origin, port: sitePort })
    try {
      expect((await viaProxy(proxy.port, `${origin}/a`)).status).toBe(200)
      expect((await viaProxy(proxy.port, 'http://127.0.0.1:1/')).status).toBe(403)
      expect(await tunnel(proxy.port, `127.0.0.1:${sitePort}`)).toBe('HTTP/1.1 403 Forbidden')
    } finally {
      await proxy.close()
    }
    const secure = await startHostProxy({
      kind: 'origin',
      host: '127.0.0.1',
      origin: `https://127.0.0.1:${sitePort}`,
      port: sitePort
    })
    try {
      expect(await tunnel(secure.port, `127.0.0.1:${sitePort}`)).toBe('HTTP/1.1 200 Connection Established')
      expect(await tunnel(secure.port, '127.0.0.1:1')).toBe('HTTP/1.1 403 Forbidden')
    } finally {
      await secure.close()
    }
  })

  test('parses CONNECT authorities including IPv6', () => {
    expect(parseAuthority('[::1]:8443')).toEqual({ host: '::1', port: 8443 })
    expect(parseAuthority('app.example.com')).toEqual({ host: 'app.example.com', port: 443 })
    expect(parseAuthority('app.example.com:80')).toEqual({ host: 'app.example.com', port: 80 })
    expect(parseAuthority('user@app.example.com:443')).toBeNull()
  })
})
