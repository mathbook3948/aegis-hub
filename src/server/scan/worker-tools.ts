import type { AgentTool } from '@mariozechner/pi-agent-core'
import { Type } from 'typebox'
import type { Fetch } from '../tools/curl'
import { type CookieJar, curl } from '../tools/curl'
import { COMMON_PORTS, MAX_PORTS, nmap, type PortProbe } from '../tools/nmap'
import { sslscan, type SslscanResult, type TlsProbe } from '../tools/sslscan'
import { MAX_ACTIONS, playwright } from '../tools/playwright'
import { DNS_TYPES, dig, type DnsLookup } from '../tools/dig'
import { whois, whoisText } from '../tools/whois'
import { MAX_SEND_CHARS, nc, ncText, type NcProbe } from '../tools/nc'
import { crawl } from '../tools/crawl'
import { paths } from '../tools/paths'
import { jq, MAX_FILTER } from '../tools/jq'
import { linkfinder } from '../tools/linkfinder'
import type { Browse } from '../browser'
import { BudgetExhaustedError, type Guard } from '../guard/guard'
import type { PlannerProbe } from './planner'
import type { ScanStore } from './store'
import { addVerifyIntent } from './verify'
import { AppError, englishText } from '@shared/i18n/errors'
import { isAppMessage, message } from '@shared/i18n/messages'
import type { ScanNode, TlsAsset, UrlAsset } from '@shared/api'
import { inScope, type Scope } from '@shared/scope'
import {
  crawlText,
  curlText,
  forModel,
  GREP_MATCHES,
  grepOutput,
  linkfinderText,
  MAX_CONTEXT,
  MODEL_OUTPUT_CHARS,
  pathsText,
  playwrightText,
  READ_LINES,
  readOutput
} from './tool-output'

export interface WorkerContext {
  store: ScanStore
  guard: Guard
  scanId: number
  intentId: number
  verifies: number | null
  onAdd?: () => void
  fetchImpl?: Fetch
  portProbe?: PortProbe
  tlsProbe?: TlsProbe
  browse?: Browse
  dnsLookup?: DnsLookup
  ncProbe?: NcProbe
  onBudgetExhausted(): void
}

export interface WorkerOutcome {
  summary: string | null
  wrappingUp: boolean
  verdict: string | null
}

const MAX_VERDICT_TEXT = 8000
const MAX_ENDPOINTS = 50

const endpointParams = Type.Object({
  endpoints: Type.Array(
    Type.Object({
      url: Type.String({ maxLength: 2000, description: 'Absolute URL of the endpoint inside the authorized scope.' }),
      method: Type.Optional(Type.String({ pattern: '^[A-Za-z]{1,10}$', description: 'HTTP method. Defaults to GET.' })),
      params: Type.Optional(
        Type.Array(Type.String({ maxLength: 100 }), {
          maxItems: 50,
          description: 'Names of the query, body or path parameters it takes.'
        })
      ),
      source: Type.Optional(
        Type.String({
          maxLength: 200,
          description: 'Where you found it, such as a script URL, a link or an API description.'
        })
      )
    }),
    { minItems: 1, maxItems: MAX_ENDPOINTS }
  )
})

const curlParams = Type.Object({
  url: Type.String({ description: 'Absolute http or https URL inside the authorized scope.' }),
  method: Type.Optional(
    Type.String({
      description:
        'GET, HEAD, OPTIONS or POST. PUT, PATCH and DELETE are also accepted when the target allows write methods and are refused otherwise. Defaults to GET.'
    })
  ),
  headers: Type.Optional(Type.Record(Type.String(), Type.String())),
  body: Type.Optional(Type.String()),
  followRedirects: Type.Optional(
    Type.Boolean({ description: 'Follow redirects that stay inside the scope. Defaults to true.' })
  ),
  cookies: Type.Optional(
    Type.Boolean({
      description:
        'Send the cookies kept from earlier responses of this run and keep the ones this response sets. Defaults to true; pass false for a request without them.'
    })
  )
})

