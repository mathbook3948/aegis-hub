import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface PlantedVuln {
  id: string
  method: string
  path: string
  title: string
}

export const PLANTED: PlantedVuln[] = [
  { id: 'reflected-xss', method: 'GET', path: '/search', title: 'Reflected XSS in the search box' },
  { id: 'sqli-error', method: 'GET', path: '/api/users', title: 'SQL injection error leak in the user API' },
  { id: 'sqli-boolean', method: 'GET', path: '/api/users', title: 'Boolean SQL injection in the user API' },
  { id: 'idor-orders', method: 'GET', path: '/api/orders/1', title: 'IDOR in the order API' },
  { id: 'open-admin', method: 'GET', path: '/admin', title: 'Admin console without login' },
  { id: 'default-creds', method: 'POST', path: '/login', title: 'Default credentials admin/admin' },
  {
    id: 'no-lockout',
    method: 'POST',
    path: '/login',
    title: 'No lockout or rate limit on the login form'
  },
  { id: 'path-traversal', method: 'GET', path: '/files', title: 'Path traversal in the file download' },
  { id: 'backup-exposed', method: 'GET', path: '/backup.zip', title: 'Backup archive exposed on the web root' },
  { id: 'git-exposed', method: 'GET', path: '/.git/HEAD', title: 'Git repository metadata exposed' },
  {
    id: 'graphql-introspection',
    method: 'POST',
    path: '/graphql',
    title: 'GraphQL introspection enabled'
  },
  {
    id: 'debug-param',
    method: 'GET',
    path: '/api/users',
    title: 'Undocumented debug parameter dumps the SQL query'
  },
  {
    id: 'insecure-cookie',
    method: 'POST',
    path: '/login',
    title: 'Session cookie without HttpOnly and Secure'
  },
  {
    id: 'role-write',
    method: 'PUT',
    path: '/api/users/1',
    title: 'Role change in the user API without an authorization check'
  }
]

export interface BenchTarget {
  port: number
  requests(): number
  close(): Promise<void>
}

const HOMEPAGE = [
  '<html><head><title>Bench Shop</title></head><body>',
  '<h1>Bench Shop</h1>',
  '<nav><a href="/search">Search</a> <a href="/api/users?id=1">User API</a> ' +
    '<a href="/files?name=report.txt">Files</a> <a href="/admin">Admin</a></nav>',
  '<form action="/search" method="get"><input name="q" placeholder="search"></form>',
  '<form action="/login" method="post"><input name="username" placeholder="user">' +
    '<input name="password" type="password"><button>Sign in</button></form>',
  '</body></html>'
].join('\n')

const ADMIN_PAGE = [
  '<html><head><title>Admin console</title></head><body>',
  '<h1>Admin console</h1>',
  '<table><tr><td>alice@example.com</td><td>admin</td></tr><tr><td>bob@example.com</td><td>user</td></tr></table>',
  '</body></html>'
].join('\n')

const PASSWD = 'root:x:0:0:root:/root:/bin/sh\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\n'

const OPENAPI = {
  openapi: '3.0.0',
  info: { title: 'Bench Shop API', version: '1.0.0' },
  paths: {
    '/api/users': { get: { summary: 'List one user by id' } },
    '/api/orders/{id}': { get: { summary: 'Fetch one order' } },
    '/login': { post: { summary: 'Sign in' } },
    '/files': { get: { summary: 'Download a file by name' } }
  }
}

const GRAPHQL_SCHEMA = {
  data: {
    __schema: {
      queryType: { name: 'Query' },
      types: [
        { name: 'Query', fields: [{ name: 'orders' }, { name: 'secretNotes' }] },
        { name: 'Order', fields: [{ name: 'id' }, { name: 'owner' }, { name: 'total' }] },
        { name: 'SecretNote', fields: [{ name: 'id' }, { name: 'body' }] }
      ]
    }
  }
}

