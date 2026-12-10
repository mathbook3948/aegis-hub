import type { AgentTool } from '@mariozechner/pi-agent-core'
import { Type } from 'typebox'
import type { Fetch } from '../tools/curl'
import { curl } from '../tools/curl'
import { COMMON_PORTS, MAX_PORTS, nmap, type PortProbe } from '../tools/nmap'
import { sslscan, type SslscanResult, type TlsProbe } from '../tools/sslscan'
import { MAX_ACTIONS, playwright } from '../tools/playwright'
import type { Browse } from '../browser'
import { BudgetExhaustedError, type Guard } from '../guard/guard'
import type { ScanStore } from './store'
import { addVerifyIntent } from './verify'
import { AppError, englishText } from '@shared/i18n/errors'
import { isAppMessage, message } from '@shared/i18n/messages'
import type { TlsAsset, UrlAsset } from '@shared/api'
import { inScope } from '@shared/scope'
import {
  curlText,
  forModel,
  GREP_MATCHES,
  grepOutput,
  MAX_CONTEXT,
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
  onBudgetExhausted(): void
}

export interface WorkerOutcome {
  summary: string | null
  wrappingUp: boolean
}

const MAX_VERDICT_TEXT = 8000

const curlParams = Type.Object({
  url: Type.String({ description: 'Absolute http or https URL inside the authorized scope.' }),
  method: Type.Optional(Type.String({ description: 'GET, HEAD, OPTIONS or POST. Defaults to GET.' })),
  headers: Type.Optional(Type.Record(Type.String(), Type.String())),
  body: Type.Optional(Type.String()),
  followRedirects: Type.Optional(
    Type.Boolean({ description: 'Follow redirects that stay inside the scope. Defaults to true.' })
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
        Type.Object({ type: Type.Literal('fill'), selector: Type.String(), value: Type.String() })
      ]),
      { maxItems: MAX_ACTIONS, description: 'CSS selector actions run in order after the page loads.' }
    )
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

const finishParams = Type.Object({
  summary: Type.String({ description: 'One sentence on what you did and which facts you wrote back.' })
})

export function workerTools(ctx: WorkerContext, outcome: WorkerOutcome): AgentTool[] {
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

  function exhausted<T extends { budgetExhausted: boolean }>(result: T): T {
    if (result.budgetExhausted) ctx.onBudgetExhausted()
    return result
  }

  const curlTool: AgentTool<typeof curlParams> = {
    name: 'curl',
    label: 'curl',
    description:
      'Send one HTTP request inside the authorized scope, like curl -i. Requests outside it are refused. Returns the status line, the headers and the body as text.',
    parameters: curlParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const { result, text } = await recorded(
        'curl',
        params,
        signal,
        () => curl(params, ctx.guard, ctx.fetchImpl, signal),
        curlText
      )
      recordUrl(ctx, result.url, result.method, result.status, 'curl')
      return { content: [{ type: 'text', text }], details: { status: result.status } }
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
      'Open a page inside the authorized scope in a headless browser, optionally click or fill elements, and return the rendered text, links, forms, console messages and the requests the page tried. Requests outside the scope are blocked. Every request the page makes counts against the rate limit.',
    parameters: playwrightParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const browse = ctx.browse
      if (!browse) throw new AppError(message('tool.browser_unavailable'))
      const { result, text } = await recorded(
        'playwright',
        params,
        signal,
        async () => exhausted(await playwright(params, ctx.guard, browse, signal)),
        playwrightText
      )
      if (result.finalUrl) recordUrl(ctx, result.finalUrl, 'GET', result.status, 'playwright')
      return { content: [{ type: 'text', text }], details: { status: result.status } }
    }
  }

  const readOutputTool: AgentTool<typeof readOutputParams> = {
    name: 'read_output',
    label: 'Read output',
    description:
      'Read the full saved output of an earlier curl, nmap, sslscan or playwright call by line range, with line numbers. Use it when a result was cut. It sends no request to the target.',
    parameters: readOutputParams,
    execute: async (_id, params) => {
      const output = ctx.store.toolOutput(ctx.scanId, params.call_id)
      return {
        content: [{ type: 'text', text: readOutput(params.call_id, output, params.offset, params.limit) }],
        details: {}
      }
    }
  }

  const grepOutputTool: AgentTool<typeof grepOutputParams> = {
    name: 'grep_output',
    label: 'Search output',
    description:
      'Search the full saved output of an earlier curl, nmap, sslscan or playwright call with a regular expression, like grep -n. Returns the matching lines with their line numbers; read around them with read_output. It sends no request to the target.',
    parameters: grepOutputParams,
    execute: async (_id, params) => {
      const output = ctx.store.toolOutput(ctx.scanId, params.call_id)
      const text = grepOutput(params.call_id, output, {
        pattern: params.pattern,
        ignoreCase: params.ignore_case,
        context: params.context,
        headLimit: params.head_limit,
        offset: params.offset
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
      'Record a confirmed vulnerability with its PoC. Use it only when you actually triggered it in this run and have reproducible evidence (the request and response or tool output). Every finding gets an automatic re-test.',
    parameters: findingParams,
    execute: async (_id, params) => {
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
          urls: [...new Set((params.urls ?? []).flatMap((raw) => endpointOf(ctx, raw) ?? []))]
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
    nmapTool,
    sslscanTool,
    playwrightTool,
    readOutputTool,
    grepOutputTool,
    factTool,
    record,
    finishTool
  ] as AgentTool[]
}

function pretty(result: object): string {
  return JSON.stringify(result, null, 2)
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return isAppMessage(error) ? englishText(error) : String(error)
}

function endpointOf(ctx: WorkerContext, raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (!inScope(url, ctx.guard.policy.scope)) return null
  return `${url.origin}${url.pathname}`
}

function recordUrl(
  ctx: WorkerContext,
  raw: string,
  method: string,
  status: number | null,
  tool: UrlAsset['tool']
): void {
  const clean = endpointOf(ctx, raw)
  if (clean === null) return
  const detail: UrlAsset = { url: clean, method, status, tool }
  ctx.store.recordAsset(ctx.scanId, 'url', `${method} ${clean}`, detail)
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
