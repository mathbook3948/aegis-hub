import { BudgetExhaustedError, GuardError, type Guard } from '../guard/guard'

export interface CrawlInput {
  start?: string
  maxPages?: number
  timeoutMs?: number
}

export interface CrawlPage {
  url: string
  status: number
  title: string
}

export interface CrawlRoute {
  method: string
  url: string
  params: string[]
}

export interface CrawlResult {
  pages: CrawlPage[]
  routes: CrawlRoute[]
  scripts: string[]
  skipped: number
  avoided: number
  failed: number
  budgetExhausted: boolean
}

export type Fetch = typeof fetch

const MAX_PAGES = 50
const DEFAULT_PAGES = 20
const MAX_REDIRECTS = 3
const PAGE_BYTES = 200 * 1024
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const UNSAFE_LINK = /(?:^|[/_-])(?:log-?out|sign-?out|logoff|delete|remove|destroy|unsubscribe|reset)(?:$|[/_.-])/i

export function scopeRoot(guard: Guard): string {
  const { scope } = guard.policy
  return scope.kind === 'origin' ? `${scope.origin}/` : `http://${scope.host}/`
}

export async function crawl(
  input: CrawlInput,
  guard: Guard,
  fetchImpl: Fetch = fetch,
  signal?: AbortSignal
): Promise<CrawlResult> {
  const maxPages = Math.min(Math.max(Math.floor(input.maxPages ?? DEFAULT_PAGES), 1), MAX_PAGES)
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS)
  const start = guard.check(input.start ?? scopeRoot(guard), 'GET')
  const queue: URL[] = [stripQuery(start)]
  const seen = new Set<string>()
  const pages: CrawlPage[] = []
  const routeParams = new Map<string, Set<string>>()
  const scripts: string[] = []
  let skipped = 0
  let avoided = 0
  let failed = 0
  let budgetExhausted = false
  const outside = new Set<string>()

  const addRoute = (method: string, url: URL, params: string[] = []) => {
    const key = `${method} ${url.origin}${url.pathname}`
    let known = routeParams.get(key)
    if (!known) {
      known = new Set()
      routeParams.set(key, known)
    }
    for (const name of params) known.add(name)
  }

  while (queue.length > 0 && pages.length < maxPages) {
    const url = queue.shift()
    if (url === undefined) break
    const key = url.href
    if (seen.has(key)) continue
    seen.add(key)
    let current = url
    let status = 0
    let body = ''
    let duplicate = false
    try {
      for (let hop = 0; ; hop++) {
        await guard.acquire(signal)
        const response = await fetchImpl(current, {
          method: 'GET',
          redirect: 'manual',
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
        })
        status = response.status
        const location = response.headers.get('location')
        const next = location && hop < MAX_REDIRECTS ? resolve(current, location) : null
        if (REDIRECT_STATUSES.has(response.status) && next !== null) {
          await response.body?.cancel()
          const target = stripQuery(next)
          if (!inScope(guard, target)) {
            skipped += 1
            break
          }
          current = target
          if (seen.has(current.href)) {
            duplicate = true
            break
          }
          seen.add(current.href)
          continue
        }
        body = await readCapped(response, PAGE_BYTES)
        break
      }
    } catch (error) {
      if (error instanceof BudgetExhaustedError) {
        budgetExhausted = true
        break
      }
      if (error instanceof GuardError) {
        skipped += 1
        continue
      }
      if (signal?.aborted) throw error
      failed += 1
      continue
    }
    if (duplicate) continue
    const title = titleOf(body)
    pages.push({ url: current.href, status, title })
    addRoute('GET', current)
    for (const href of matchAttr(body, 'a', 'href')) {
      const resolved = resolve(current, href)
      if (resolved === null) continue
      const bare = stripQuery(resolved)
      if (seen.has(bare.href) || outside.has(bare.href) || queue.some((queued) => queued.href === bare.href)) continue
      if (!inScope(guard, bare)) {
        outside.add(bare.href)
        skipped += 1
        continue
      }
      if (UNSAFE_LINK.test(bare.pathname)) {
        seen.add(bare.href)
        avoided += 1
        continue
      }
      queue.push(bare)
    }
    for (const form of formsOf(body)) {
      const target = resolve(current, form.action === '' ? current.href : form.action)
      if (target === null) continue
      if (!inScope(guard, target)) {
        skipped += 1
        continue
      }
      addRoute(form.method, target, form.params)
      const bare = stripQuery(target)
      if (form.method === 'GET' && !seen.has(bare.href) && !UNSAFE_LINK.test(bare.pathname)) queue.push(bare)
    }
    for (const src of matchAttr(body, 'script', 'src')) {
      const resolved = resolve(current, src)
      if (resolved !== null && !scripts.includes(resolved.href)) scripts.push(resolved.href)
    }
  }
  const routes: CrawlRoute[] = [...routeParams.entries()].map(([key, names]) => {
    const space = key.indexOf(' ')
    return { method: key.slice(0, space), url: key.slice(space + 1), params: [...names] }
  })
  return { pages, routes, scripts, skipped, avoided, failed, budgetExhausted }
}

function stripQuery(url: URL): URL {
  return new URL(`${url.origin}${url.pathname}`)
}

function inScope(guard: Guard, url: URL): boolean {
  try {
    guard.check(url.href, 'GET')
    return true
  } catch {
    return false
  }
}

function resolve(base: URL, raw: string): URL | null {
  try {
    return new URL(raw, base)
  } catch {
    return null
  }
}

function matchAttr(body: string, tag: string, attr: string): string[] {
  const pattern = new RegExp(`<${tag}\\b[^>]*\\s${attr}\\s*=\\s*["']([^"']+)["']`, 'gi')
  return [...body.matchAll(pattern)]
    .map((match) => (match[1] ?? '').split('#')[0]?.trim() ?? '')
    .filter((value) => value !== '')
}

interface FormInfo {
  action: string
  method: string
  params: string[]
}

function formsOf(body: string): FormInfo[] {
  const forms: FormInfo[] = []
  for (const match of body.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const attrs = match[1] ?? ''
    const inner = match[2] ?? ''
    const action = /action=["']([^"'#]*)["']/i.exec(attrs)?.[1] ?? ''
    const method = (/method=["']([^"']+)["']/i.exec(attrs)?.[1] ?? 'get').toLowerCase() === 'post' ? 'POST' : 'GET'
    const params = [...inner.matchAll(/<(?:input|select|textarea)\b[^>]*\bname=["']([^"']+)["']/gi)]
      .map((field) => field[1]?.trim() ?? '')
      .filter((name) => name !== '')
    forms.push({ action, method, params })
  }
  return forms
}

export function titleOf(body: string): string {
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? ''
  return title.trim().replace(/\s+/g, ' ').slice(0, 120)
}

export async function readCapped(response: Response, cap: number): Promise<string> {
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
