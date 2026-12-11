import { BudgetExhaustedError, type Guard } from '../guard/guard'
import { scopeRoot, type Fetch } from './crawl'

export interface PathsInput {
  base?: string
  names?: string[]
  timeoutMs?: number
}

export interface PathHit {
  path: string
  status: number
  bytes: number
  location: string | null
  title: string
}

export interface PathsResult {
  base: string
  probed: number
  missing: number
  hits: PathHit[]
  budgetExhausted: boolean
}

export const COMMON_PATHS: string[] = [
  'admin',
  'admin/login',
  'admin/users',
  'admin.php',
  'login',
  'signup',
  'dashboard',
  'panel',
  'management',
  'wp-admin',
  'api',
  'api/docs',
  'api/v1',
  'api/config',
  'graphql',
  'swagger',
  'swagger.json',
  'swagger-ui.html',
  'openapi.json',
  'docs',
  'status',
  'health',
  'healthz',
  'metrics',
  'monitoring',
  'actuator',
  'actuator/health',
  'actuator/env',
  'actuator/heapdump',
  '.env',
  'config.json',
  'config.php',
  'web.config',
  'backup',
  'backup.zip',
  'backups',
  'dump',
  'dump.sql',
  'db.sql',
  'uploads',
  'upload',
  'files',
  'downloads',
  'static',
  'assets',
  'media',
  'js',
  'temp',
  'test',
  'staging',
  'old',
  'archive',
  'private',
  'secret',
  'internal',
  'cron',
  'webhook',
  'webhooks',
  'payments',
  'billing',
  'cart',
  'checkout',
  'orders',
  'users',
  'search',
  'logs',
  'error.log',
  'access.log',
  'reports',
  'readme.txt',
  'README.md',
  'changelog',
  '.git/HEAD',
  '.git/config',
  '.DS_Store',
  'package.json',
  'composer.json',
  'phpinfo.php',
  'info.php',
  'server-status',
  '.well-known/security.txt',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
  '.htaccess',
  '.htpasswd',
  'oauth',
  'token',
  'jwks.json',
  'jwt',
  'callback',
  'Dockerfile',
  'docker-compose.yml',
  'requirements.txt',
  'Gemfile',
  '.well-known/openid-configuration',
  'clientaccesspolicy.xml',
  'index.bak',
  'user/login'
]

const MAX_NAMES = 100
const PEEK_BYTES = 4096
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000

export async function paths(
  input: PathsInput,
  guard: Guard,
  fetchImpl: Fetch = fetch,
  signal?: AbortSignal
): Promise<PathsResult> {
  const base = guard.check(input.base ?? scopeRoot(guard), 'GET')
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS)
  const names = (input.names ?? COMMON_PATHS)
    .map((raw) => raw.trim().replace(/^\/+/, ''))
    .filter((name) => name !== '')
    .slice(0, MAX_NAMES)
  const unique = [...new Set(names)]
  const hits: PathHit[] = []
  let missing = 0
  let budgetExhausted = false
  let probed = 0
  for (const name of unique) {
    const url = new URL(name, base)
    try {
      await guard.acquire(signal)
    } catch (error) {
      if (!(error instanceof BudgetExhaustedError)) throw error
      budgetExhausted = true
      break
    }
    probed += 1
    let response: Response
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
      })
    } catch {
      missing += 1
      continue
    }
    if (response.status === 404) {
      missing += 1
      await response.body?.cancel()
      continue
    }
    const body = await readCapped(response, PEEK_BYTES)
    hits.push({
      path: `/${name}`,
      status: response.status,
      bytes: body.length,
      location: response.headers.get('location'),
      title: titleOf(body)
    })
  }
  return { base: base.href, probed, missing, hits, budgetExhausted }
}

async function readCapped(response: Response, cap: number): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    chunks.push(value)
    if (size >= cap) {
      await reader.cancel()
      break
    }
  }
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, cap))
}

function titleOf(body: string): string {
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? ''
  return title.trim().replace(/\s+/g, ' ').slice(0, 120)
}