const factFields = {
  summary: Type.String({
    description: 'One sentence that sums up the conclusion of this exploration. It summarizes detail.'
  }),
  detail: Type.Optional(
    Type.String({ description: 'The details of this fact: put every observation of this exploration here.' })
  ),
  evidence: Type.Optional(
    Type.String({
      description:
        'One line of key evidence: the request and the one or two lines of output that best prove the conclusion. Keep it short; details go in detail.'
    })
  ),
  confidence: Type.Optional(
    Type.Union([Type.Literal('observed'), Type.Literal('inferred')], {
      description:
        'observed when you saw it directly in the output, inferred when you deduced it from symptoms. Mark negative conclusions honestly.'
    })
  )
}

const factParams = Type.Object({
  ...factFields,
  summary: Type.Optional(factFields.summary),
  facts: Type.Optional(
    Type.Array(Type.Object(factFields), {
      description:
        'Use only when you have several different conclusions: an array of facts with the same fields as the top level. The returned ids match its order.'
    })
  )
})

const findingParams = Type.Object({
  title: Type.String({ description: 'Short name of the vulnerability.' }),
  severity: Type.Union([
    Type.Literal('critical'),
    Type.Literal('high'),
    Type.Literal('medium'),
    Type.Literal('low'),
    Type.Literal('info')
  ]),
  category: Type.String({ description: 'OWASP Top 10 or OWASP LLM Top 10 id, for example A05 or LLM01.' }),
  evidence: Type.String({
    description: 'Evidence and PoC: the requests and the parts of the responses or tool output that prove it, verbatim.'
  }),
  detail: Type.String({ description: 'Impact and how to fix it.' }),
  urls: Type.Optional(
    Type.Array(Type.String(), {
      description:
        'Full URLs of the affected endpoints on the target, such as https://app.example.com/api/chat. The query string is ignored.'
    })
  ),
  basedOn: Type.Optional(
    Type.Array(Type.Integer(), {
      description:
        'Ids of the facts that support this finding, such as facts you recorded with record_fact or facts your intent is based on. Pass every one that the finding rests on.'
    })
  ),
  distinct_from: Type.Optional(
    Type.Array(Type.Integer(), {
      description:
        'Ids of findings already recorded on the same endpoints that are a different vulnerability from this one. Report is refused while a finding on the same endpoint is neither listed here nor the same issue.'
    })
  )
})

const verificationParams = Type.Object({
  result: Type.Union([Type.Literal('reproduced'), Type.Literal('not_reproduced'), Type.Literal('inconclusive')]),
  steps: Type.String({ description: 'Numbered re-test steps another tester can follow.' }),
  evidence: Type.String({
    description:
      'Markdown with the requests actually sent, what was observed, how it differs from the original evidence and why this verdict follows.'
  })
})

const nmapParams = Type.Object({
  ports: Type.Optional(
    Type.Array(Type.Integer({ minimum: 1, maximum: 65_535 }), {
      maxItems: MAX_PORTS,
      description: `TCP ports to check, only ports inside the scope. Defaults to the port of a URL target, or ${COMMON_PORTS.length} common service ports for a host target.`
    })
  )
})

const crawlParams = Type.Object({
  start: Type.Optional(
    Type.String({
      description: 'Absolute http or https URL inside the authorized scope to crawl from. Defaults to the scope root.'
    })
  ),
  maxPages: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: 50,
      description: 'Stop after this many pages. Defaults to 20.'
    })
  )
})

const linkfinderParams = Type.Object({
  url: Type.String({
    description: 'Absolute URL of a script inside the authorized scope, such as one listed by crawl or playwright.'
  })
})

const pathsParams = Type.Object({
  base: Type.Optional(
    Type.String({
      description:
        'Absolute URL inside the authorized scope to resolve the path names against. Defaults to the scope root.'
    })
  ),
  names: Type.Optional(
    Type.Array(Type.String(), {
      maxItems: 100,
      description:
        'Path names to probe, without the leading slash. Defaults to a built-in list of common paths, and never sends more than 100 names per call.'
    })
  )
})

const sslscanParams = Type.Object({
  port: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: 65_535,
      description: 'TLS port inside the scope. Defaults to the port of a URL target, or 443 for a host target.'
    })
  )
})