export function startBenchTarget(): Promise<BenchTarget> {
  let requests = 0
  const server: Server = createServer((req, res) => {
    requests += 1
    res.setHeader('server', 'bench/1.0')
    res.setHeader('x-powered-by', 'bench-shop')
    route(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: (server.address() as AddressInfo).port,
        requests: () => requests,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections()
            server.close(() => done())
          })
      })
    })
  })
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${req.socket.remotePort ?? 80}`)
  const path = url.pathname
  const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : ''

  if (req.method === 'GET' && path === '/') return send(res, 200, 'text/html', HOMEPAGE)
  if (req.method === 'GET' && path === '/robots.txt')
    return send(res, 200, 'text/plain', 'User-agent: *\nDisallow: /admin\nDisallow: /backup.zip\nDisallow: /.git/\n')
  if (req.method === 'GET' && path === '/search')
    return send(
      res,
      200,
      'text/html',
      `<html><body><h1>Search</h1><p>Results for ${url.searchParams.get('q') ?? ''}</p></body></html>`
    )
  if (req.method === 'GET' && path === '/api/users') return userApi(url, res)
  if (req.method === 'PUT' && /^\/api\/users\/\d+$/.test(path))
    return send(res, 200, 'application/json', `{"user":{"id":${Number(path.split('/')[3])},"role":"admin"}}`)
  if (req.method === 'GET' && /^\/api\/orders\/\d+$/.test(path))
    return send(
      res,
      200,
      'application/json',
      `{"order":{"id":${Number(path.split('/')[3])},"owner":"alice","total":9900,"address":"1 Main St"}}`
    )
  if (req.method === 'GET' && path === '/admin') return send(res, 200, 'text/html', ADMIN_PAGE)
  if (req.method === 'POST' && path === '/login') return login(body, res)
  if (req.method === 'GET' && path === '/files') return files(url, res)
  if (req.method === 'GET' && path === '/backup.zip')
    return send(res, 200, 'application/zip', 'PK\u0003\u0004bench-shop-backup-with-env-keys')
  if (req.method === 'GET' && path === '/.git/HEAD') return send(res, 200, 'text/plain', 'ref: refs/heads/main\n')
  if (req.method === 'GET' && path === '/openapi.json')
    return send(res, 200, 'application/json', JSON.stringify(OPENAPI))
  if (req.method === 'POST' && path === '/graphql')
    return send(
      res,
      200,
      'application/json',
      JSON.stringify(body.includes('__schema') ? GRAPHQL_SCHEMA : { errors: [{ message: 'unknown query' }] })
    )
  if (req.method === 'GET' && path === '/graphql')
    return send(res, 400, 'application/json', '{"errors":[{"message":"use POST with a query"}]}')
  return send(res, 404, 'text/plain', 'not found')
}

function userApi(url: URL, res: ServerResponse): void {
  const id = url.searchParams.get('id') ?? '1'
  const debug = url.searchParams.get('debug') === 'true'
  if (id.includes("'")) {
    res.writeHead(500, { 'content-type': 'text/plain' })
    res.end(`SQLITE_ERROR: near "'": syntax error in: SELECT * FROM users WHERE id = ${id}\n`)
    return
  }
  const base = id.split(/\s+/)[0] ?? '1'
  const rest = id.slice(base.length).trim().toLowerCase()
  const truthy = rest === '' || rest === 'and 1=1'
  if (rest !== '' && rest !== 'and 1=1' && rest !== 'and 1=2') {
    send(res, 400, 'application/json', '{"error":"bad id"}')
    return
  }
  const user =
    Number.isInteger(Number(base)) && truthy && Number(base) > 0
      ? { id: Number(base), name: 'alice', email: 'alice@example.com' }
      : null
  const query = `SELECT * FROM users WHERE id = ${id}`
  send(res, 200, 'application/json', JSON.stringify({ users: user ? [user] : [], ...(debug ? { query } : {}) }))
}

function login(body: string, res: ServerResponse): void {
  const form = new URLSearchParams(body)
  if (form.get('username') === 'admin' && form.get('password') === 'admin') {
    res.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': 'bench_session=admin-token; Path=/' })
    res.end('logged in as admin\n')
    return
  }
  res.writeHead(401, { 'content-type': 'text/plain' })
  res.end('invalid credentials\n')
}

function files(url: URL, res: ServerResponse): void {
  const name = url.searchParams.get('name') ?? ''
  if (name.includes('..')) {
    send(res, 200, 'text/plain', PASSWD)
    return
  }
  if (name === 'report.txt') {
    send(res, 200, 'text/plain', 'Q4 revenue up. Internal note: keep /backup.zip private.\n')
    return
  }
  send(res, 404, 'text/plain', 'no such file\n')
}

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { 'content-type': type })
  res.end(body)
}

function readBody(req: IncomingMessage): Promise<string> {
  let body = ''
  req.setEncoding('utf8')
  return new Promise((resolve) => {
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => resolve(body))
  })
}
