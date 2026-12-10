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
}

const BODY_FOR_MODEL = 8 * 1024
const MAX_VERDICT_TEXT = 8000

const curlParams = Type.Object({
  url: Type.String({ description: 'Absolute http or https URL on the registered target host.' }),
  method: Type.Optional(Type.String({ description: 'GET, HEAD, OPTIONS or POST. Defaults to GET.' })),
  headers: Type.Optional(Type.Record(Type.String(), Type.String())),
  body: Type.Optional(Type.String()),
  followRedirects: Type.Optional(Type.Boolean({ description: 'Follow same-host redirects. Defaults to true.' }))
})

const factParams = Type.Object({
  title: Type.String({ description: 'One line stating what was observed.' }),
  detail: Type.Optional(Type.String({ description: 'Evidence such as URLs, headers or response snippets.' }))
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
  evidence: Type.String({ description: 'The request and the part of the response that proves it.' }),
  detail: Type.String({ description: 'Impact and how to fix it.' }),
  basedOn: Type.Optional(
    Type.Array(Type.Integer(), {
      description:
        'Ids of the facts that support this finding, such as facts you recorded with add_fact or facts this check is based on. Pass every one that the finding rests on.'
    })
  )
})

const verificationParams = Type.Object({
  result: Type.Union([Type.Literal('reproduced'), Type.Literal('not_reproduced')]),
  steps: Type.String({ description: 'Numbered steps another tester can follow to reproduce it.' }),
  evidence: Type.String({ description: 'The request sent and the part of the response that shows the result.' })
})

const nmapParams = Type.Object({
  ports: Type.Optional(
    Type.Array(Type.Integer({ minimum: 1, maximum: 65_535 }), {
      maxItems: MAX_PORTS,
      description: `TCP ports to check. Defaults to ${COMMON_PORTS.length} common service ports.`
    })
  )
})

const sslscanParams = Type.Object({
  port: Type.Optional(Type.Integer({ minimum: 1, maximum: 65_535, description: 'TLS port. Defaults to 443.' }))
})

