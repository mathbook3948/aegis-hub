import type { LinkfinderResult } from '../tools/linkfinder'
import type { CurlResult } from '@shared/api'
import type { BrowseResult } from '@shared/protocol'
import type { CrawlResult } from '../tools/crawl'
import type { PathsResult } from '../tools/paths'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export const MODEL_OUTPUT_CHARS = 16_000
export const LINE_CHARS = 2000
export const READ_LINES = 400
export const GREP_MATCHES = 100
export const MAX_CONTEXT = 10
const MAX_PATTERN = 500

export function outputLines(text: string): string[] {
  if (text === '') return []
  return text.split('\n').flatMap((line) => {
    if (line.length <= LINE_CHARS) return [line]
    const parts: string[] = []
    for (let i = 0; i < line.length; i += LINE_CHARS) parts.push(line.slice(i, i + LINE_CHARS))
    return parts
  })
}

function numbered(line: number, text: string, mark = '\t'): string {
  return `${String(line).padStart(6)}${mark}${text}`
}

function fitLines(lines: string[], budget: number): number {
  let used = 0
  for (let i = 0; i < lines.length; i++) {
    used += lines[i].length + 1
    if (used > budget) return Math.max(i, 1)
  }
  return lines.length
}

export function forModel(callId: number, text: string): string {
  if (text.length <= MODEL_OUTPUT_CHARS) return text
  const lines = outputLines(text)
  const shown = fitLines(lines, MODEL_OUTPUT_CHARS)
  return [
    lines.slice(0, shown).join('\n'),
    '',
    `[Output too large: ${text.length} characters in ${lines.length} lines, only lines 1-${shown} are shown. The full output is saved as call ${callId}. Read on with read_output(call_id=${callId}, offset=${shown + 1}) or search it with grep_output(call_id=${callId}, pattern=...).]`
  ].join('\n')
}

export function readOutput(callId: number, text: string, offset = 1, limit = READ_LINES): string {
  const lines = outputLines(text)
  const start = Math.max(1, Math.floor(offset))
  if (start > lines.length) return `(call ${callId} has ${lines.length} lines; nothing at line ${start})`
  const wanted = lines.slice(start - 1, start - 1 + Math.max(1, Math.floor(limit)))
  const rows = wanted.map((line, i) => numbered(start + i, line))
  const shown = fitLines(rows, MODEL_OUTPUT_CHARS)
  const end = start + shown - 1
  const body = rows.slice(0, shown).join('\n')
  if (end >= lines.length) return `${body}\n[end of call ${callId}: ${lines.length} lines]`
  return `${body}\n[lines ${start}-${end} of ${lines.length}. Continue with read_output(call_id=${callId}, offset=${end + 1}).]`
}

export interface GrepInput {
  pattern: string
  ignoreCase?: boolean
  context?: number
  headLimit?: number
  offset?: number
}

export function grepOutput(callId: number, text: string, input: GrepInput): string {
  if (input.pattern.length === 0 || input.pattern.length > MAX_PATTERN) {
    throw new AppError(message('tool.bad_pattern', { max: MAX_PATTERN }))
  }
  let regex: RegExp
  try {
    regex = new RegExp(input.pattern, input.ignoreCase ? 'i' : '')
  } catch {
    throw new AppError(message('tool.bad_pattern', { max: MAX_PATTERN }))
  }
  const lines = outputLines(text)
  const matches = lines.flatMap((line, i) => (regex.test(line) ? [i] : []))
  if (matches.length === 0) return `(no line of call ${callId} matches)`
  const context = Math.min(Math.max(0, Math.floor(input.context ?? 0)), MAX_CONTEXT)
  const skip = Math.max(0, Math.floor(input.offset ?? 0))
  const page = matches.slice(skip, skip + Math.max(1, Math.floor(input.headLimit ?? GREP_MATCHES)))
  const hits = new Set(page)
  const rows: string[] = []
  let last = -1
  for (const hit of page) {
    const from = Math.max(hit - context, last + 1)
    if (last >= 0 && from > last + 1) rows.push('--')
    for (let i = from; i <= Math.min(hit + context, lines.length - 1); i++) {
      rows.push(numbered(i + 1, lines[i], hits.has(i) ? ':' : '-'))
      last = i
    }
  }
  const shown = fitLines(rows, MODEL_OUTPUT_CHARS)
  const cut = shown < rows.length
  const after = skip + page.length
  const notes = [
    `${matches.length} matching lines in call ${callId}; showing matches ${skip + 1}-${after}${cut ? ', cut to fit' : ''}.`,
    ...(after < matches.length ? [`Page on with offset=${after}.`] : [])
  ]
  return `${rows.slice(0, shown).join('\n')}\n[${notes.join(' ')}]`
}

