import type { AgentTool } from '@mariozechner/pi-agent-core'
import { Type } from 'typebox'
import type { Fetch } from '../tools/curl'
import { curl } from '../tools/curl'
import { BudgetExhaustedError, type Guard } from '../guard/guard'
import type { ScanStore } from './store'

export interface WorkerContext {
  store: ScanStore
  guard: Guard
  scanId: number
  intentId: number
  fetchImpl?: Fetch
  onBudgetExhausted(): void
}

export interface WorkerOutcome {
  summary: string | null
}

const BODY_FOR_MODEL = 8 * 1024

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
  detail: Type.String({ description: 'Impact and how to fix it.' })
})

const finishParams = Type.Object({
  summary: Type.String({ description: 'What was checked and what was found, in a few sentences.' })
})

export function workerTools(ctx: WorkerContext, outcome: WorkerOutcome): AgentTool[] {
  const curlTool: AgentTool<typeof curlParams> = {
    name: 'curl',
    label: 'curl',
    description:
      'Send one HTTP request to the registered target host, like curl. Requests to any other host are refused. The response body is cut to 8 KiB.',
    parameters: curlParams,
    executionMode: 'sequential',
    execute: async (_id, params, signal) => {
      signal?.throwIfAborted()
      const started = Date.now()
      try {
        const result = await curl(params, ctx.guard, ctx.fetchImpl, signal)
        const body = result.body.slice(0, BODY_FOR_MODEL)
        ctx.store.addAttempt({
          scanId: ctx.scanId,
          nodeId: ctx.intentId,
          tool: 'curl',
          request: params,
          responseExcerpt: `${result.status}\n${body.slice(0, 2048)}`,
          error: null,
          durationMs: result.durationMs
        })
        const text = JSON.stringify({
          ...result,
          body,
          truncated: result.truncated || result.body.length > BODY_FOR_MODEL
        })
        return { content: [{ type: 'text', text }], details: { status: result.status } }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        ctx.store.addAttempt({
          scanId: ctx.scanId,
          nodeId: ctx.intentId,
          tool: 'curl',
          request: params,
          responseExcerpt: '',
          error: message,
          durationMs: Date.now() - started
        })
        if (error instanceof BudgetExhaustedError) ctx.onBudgetExhausted()
        throw error
      }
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
      return { content: [{ type: 'text', text: `finding ${findingId} recorded` }], details: { id: findingId } }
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

  return [curlTool, factTool, findingTool, finishTool] as AgentTool[]
}
