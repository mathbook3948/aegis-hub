import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect, type AddressInfo, type Socket } from 'node:net'
import { socketHost } from './nmap'

export interface HostProxy {
  port: number
  refused: string[]
  close(): Promise<void>
}

const MAX_REFUSED = 30

export async function startHostProxy(host: string): Promise<HostProxy> {
  const allowed = socketHost(host).toLowerCase()
  const refused: string[] = []
  const sockets = new Set<Socket>()
  const refuse = (what: string) => {
    if (refused.length < MAX_REFUSED) refused.push(what)
  }

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let url: URL
    try {
      url = new URL(req.url ?? '')
    } catch {
      res.writeHead(400).end()
      return
    }
    if (url.protocol !== 'http:' || socketHost(url.hostname).toLowerCase() !== allowed) {
      refuse(`${req.method} ${url.href}`)
      res.writeHead(403).end()
      return
    }
    const upstream = request(
      {
        host: socketHost(url.hostname),
        port: url.port || 80,
        method: req.method,
        path: url.pathname + url.search,
        headers: req.headers
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(res)
      }
    )
    upstream.on('error', () => res.writeHead(502).end())
    req.pipe(upstream)
  })

  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    sockets.add(client)
    client.on('close', () => sockets.delete(client))
    client.on('error', () => client.destroy())
    const target = parseAuthority(req.url ?? '')
    if (!target || target.host.toLowerCase() !== allowed) {
      refuse(`CONNECT ${req.url}`)
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    const upstream = connect({ host: target.host, port: target.port }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) upstream.write(head)
      upstream.pipe(client)
      client.pipe(upstream)
    })
    sockets.add(upstream)
    upstream.on('close', () => sockets.delete(upstream))
    upstream.on('error', () => client.destroy())
  })
  server.on('connection', (socket: Socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    port: (server.address() as AddressInfo).port,
    refused,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      })
  }
}

export function parseAuthority(authority: string): { host: string; port: number } | null {
  try {
    const url = new URL(`http://${authority}`)
    const port = Number(url.port || 443)
    if (url.username || url.password || url.pathname !== '/' || !Number.isInteger(port)) return null
    return { host: socketHost(url.hostname), port }
  } catch {
    return null
  }
}
