import type { CurlResult } from '@shared/api'
import { GuardError, type Guard } from '../guard/guard'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export interface CurlInput {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string
  followRedirects?: boolean
  cookies?: boolean
  timeoutMs?: number
}

export type Fetch = typeof fetch

export type CookieJar = Map<string, string>

const MAX_REDIRECTS = 5
export const MAX_BODY_BYTES = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const RAW_ONLY_HEADERS = new Set(['upgrade', 'transfer-encoding', 'keep-alive', 'expect'])

export async function curl(
  input: CurlInput,
  guard: Guard,
  fetchImpl: Fetch = fetch,
  signal?: AbortSignal,
  jar: CookieJar = new Map()
): Promise<CurlResult> {
  const useJar = input.cookies !== false
  const started = Date.now()
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS)
  const redirects: string[] = []
  let method = (input.method ?? 'GET').toUpperCase()
  let body = input.body
  let url = guard.check(input.url, method)
  const rawOnly = Object.keys(input.headers ?? {}).find((name) => RAW_ONLY_HEADERS.has(name.toLowerCase()))
  if (rawOnly !== undefined) throw new AppError(message('tool.curl_raw_header', { header: rawOnly }))

  for (;;) {
    await guard.acquire(signal)
    const sent = method
    const response = await fetchImpl(url, {
      method,
      headers: useJar ? withCookies(input.headers ?? {}, jar) : input.headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
    }).catch((error: unknown) => {
      const cause = error instanceof TypeError && error.cause instanceof Error ? error.cause.message : null
      throw cause === null ? error : new AppError(message('tool.fetch_failed', { detail: cause }))
    })
    if (useJar) storeCookies(jar, response.headers.getSetCookie())
    const location = response.headers.get('location')
    const follow = input.followRedirects !== false && REDIRECT_STATUSES.has(response.status) && location
    if (follow && redirects.length < MAX_REDIRECTS) {
      const next = new URL(location, url).href
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      try {
        url = guard.check(next, method)
      } catch (error) {
        if (!(error instanceof GuardError)) throw error
        await response.body?.cancel()
        return finish(response, url, sent, redirects, started, '', false, next)
      }
      await response.body?.cancel()
      redirects.push(next)
      continue
    }
    const { text, truncated } = await readLimited(response)
    return finish(response, url, sent, redirects, started, text, truncated, null)
  }
}

function withCookies(headers: Record<string, string>, jar: CookieJar): Record<string, string> {
  const name = Object.keys(headers).find((key) => key.toLowerCase() === 'cookie')
  const merged = new Map(jar)
  for (const pair of (name ? headers[name] : '').split(';')) {
    const eq = pair.indexOf('=')
    if (eq > 0) merged.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
  }
  if (merged.size === 0) return headers
  const rest = Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name))
  return { ...rest, Cookie: [...merged].map(([key, value]) => `${key}=${value}`).join('; ') }
}

function storeCookies(jar: CookieJar, setCookies: string[]): void {
  for (const line of setCookies) {
    const [pair = '', ...attributes] = line.split(';')
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const name = pair.slice(0, eq).trim()
    const value = pair.slice(eq + 1).trim()
    const expired = attributes.some((attr) => {
      const [key = '', raw = ''] = attr.split('=').map((part) => part.trim())
      if (key.toLowerCase() === 'max-age') return raw !== '' && Number(raw) <= 0
      if (key.toLowerCase() === 'expires') return Date.parse(raw) <= Date.now()
      return false
    })
    if (expired) jar.delete(name)
    else jar.set(name, value)
  }
}

function finish(
  response: Response,
  url: URL,
  method: string,
  redirects: string[],
  started: number,
  body: string,
  truncated: boolean,
  blockedRedirect: string | null
): CurlResult {
  return {
    url: url.href,
    method,
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body,
    truncated,
    redirects,
    blockedRedirect,
    durationMs: Date.now() - started
  }
}

async function readLimited(response: Response): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: '', truncated: false }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let truncated = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    const room = MAX_BODY_BYTES - size
    if (value.byteLength >= room) {
      chunks.push(value.subarray(0, room))
      size += room
      truncated = value.byteLength > room
      if (!truncated) {
        const rest = await reader.read()
        truncated = !rest.done
      }
      await reader.cancel()
      break
    }
    chunks.push(value)
    size += value.byteLength
  }
  const joined = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { text: new TextDecoder().decode(joined), truncated }
}
