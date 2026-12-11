import { randomUUID } from 'node:crypto'
import { BudgetExhaustedError, GuardError, type Guard } from '../guard/guard'
import { readCapped, scopeRoot, titleOf, type Fetch } from './crawl'

export interface PathsInput {
  base?: string
  names?: string[]
  timeoutMs?: number
}

export interface PathHit {
  path: string
  url: string
  status: number
  bytes: number
  location: string | null
  title: string
}

export interface PathsResult {
  base: string
  probed: number
  missing: number
  failed: number
  refused: number
  catchAll: CatchAll | null
  catchAllUnchecked: boolean
  hits: PathHit[]
  budgetExhausted: boolean
}

export interface CatchAll {
  status: number
  bytes: number
  matched: number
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
const PEEK_BYTES = 64 * 1024
const LOOSE_MATCH_CHARS = 512
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000

interface Answer {
  status: number
  location: string | null
  bytes: number
  body: string
}

export async function paths(
  input: PathsInput,
  guard: Guard,
  fetchImpl: Fetch = fetch,
  signal?: AbortSignal
): Promise<PathsResult> {
  const given = guard.check(input.base ?? scopeRoot(guard), 'GET')
  const base = given.pathname.endsWith('/') ? given : new URL(`${given.pathname}/`, given)
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS)
  const names = (input.names ?? COMMON_PATHS)
    .map((raw) => raw.trim().replace(/^\/+/, ''))
    .filter((name) => name !== '')
    .slice(0, MAX_NAMES)
  const unique = [...new Set(names)]
  const hits: PathHit[] = []
  let missing = 0
  let failed = 0
  let refused = 0
  let catchAllUnchecked = false
  let probed = 0
  let baseline: { path: string; answer: Answer } | null = null
  let matched = 0

  const probe = async (url: URL): Promise<Answer | null> => {
    await guard.acquire(signal)
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
      })
      if (response.status === 404) {
        await response.body?.cancel()
        return { status: 404, location: null, bytes: 0, body: '' }
      }
      const body = await readCapped(response, PEEK_BYTES)
      const length = Number(response.headers.get('content-length'))
      return {
        status: response.status,
        location: response.headers.get('location'),
        bytes: Number.isFinite(length) && length > body.length ? length : body.length,
        body
      }
    } catch (error) {
      if (signal?.aborted) throw error
      return null
    }
  }

  try {
    const unknown = new URL(`aegis-${randomUUID()}`, base)
    const reference = await probe(unknown)
    if (reference === null) catchAllUnchecked = true
    else if (reference.status !== 404) baseline = { path: unknown.pathname, answer: reference }
    for (const name of unique) {
      let url: URL
      try {
        url = guard.check(new URL(name, base).href, 'GET')
      } catch (error) {
        if (!(error instanceof GuardError)) throw error
        refused += 1
        continue
      }
      const answer = await probe(url)
      probed += 1
      if (answer === null) {
        failed += 1
        continue
      }
      if (answer.status === 404) {
        missing += 1
        continue
      }
      if (baseline !== null && sameAnswer(answer, url.pathname, baseline.answer, baseline.path)) {
        matched += 1
        continue
      }
      hits.push({
        path: url.pathname,
        url: url.href,
        status: answer.status,
        bytes: answer.bytes,
        location: answer.location,
        title: titleOf(answer.body)
      })
    }
  } catch (error) {
    if (!(error instanceof BudgetExhaustedError)) throw error
    return result(true)
  }
  return result(false)

  function result(budgetExhausted: boolean): PathsResult {
    const catchAll =
      baseline === null ? null : { status: baseline.answer.status, bytes: baseline.answer.bytes, matched }
    return { base: base.href, probed, missing, failed, refused, catchAll, catchAllUnchecked, hits, budgetExhausted }
  }
}

function sameAnswer(answer: Answer, path: string, baseline: Answer, baselinePath: string): boolean {
  if (answer.status !== baseline.status) return false
  const mask = (text: string | null, probed: string) => (text ?? '').split(probed).join('\u0000')
  if (mask(answer.location, path) !== mask(baseline.location, baselinePath)) return false
  const body = mask(answer.body, path)
  const reference = mask(baseline.body, baselinePath)
  if (body === reference) return true
  if (reference.length < LOOSE_MATCH_CHARS) return false
  const slack = Math.max(32, reference.length * 0.02)
  return titleOf(body) === titleOf(reference) && Math.abs(body.length - reference.length) <= slack
}