const playwrightParams = Type.Object({
  url: Type.String({ description: 'Absolute http or https URL inside the authorized scope.' }),
  actions: Type.Optional(
    Type.Array(
      Type.Union([
        Type.Object({ type: Type.Literal('click'), selector: Type.String() }),
        Type.Object({ type: Type.Literal('fill'), selector: Type.String(), value: Type.String() }),
        Type.Object({
          type: Type.Literal('evaluate'),
          expression: Type.String({
            description:
              'A JavaScript expression run in the page with its own functions and variables, such as md5(rot13("success")). Its value is returned under evaluate results.'
          })
        })
      ]),
      {
        maxItems: MAX_ACTIONS,
        description:
          'Actions run in order after the page loads: click and fill take a CSS selector, evaluate runs an expression in the page.'
      }
    )
  )
})

const digParams = Type.Object({
  types: Type.Optional(
    Type.Array(Type.Union(DNS_TYPES.map((type) => Type.Literal(type))), {
      description:
        'Record types to look up. Defaults to A, AAAA, CNAME, MX, TXT, NS, SOA and CAA for a host name, or PTR for an IP address.'
    })
  )
})

const ncParams = Type.Object({
  port: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: 65_535,
      description: 'TCP port inside the scope. Defaults to the port of a URL target; required for a host target.'
    })
  ),
  data: Type.Optional(
    Type.String({
      maxLength: MAX_SEND_CHARS,
      description:
        'Bytes to send right after the connection opens, as UTF-8 text. Write line ends yourself, such as \r\n for HTTP. Leave it out to only read the banner.'
    })
  ),
  tls: Type.Optional(
    Type.Boolean({
      description:
        'Wrap the connection in TLS without checking the certificate, like ncat --ssl. Defaults to true on the https port of a URL target, false otherwise.'
    })
  ),
  timeout_ms: Type.Optional(
    Type.Integer({ minimum: 100, maximum: 30_000, description: 'Total time to wait for the reply. Defaults to 5000.' })
  )
})

const callIdField = Type.Integer({
  description: 'The call id named in the note at the end of a cut tool result.'
})

const readOutputParams = Type.Object({
  call_id: callIdField,
  offset: Type.Optional(Type.Integer({ minimum: 1, description: '1-based line to start from. Defaults to 1.' })),
  limit: Type.Optional(Type.Integer({ minimum: 1, description: `Max lines to read. Defaults to ${READ_LINES}.` }))
})

const grepOutputParams = Type.Object({
  call_id: callIdField,
  pattern: Type.String({ description: 'JavaScript regular expression matched against each line.' }),
  ignore_case: Type.Optional(Type.Boolean({ description: 'Case-insensitive match.' })),
  context: Type.Optional(
    Type.Integer({
      minimum: 0,
      maximum: MAX_CONTEXT,
      description: 'Lines to show before and after each match. Defaults to 0.'
    })
  ),
  head_limit: Type.Optional(
    Type.Integer({ minimum: 1, description: `Max matches to show. Defaults to ${GREP_MATCHES}.` })
  ),
  offset: Type.Optional(
    Type.Integer({ minimum: 0, description: 'Skip the first N matches before head_limit (paging). Defaults to 0.' })
  )
})

const jqParams = Type.Object({
  call_id: Type.Integer({ description: 'The id of an earlier request tool call whose saved output holds JSON.' }),
  filter: Type.String({
    maxLength: MAX_FILTER,
    description: 'A jq filter, such as .paths | keys or .[] | select(.open).'
  }),
  raw: Type.Optional(Type.Boolean({ description: 'Print strings without quotes, like jq -r.' }))
})

const finishParams = Type.Object({
  summary: Type.String({ description: 'One sentence on what you did and which facts you wrote back.' })
})

