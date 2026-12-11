import type { Guard } from '../guard/guard'
import { type CookieJar, curl, type Fetch } from './curl'

export interface LinkfinderInput {
  url: string
  timeoutMs?: number
}

export interface LinkfinderResult {
  url: string
  status: number
  bytes: number
  truncated: boolean
  endpoints: string[]
  outside: string[]
}

const MAX_ENDPOINTS = 300
const MAX_OUTSIDE = 30
const QUOTED =
  /["'`]((?:https?:)?\/\/[^"'`\s<>]{3,}|\.{0,2}\/[\w.~/{}:$%-]*[\w/{}-]|(?:api|v\d+|graphql|rest|rpc|ajax)\/[\w.~/{}-]*|[\w-]+\/[\w.~/{}-]+\.(?:php|aspx?|jsp|json|action|html?|js|xml|do))(?:\?[^"'`\s]*)?["'`]/g
const STATIC = /\.(?:png|jpe?g|gif|svg|ico|webp|avif|css|woff2?|ttf|eot|otf|mp4|webm|mp3|wav|map)$/i
const NOT_A_PATH = /^\/[*/]|\/\/$/

export function extractEndpoints(source: string, base: string): string[] {
  const found = new Set<string>()
  for (const match of source.matchAll(QUOTED)) {
    const raw = match[1]
    if (raw === undefined || NOT_A_PATH.test(raw)) continue
    let url: URL
    try {
      url = new URL(raw, base)
    } catch {
      continue
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || STATIC.test(url.pathname)) continue
    found.add(`${url.origin}${url.pathname}`)
  }
  return [...found]
}

export async function linkfinder(
  input: LinkfinderInput,
  guard: Guard,
  inScope: (url: string) => boolean,
  fetchImpl?: Fetch,
  signal?: AbortSignal,
  jar?: CookieJar
): Promise<LinkfinderResult> {
  const response = await curl(
    { url: input.url, followRedirects: true, timeoutMs: input.timeoutMs },
    guard,
    fetchImpl,
    signal,
    jar
  )
  const all = extractEndpoints(response.body, response.url)
  return {
    url: response.url,
    status: response.status,
    bytes: response.body.length,
    truncated: response.truncated,
    endpoints: all.filter(inScope).slice(0, MAX_ENDPOINTS),
    outside: all.filter((url) => !inScope(url)).slice(0, MAX_OUTSIDE)
  }
}