export function curlText(r: CurlResult): string {
  return [
    `${r.method} ${r.url}`,
    ...r.redirects.map((url) => `redirected to ${url}`),
    ...(r.blockedRedirect === null ? [] : [`redirect to ${r.blockedRedirect} not followed: outside the scope`]),
    `HTTP ${r.status}`,
    ...Object.entries(r.headers).map(([name, value]) => `${name}: ${value}`),
    '',
    r.body,
    ...(r.truncated ? ['', '[body cut: the response was larger than the read limit]'] : [])
  ].join('\n')
}

export function linkfinderText(r: LinkfinderResult): string {
  return [
    `GET ${r.url}`,
    `HTTP ${r.status}, ${r.bytes} characters${r.truncated ? ' (body cut at the size limit)' : ''}`,
    `${r.endpoints.length} endpoint(s) in scope`,
    ...r.endpoints,
    ...(r.outside.length ? ['', `## outside the scope (not registered)`, ...r.outside] : [])
  ].join('\n')
}

export function crawlText(r: CrawlResult & { budgetExhausted: boolean }): string {
  const section = (title: string, items: string[]) => (items.length === 0 ? [] : ['', `## ${title}`, ...items])
  return [
    `crawled ${r.pages.length} page(s)${r.budgetExhausted ? ' (request budget used up)' : ''}`,
    ...(r.skipped > 0 ? [`skipped ${r.skipped} link(s) outside the scope`] : []),
    ...(r.avoided > 0 ? [`did not follow ${r.avoided} link(s) that look like they log out or change data`] : []),
    ...(r.failed > 0 ? [`${r.failed} page(s) failed with a timeout or network error`] : []),
    ...section(
      'pages',
      r.pages.map((page) => `${page.status} ${page.url}${page.title ? ` [${page.title}]` : ''}`)
    ),
    ...section(
      'routes',
      r.routes.map(
        (route) => `${route.method} ${route.url}${route.params.length ? ` (${route.params.join(', ')})` : ''}`
      )
    ),
    ...section('scripts', r.scripts)
  ].join('\n')
}

export function pathsText(r: PathsResult & { budgetExhausted: boolean }): string {
  return [
    `probed ${r.probed} path(s) under ${r.base}: ${r.hits.length} answered, ${r.missing} missing${
      r.budgetExhausted ? ' (request budget used up before the list ended)' : ''
    }`,
    ...(r.catchAll === null
      ? []
      : [
          `an unknown path answers ${r.catchAll.status} with ${r.catchAll.bytes}B, so ${r.catchAll.matched} answer(s) that looked the same were left out as catch-all`
        ]),
    ...(r.catchAllUnchecked
      ? ['the request for a random unknown path failed, so catch-all answers could not be told apart and may be listed']
      : []),
    ...(r.failed > 0 ? [`${r.failed} probe(s) failed with a timeout or network error`] : []),
    ...(r.refused > 0 ? [`refused ${r.refused} name(s) that resolve outside the scope`] : []),
    ...r.hits.map(
      (hit) =>
        `${hit.status} ${hit.path}${hit.location ? ` redirect to ${hit.location}` : ''} [${hit.title}] ${hit.bytes}B`
    )
  ].join('\n')
}

export function playwrightText(r: BrowseResult & { budgetExhausted: boolean }): string {
  const section = (title: string, items: string[]) => (items.length === 0 ? [] : ['', `## ${title}`, ...items])
  return [
    `${r.status ?? '-'} ${r.finalUrl}`,
    `title: ${r.title}`,
    `requests: ${r.requests}${r.budgetExhausted ? ' (request budget used up)' : ''}`,
    ...(r.error === null ? [] : [`error: ${r.error}`]),
    ...section('action errors', r.actionErrors),
    ...section('evaluate results', r.evaluations),
    ...section(
      'API calls the page made',
      r.calls.map((c) => `${c.method} ${c.url} ${c.status}`)
    ),
    ...section('scripts', r.scripts),
    ...section('blocked requests', r.blocked),
    ...section('console', r.console),
    ...section(
      'forms',
      r.forms.map(
        (f) => `${f.method.toUpperCase()} ${f.action} ${f.fields.map((x) => `${x.name}(${x.type})`).join(' ')}`
      )
    ),
    ...section('links', r.links),
    ...section('text', [r.text])
  ].join('\n')
}