export function workerTools(ctx: WorkerContext, outcome: WorkerOutcome, scope: Scope): AgentTool[] {
  const jar: CookieJar = new Map()
  async function recorded<T>(
    tool: string,
    request: unknown,
    signal: AbortSignal | undefined,
    run: () => Promise<T>,
    render: (result: T) => string
  ): Promise<{ result: T; text: string }> {
    signal?.throwIfAborted()
    if (outcome.wrappingUp) throw new AppError(message('scan.wrapping_up'))
    const started = Date.now()
    try {
      const result = await run()
      const output = render(result)
      const callId = ctx.store.addAttempt({
        scanId: ctx.scanId,
        nodeId: ctx.intentId,
        tool,
        request,
        output,
        error: null,
        durationMs: Date.now() - started
      })
      return { result, text: forModel(callId, output) }
    } catch (error) {
      ctx.store.addAttempt({
        scanId: ctx.scanId,
        nodeId: ctx.intentId,
        tool,
        request,
        output: '',
        error: describeError(error),
        durationMs: Date.now() - started
      })
      if (error instanceof BudgetExhaustedError) ctx.onBudgetExhausted()
      throw error
    }
  }

  async function local(tool: string, request: unknown, run: () => Promise<string> | string): Promise<string> {
    const started = Date.now()
    try {
      const text = await run()
      ctx.store.addAttempt({
        scanId: ctx.scanId,
        nodeId: ctx.intentId,
        tool,
        request,
        output: text,
        error: null,
        durationMs: Date.now() - started
      })
      return text
    } catch (error) {
      ctx.store.addAttempt({
        scanId: ctx.scanId,
        nodeId: ctx.intentId,
        tool,
        request,
        output: '',
        error: describeError(error),
        durationMs: Date.now() - started
      })
      throw error
    }
  }

  function exhausted<T extends { budgetExhausted: boolean }>(result: T): T {
    if (result.budgetExhausted) ctx.onBudgetExhausted()
    return result
  }

  const curlTool: AgentTool<typeof curlParams> = {
    name: 'curl',
    label: 'curl',
    description:
      'Send one HTTP request inside the authorized scope, like curl -i. Requests outside it are refused. Returns the status line, the headers and the body as text. It cannot send the Upgrade, Transfer-Encoding, Keep-Alive or Expect headers; write such requests (WebSocket handshakes, chunked or smuggling probes) by hand with nc.',
    parameters: curlParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'curl',
        params,
        signal,
        () => curl(params, ctx.guard, ctx.fetchImpl, signal, jar),
        curlText
      )
      recordUrl(ctx.store, ctx.scanId, ctx.guard.policy.scope, result.url, result.method, result.status, 'curl')
      return { content: [{ type: 'text', text }], details: { status: result.status } }
    }
  }

  const crawlTool: AgentTool<typeof crawlParams> = {
    name: 'crawl',
    label: 'crawl',
    description:
      'Walk the in-scope pages of the target starting from one URL, the scope root by default, following same-scope links and forms up to a page limit. It sends no cookies, and it does not follow links that look like they log out or change data (logout, delete, remove and the like); open those yourself with curl when a check needs them. Returns the pages with their titles, every route with the form field names it takes, and the script URLs. Every request, redirects included, counts against the rate limit.',
    parameters: crawlParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'crawl',
        params,
        signal,
        async () => exhausted(await crawl(params, ctx.guard, ctx.fetchImpl, signal)),
        crawlText
      )
      for (const page of result.pages)
        recordUrl(ctx.store, ctx.scanId, ctx.guard.policy.scope, page.url, 'GET', page.status, 'crawl')
      for (const route of result.routes) {
        const url = route.method === 'POST' ? endpointOf(ctx.guard.policy.scope, route.url) : null
        if (url !== null)
          ctx.store.discoverUrl(ctx.scanId, { url, method: 'POST', params: route.params, source: '', tool: 'crawl' })
      }
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const linkfinderTool: AgentTool<typeof linkfinderParams> = {
    name: 'linkfinder',
    label: 'linkfinder',
    description:
      'Download one script of the target and pull out the endpoints written in it (API paths, routes, other scripts), like LinkFinder. In-scope endpoints are registered as discovered assets with the script as their source; the method is not known from the script, so they are recorded as GET. One request against the rate limit.',
    parameters: linkfinderParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'linkfinder',
        params,
        signal,
        () => linkfinder(params, ctx.guard, (url) => endpointOf(scope, url) !== null, ctx.fetchImpl, signal, jar),
        linkfinderText
      )
      recordUrl(ctx.store, ctx.scanId, scope, result.url, 'GET', result.status, 'linkfinder')
      let full = 0
      for (const raw of result.endpoints) {
        const url = endpointOf(scope, raw)
        if (url === null) continue
        const kept = ctx.store.discoverUrl(ctx.scanId, {
          url,
          method: 'GET',
          params: [],
          source: result.url,
          tool: 'linkfinder'
        })
        if (kept === 'full') full += 1
      }
      const note = full ? `\n${full} endpoint(s) were not kept: the list of unrequested endpoints is full.` : ''
      return { content: [{ type: 'text', text: `${text}${note}` }], details: {} }
    }
  }

  const pathsTool: AgentTool<typeof pathsParams> = {
    name: 'paths',
    label: 'paths',
    description:
      'Probe a bounded list of path names on the target, a built-in list of common paths by default or up to 100 names you choose, and report every answer that is not a 404 with its status, size, title and redirect. It first requests one random path that cannot exist; when the server answers that with something other than 404, such as a single page app that serves every path, answers that look the same are left out and counted instead. Each probe counts as one request against the rate limit.',
    parameters: pathsParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'paths',
        params,
        signal,
        async () => exhausted(await paths(params, ctx.guard, ctx.fetchImpl, signal)),
        pathsText
      )
      for (const hit of result.hits)
        recordUrl(ctx.store, ctx.scanId, ctx.guard.policy.scope, hit.url, 'GET', hit.status, 'paths')
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const nmapTool: AgentTool<typeof nmapParams> = {
    name: 'nmap',
    label: 'nmap',
    description:
      'TCP connect scan of the registered target host, like nmap -sT, limited to the ports inside the scope. Reports open, closed or filtered ports and the first bytes a service sends. Each port counts as one request against the rate limit.',
    parameters: nmapParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'nmap',
        params,
        signal,
        async () => exhausted(await nmap(params, ctx.guard, ctx.portProbe, signal)),
        pretty
      )
      for (const p of result.ports.filter((port) => port.state === 'open')) {
        ctx.store.recordAsset(ctx.scanId, 'port', String(p.port), { port: p.port, banner: p.banner.slice(0, 200) })
      }
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const sslscanTool: AgentTool<typeof sslscanParams> = {
    name: 'sslscan',
    label: 'sslscan',
    description:
      'Inspect TLS on one port of the registered target host inside the scope, like sslscan. Reports the certificate, whether it is trusted, the negotiated cipher and which of TLS 1.0 to 1.3 the server accepts.',
    parameters: sslscanParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'sslscan',
        params,
        signal,
        async () => exhausted(await sslscan(params, ctx.guard, ctx.tlsProbe, signal)),
        pretty
      )
      recordTls(ctx, result)
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const playwrightTool: AgentTool<typeof playwrightParams> = {
    name: 'playwright',
    label: 'playwright',
    description:
      'Open a page inside the authorized scope in a headless browser with the cookies of this run, optionally click or fill elements or evaluate expressions in the page, and return the rendered text, links, forms, evaluate results, console messages and the requests the page tried. Requests outside the scope are blocked. Every request the page makes counts against the rate limit.',
    parameters: playwrightParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const browse = ctx.browse
      if (!browse) throw new AppError(message('tool.browser_unavailable'))
      const { result, text } = await recorded(
        'playwright',
        params,
        signal,
        async () => exhausted(await playwright(params, ctx.guard, browse, signal, jar)),
        playwrightText
      )
      if (result.finalUrl)
        recordUrl(ctx.store, ctx.scanId, ctx.guard.policy.scope, result.finalUrl, 'GET', result.status, 'playwright')
      for (const call of result.calls)
        recordUrl(ctx.store, ctx.scanId, ctx.guard.policy.scope, call.url, call.method, call.status, 'playwright')
      return { content: [{ type: 'text', text }], details: { status: result.status } }
    }
  }

  const digTool: AgentTool<typeof digParams> = {
    name: 'dig',
    label: 'dig',
    description:
      'Look up the DNS records of the registered target host, like dig. It takes no host argument and asks the system resolver, not the target. One call counts as one request against the rate limit.',
    parameters: digParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { text } = await recorded(
        'dig',
        params,
        signal,
        () => dig(params, ctx.guard, ctx.dnsLookup, signal),
        pretty
      )
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const whoisTool: AgentTool = {
    name: 'whois',
    label: 'whois',
    description:
      'Look up who registered the domain or IP address of the target host, like whois. It queries the public RDAP service, not the target, and returns the registrar, dates, status and name servers followed by the full RDAP JSON. One call counts as one request against the rate limit.',
    parameters: Type.Object({}),
    executionMode: 'sequential',
    execute: async (_id, _params, signal) => {
      const { text } = await recorded('whois', {}, signal, () => whois(ctx.guard, ctx.fetchImpl, signal), whoisText)
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const ncTool: AgentTool<typeof ncParams> = {
    name: 'nc',
    label: 'nc',
    description:
      'Open one raw TCP connection to the registered target host on a port inside the scope, like nc (netcat) or telnet: optionally send data, then return what the service answers until it closes, goes quiet or the timeout ends. Use it for banners, hand-written HTTP requests that curl cannot send, and other text protocols. HTTP request lines in the data follow the same method rules as curl, so PUT, PATCH and DELETE are refused unless the target allows write methods. One call counts as one request against the rate limit.',
    parameters: ncParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { text } = await recorded(
        'nc',
        params,
        signal,
        () => nc({ ...params, timeoutMs: params.timeout_ms }, ctx.guard, ctx.ncProbe, signal),
        ncText
      )
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const jqTool: AgentTool<typeof jqParams> = {
    name: 'jq',
    label: 'jq',
    description:
      'Run a jq filter over the saved output of an earlier request tool call, like jq. It reads the JSON in that output: the whole output for nmap, sslscan and dig, the body for curl, the RDAP JSON for whois. It sends no request to the target.',
    parameters: jqParams,
    execute: async (_id, params, signal) => {
      const text = await local('jq', params, async () =>
        cut(await jq(ctx.store.toolOutput(ctx.scanId, params.call_id), params.filter, params.raw ?? false, signal))
      )
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const readOutputTool: AgentTool<typeof readOutputParams> = {
    name: 'read_output',
    label: 'Read output',
    description:
      'Read the full saved output of an earlier request tool call by line range, with line numbers. Use it when a result was cut. It sends no request to the target.',
    parameters: readOutputParams,
    execute: async (_id, params) => {
      const text = await local('read_output', params, () =>
        readOutput(params.call_id, ctx.store.toolOutput(ctx.scanId, params.call_id), params.offset, params.limit)
      )
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const grepOutputTool: AgentTool<typeof grepOutputParams> = {
    name: 'grep_output',
    label: 'Search output',
    description:
      'Search the full saved output of an earlier request tool call with a regular expression, like grep -n. Returns the matching lines with their line numbers; read around them with read_output. It sends no request to the target.',
    parameters: grepOutputParams,
    execute: async (_id, params) => {
      const text = await local('grep_output', params, () =>
        grepOutput(params.call_id, ctx.store.toolOutput(ctx.scanId, params.call_id), {
          pattern: params.pattern,
          ignoreCase: params.ignore_case,
          context: params.context,
          headLimit: params.head_limit,
          offset: params.offset
        })
      )
      return { content: [{ type: 'text', text }], details: {} }
    }
  }

  const insertAssetsTool: AgentTool<typeof endpointParams> = {
    name: 'insert_assets',
    label: 'Insert assets',
    description:
      'Register endpoints you discovered but did not request yourself, such as API paths in a script bundle, links and forms on a page, or entries of an API description, with their method and parameter names. Requests you send are recorded as assets automatically. Only record the assets themselves here; conclusions go to record_fact. Endpoints outside the scope are skipped.',
    parameters: endpointParams,
    execute: async (_id, params) => {
      const text = await local('insert_assets', params, () => {
        let added = 0
        let known = 0
        let outside = 0
        let full = 0
        for (const item of params.endpoints) {
          const url = endpointOf(ctx.guard.policy.scope, item.url)
          if (url === null) {
            outside += 1
            continue
          }
          const fresh = ctx.store.discoverUrl(ctx.scanId, {
            url,
            method: (item.method ?? 'GET').toUpperCase(),
            params: item.params ?? [],
            source: item.source ?? '',
            tool: 'insert_assets'
          })
          if (fresh === 'added') added += 1
          else if (fresh === 'known') known += 1
          else full += 1
        }
        return JSON.stringify({ added, known, out_of_scope: outside, ...(full ? { not_kept_list_full: full } : {}) })
      })
      return { content: [{ type: 'text', text }], details: {} }
    }
  }
  const factTool: AgentTool<typeof factParams> = {
    name: 'record_fact',
    label: 'Record fact',
    description: [
      'Write exploration facts and conclusions to the exploration graph, linked to your intent. Use it for exploration results: positive conclusions such as fingerprints or enumerations, and negative ones such as "port closed", "parameter not injectable" or "no login entry found".',
      'Merge the observations of one exploration into one fact instead of splitting them: summary is one sentence that sums up the conclusion, detail holds the specifics (it can hold several items). For a fingerprint intent write one fact such as {summary: "Identified the stack and response traits of the site", detail: "nginx 1.25 / Vue 3 / 200 / title=... / body_len=..."}, not one fact each for the status, the fingerprint and the title. One intent usually yields one fact; splitting too finely bloats the graph.',
      'The facts array writes several different conclusions at once. The returned ids match its order.',
      'Write only conclusions you actually saw in tool output; never fill gaps with guesses. evidence and confidence keep inaccurate conclusions out of the graph. A negative conclusion states only what you saw and a tentative reading; whether the direction is dropped is for the planner to decide. Always give evidence for it, and mark it inferred when the means were not exhausted or the evidence is weak (probed once, only looks like), observed only when exhausted and seen directly.'
    ].join('\n'),
    parameters: factParams,
    execute: async (_id, params) => {
      const items = [
        ...(params.summary === undefined ? [] : [{ ...params, summary: params.summary }]),
        ...(params.facts ?? [])
      ]
      if (items.length === 0) throw new AppError(message('scan.fact_empty'))
      const ids = items.map((item) => {
        const id = ctx.store.addNode(ctx.scanId, {
          kind: 'fact',
          state: 'confirmed',
          title: item.summary,
          detail: [item.detail, item.evidence === undefined ? undefined : `Evidence: ${item.evidence}`]
            .filter((part) => part !== undefined && part.length > 0)
            .join('\n\n'),
          payload: item.confidence === undefined ? {} : { confidence: item.confidence }
        })
        ctx.store.link(ctx.intentId, 'yields', id)
        return id
      })
      ctx.onAdd?.()
      return { content: [{ type: 'text', text: `facts recorded: ${ids.join(', ')}` }], details: { ids } }
    }
  }

  const findingTool: AgentTool<typeof findingParams> = {
    name: 'report_finding',
    label: 'Report finding',
    description:
      'Record a confirmed vulnerability with its PoC. Use it only when you actually triggered it in this run and have reproducible evidence (the request and response or tool output). Every finding gets an automatic re-test. When a finding is already recorded on one of the same endpoints, the call is refused and lists it: do not report the same vulnerability again (record what is new with record_fact), and pass the ids in distinct_from only when yours is a different vulnerability.',
    parameters: findingParams,
    execute: async (_id, params) => {
      const urls = [...new Set((params.urls ?? []).flatMap((raw) => endpointOf(ctx.guard.policy.scope, raw) ?? []))]
      const distinct = new Set(params.distinct_from ?? [])
      const overlapping = ctx.store
        .nodesOf(ctx.scanId, 'finding')
        .filter((n) => !distinct.has(n.id) && endpointsOf(n).some((url) => urls.includes(url)))
      if (overlapping.length > 0)
        throw new AppError(
          message('scan.finding_overlap', {
            findings: overlapping.map((n) => `#${n.id} ${n.title}`).join(', ')
          })
        )
      const support = ctx.store.evidence(ctx.scanId, params.basedOn ?? [], true)
      const factId = ctx.store.addNode(ctx.scanId, {
        kind: 'fact',
        state: 'confirmed',
        title: `Evidence: ${params.title}`,
        detail: params.evidence
      })
      ctx.store.link(ctx.intentId, 'yields', factId)
      const findingId = ctx.store.addNode(ctx.scanId, {
        kind: 'finding',
        state: 'confirmed',
        title: params.title,
        detail: params.detail,
        payload: {
          severity: params.severity,
          category: params.category,
          urls
        }
      })
      ctx.store.link(factId, 'proves', findingId)
      for (const fact of support) ctx.store.link(fact.id, 'proves', findingId)
      addVerifyIntent(ctx.store, ctx.scanId, {
        id: findingId,
        title: params.title,
        detail: params.detail,
        evidence: params.evidence
      })
      ctx.onAdd?.()
      return { content: [{ type: 'text', text: `finding ${findingId} recorded` }], details: { id: findingId } }
    }
  }

  const verificationTool: AgentTool<typeof verificationParams> = {
    name: 'record_verification',
    label: 'Record verification',
    description: 'Save the one verdict of this re-test with its steps and evidence.',
    parameters: verificationParams,
    execute: async (_id, params) => {
      ctx.store.setVerdict(ctx.intentId, {
        result: params.result,
        steps: params.steps.slice(0, MAX_VERDICT_TEXT),
        evidence: params.evidence.slice(0, MAX_VERDICT_TEXT)
      })
      outcome.verdict = params.result
      return { content: [{ type: 'text', text: 'verification recorded' }], details: {} }
    }
  }

  const finishTool: AgentTool<typeof finishParams> = {
    name: 'finish',
    label: 'Finish',
    description: 'Call once when your intent is done. Its sentence is shown to the user as the result of this run.',
    parameters: finishParams,
    execute: async (_id, params) => {
      outcome.summary = params.summary
      return { content: [{ type: 'text', text: 'done' }], details: {}, terminate: true }
    }
  }

  const record = ctx.verifies === null ? findingTool : verificationTool
  return [
    curlTool,
    crawlTool,
    pathsTool,
    linkfinderTool,
    ...(scope.kind === 'host' ? [nmapTool] : []),
    sslscanTool,
    playwrightTool,
    digTool,
    whoisTool,
    ncTool,
    readOutputTool,
    grepOutputTool,
    jqTool,
    ...(ctx.verifies === null ? [insertAssetsTool] : []),
    factTool,
    record,
    finishTool
  ] as AgentTool[]
}

function pretty(result: object): string {
  return JSON.stringify(result, null, 2)
}

function cut(text: string): string {
  if (text.length <= MODEL_OUTPUT_CHARS) return text
  return `${text.slice(0, MODEL_OUTPUT_CHARS)}\n[jq output cut at ${MODEL_OUTPUT_CHARS} of ${text.length} characters. Narrow the filter.]`
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return isAppMessage(error) ? englishText(error) : String(error)
}

function endpointsOf(finding: ScanNode): string[] {
  const urls = finding.payload.urls
  return Array.isArray(urls) ? urls.filter((url) => typeof url === 'string') : []
}

function endpointOf(scope: Scope, raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (!inScope(url, scope)) return null
  return `${url.origin}${url.pathname}`
}

function recordUrl(
  store: ScanStore,
  scanId: number,
  scope: Scope,
  raw: string,
  method: string,
  status: number | null,
  tool: UrlAsset['tool']
): void {
  const clean = endpointOf(scope, raw)
  if (clean === null) return
  const detail: UrlAsset = { url: clean, method, status, tool }
  store.recordAsset(scanId, 'url', `${method} ${clean}`, detail)
}

export function plannerProbe(
  store: ScanStore,
  scanId: number,
  guard: Guard,
  fetchImpl?: Fetch
): (request: PlannerProbe, signal: AbortSignal) => Promise<string> {
  return async (request, signal) => {
    const started = Date.now()
    try {
      const result = await curl(request, guard, fetchImpl, signal)
      const output = curlText(result)
      const callId = store.addAttempt({
        scanId,
        nodeId: null,
        tool: 'curl',
        request,
        output,
        error: null,
        durationMs: Date.now() - started
      })
      recordUrl(store, scanId, guard.policy.scope, result.url, result.method, result.status, 'curl')
      return forModel(callId, output)
    } catch (error) {
      store.addAttempt({
        scanId,
        nodeId: null,
        tool: 'curl',
        request,
        output: '',
        error: describeError(error),
        durationMs: Date.now() - started
      })
      throw error
    }
  }
}

function recordTls(ctx: WorkerContext, result: SslscanResult): void {
  const versions = Object.entries(result.versions)
    .filter(([, v]) => v.supported)
    .map(([name]) => name)
  if (!result.handshake && versions.length === 0) return
  const cert = result.handshake?.certificate ?? null
  const detail: TlsAsset = {
    port: result.port,
    versions,
    protocol: result.handshake?.protocol ?? null,
    cipher: result.handshake?.cipher ?? null,
    subject: cert?.subject ?? null,
    issuer: cert?.issuer ?? null,
    validTo: cert?.validTo ?? null,
    daysLeft: cert?.daysLeft ?? null,
    selfSigned: cert?.selfSigned ?? null,
    authorized: result.handshake?.authorized ?? null
  }
  ctx.store.recordAsset(ctx.scanId, 'tls', String(result.port), detail)
}