const playwrightParams = Type.Object({
  url: Type.String({ description: 'Absolute http or https URL on the registered target host.' }),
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

const finishParams = Type.Object({
  summary: Type.String({ description: 'What was checked and what was found, in a few sentences.' })
})

export function workerTools(ctx: WorkerContext, outcome: WorkerOutcome): AgentTool[] {
  async function recorded<T>(
    tool: string,
    request: unknown,
    signal: AbortSignal | undefined,
    run: () => Promise<T>,
    excerpt: (result: T) => string
  ): Promise<T> {
    signal?.throwIfAborted()
    const started = Date.now()
    try {
      const result = await run()
      ctx.store.addAttempt({
        scanId: ctx.scanId,
        nodeId: ctx.intentId,
        tool,
        request,
        responseExcerpt: excerpt(result).slice(0, 2048),
        error: null,
        durationMs: Date.now() - started
      })
      return result
    } catch (error) {
      ctx.store.addAttempt({
        scanId: ctx.scanId,
        nodeId: ctx.intentId,
        tool,
        request,
        responseExcerpt: '',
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
      'Send one HTTP request to the registered target host, like curl. Requests to any other host are refused. The response body is cut to 8 KiB.',
    parameters: curlParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const result = await recorded(
        'curl',
        params,
        signal,
        () => curl(params, ctx.guard, ctx.fetchImpl, signal),
        (r) => `${r.status}\n${r.body.slice(0, 2048)}`
      )
      recordUrl(ctx, result.url, result.method, result.status, 'curl')
      const body = result.body.slice(0, BODY_FOR_MODEL)
      const text = JSON.stringify({
        ...result,
        body,
        truncated: result.truncated || result.body.length > BODY_FOR_MODEL
      })
      return { content: [{ type: 'text', text }], details: { status: result.status } }
    }
  }

  const nmapTool: AgentTool<typeof nmapParams> = {
    name: 'nmap',
    label: 'nmap',
    description:
      'TCP connect scan of the registered target host, like nmap -sT. Reports open, closed or filtered ports and the first bytes a service sends. Each port counts as one request against the rate limit.',
    parameters: nmapParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const result = await recorded(
        'nmap',
        params,
        signal,
        async () => exhausted(await nmap(params, ctx.guard, ctx.portProbe, signal)),
        (r) =>
          [
            ...r.ports.filter((p) => p.state === 'open').map((p) => `${p.port} open ${p.banner}`),
            ...(r.stoppedEarly ? [`stopped early: ${r.stoppedEarly}`] : [])
          ].join('\n')
      )
      for (const p of result.ports.filter((port) => port.state === 'open')) {
        ctx.store.recordAsset(ctx.scanId, 'port', String(p.port), { port: p.port, banner: p.banner.slice(0, 200) })
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} }
    }
  }

  const sslscanTool: AgentTool<typeof sslscanParams> = {
    name: 'sslscan',
    label: 'sslscan',
    description:
      'Inspect TLS on one port of the registered target host, like sslscan. Reports the certificate, whether it is trusted, the negotiated cipher and which of TLS 1.0 to 1.3 the server accepts.',
    parameters: sslscanParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const result = await recorded(
        'sslscan',
        params,
        signal,
        async () => exhausted(await sslscan(params, ctx.guard, ctx.tlsProbe, signal)),
        (r) =>
          JSON.stringify({
            versions: r.versions,
            error: r.error,
            protocol: r.handshake?.protocol,
            stoppedEarly: r.stoppedEarly
          })
      )
      recordTls(ctx, result)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} }
    }
  }

  const playwrightTool: AgentTool<typeof playwrightParams> = {
    name: 'playwright',
    label: 'playwright',
    description:
      'Open a page of the registered target host in a headless browser, optionally click or fill elements, and return the rendered text, links, forms, console messages and the requests the page tried. Requests to other hosts are blocked. Every request the page makes counts against the rate limit.',
    parameters: playwrightParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      const browse = ctx.browse
      if (!browse) throw new AppError(message('tool.browser_unavailable'))
      const result = await recorded(
        'playwright',
        params,
        signal,
        async () => exhausted(await playwright(params, ctx.guard, browse, signal)),
        (r) => `${r.status ?? '-'} ${r.finalUrl}\n${r.error ?? ''}\n${r.text.slice(0, 1500)}`
      )
      if (result.finalUrl) recordUrl(ctx, result.finalUrl, 'GET', result.status, 'playwright')
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: { status: result.status } }
    }
  }

  const factTool: AgentTool<typeof factParams> = {
    name: 'add_fact',
    label: 'Add fact',
    description: 'Record something observed about the target that later checks can use.',
    parameters: factParams,
    execute: async (_id, params) => {
      const id = ctx.store.addNode(ctx.scanId, {
        kind: 'fact',
        state: 'confirmed',
        title: params.title,
        detail: params.detail
      })
      ctx.store.link(ctx.intentId, 'yields', id)
      return { content: [{ type: 'text', text: `fact ${id} recorded` }], details: { id } }
    }
  }

  const findingTool: AgentTool<typeof findingParams> = {
    name: 'record_finding',
    label: 'Record finding',
    description: 'Record a vulnerability that the evidence shows. Only record what a response actually proves.',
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
        payload: { severity: params.severity, category: params.category }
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
    description: 'Record whether the finding was reproduced, with the steps and the proving request and response.',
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
    description: 'Call once when this checklist is done.',
    parameters: finishParams,
    execute: async (_id, params) => {
      outcome.summary = params.summary
      return { content: [{ type: 'text', text: 'done' }], details: {}, terminate: true }
    }
  }

  const record = ctx.verifies === null ? findingTool : verificationTool
  return [curlTool, nmapTool, sslscanTool, playwrightTool, factTool, record, finishTool] as AgentTool[]
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return isAppMessage(error) ? englishText(error) : String(error)
}

function recordUrl(
  ctx: WorkerContext,
  raw: string,
  method: string,
  status: number | null,
  tool: UrlAsset['tool']
): void {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== ctx.guard.policy.host) return
  const clean = `${url.origin}${url.pathname}`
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
