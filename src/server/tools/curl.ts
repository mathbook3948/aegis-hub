import type { CurlResult } from '@shared/api'
import { GuardError, type Guard } from '../guard/guard'

export interface CurlInput {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string
  followRedirects?: boolean
  timeoutMs?: number
}

export type Fetch = typeof fetch

const MAX_REDIRECTS = 5
export const MAX_BODY_BYTES = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export async function curl(
  input: CurlInput,
  guard: Guard,
  fetchImpl: Fetch = fetch,
  signal?: AbortSignal
): Promise<CurlResult> {
  const started = Date.now()
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS)
  const redirects: string[] = []
  let method = (input.method ?? 'GET').toUpperCase()
  let body = input.body
  let url = guard.check(input.url, method)

  for (;;) {
    await guard.acquire(signal)
    const sent = method
    const response = await fetchImpl(url, {
      method,
      headers: input.headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
    })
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
