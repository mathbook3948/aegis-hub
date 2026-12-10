import type { StreamFn } from '@mariozechner/pi-agent-core'
import {
  type AssistantMessage,
  type AssistantMessageEvent,
  type AssistantMessageEventStream,
  createAssistantMessageEventStream,
  streamSimple
} from '@mariozechner/pi-ai'
import type { ResolvedLlm } from './llm'

export const COOLDOWN_MS = 60_000

export interface LlmChain {
  stream: StreamFn
  connection: () => string
  links: readonly ResolvedLlm[]
}

const coolUntil = new WeakMap<ResolvedLlm, number>()

const startsOutput = (event: AssistantMessageEvent) =>
  event.type === 'toolcall_start' ||
  ((event.type === 'text_delta' || event.type === 'thinking_delta') && event.delta !== '')

function failureMessage(link: ResolvedLlm, error: unknown): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    api: link.model.api,
    provider: link.model.provider,
    model: link.model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
    },
    stopReason: 'error',
    errorMessage: error instanceof Error ? error.message : String(error),
    timestamp: Date.now()
  }
}

type Attempt = { kind: 'failed' } | { kind: 'done' }

export function llmChain(llm: ResolvedLlm, now: () => number = Date.now): LlmChain {
  const links = [llm, ...(llm.fallbacks ?? [])]
  let active = 0

  const order = () => {
    const all = links.map((_, i) => i)
    const ready = all.filter((i) => (coolUntil.get(links[i]) ?? 0) <= now())
    return [...ready, ...all.filter((i) => !ready.includes(i))]
  }

  const attempt = async (
    out: AssistantMessageEventStream,
    index: number,
    last: boolean,
    args: Parameters<StreamFn>
  ): Promise<Attempt> => {
    const [, context, options] = args
    const link = links[index]
    const aborted = () => options?.signal?.aborted === true
    const held: AssistantMessageEvent[] = []
    let live = false
    const goLive = () => {
      live = true
      active = index
      for (const h of held) out.push(h)
    }
    try {
      const inner = streamSimple(link.model, context, {
        ...options,
        apiKey: link.apiKey,
        ...(link.temperature === undefined ? {} : { temperature: link.temperature })
      })
      for await (const event of inner) {
        if (!live && event.type === 'error' && event.reason === 'error' && !last && !aborted())
          return { kind: 'failed' }
        if (!live && !startsOutput(event) && event.type !== 'done' && event.type !== 'error') {
          held.push(event)
          continue
        }
        if (!live) goLive()
        out.push(event)
      }
      if (!live) goLive()
      out.end(await inner.result())
      return { kind: 'done' }
    } catch (error) {
      if (!live && !last && !aborted()) return { kind: 'failed' }
      active = index
      const failure = failureMessage(link, error)
      out.push({ type: 'error', reason: aborted() ? 'aborted' : 'error', error: failure })
      out.end(failure)
      return { kind: 'done' }
    }
  }

  const stream: StreamFn = (...args) => {
    const out = createAssistantMessageEventStream()
    const tries = order()
    void (async () => {
      for (const [n, index] of tries.entries()) {
        const result = await attempt(out, index, n === tries.length - 1, args)
        if (result.kind === 'done') return
        coolUntil.set(links[index], now() + COOLDOWN_MS)
      }
    })()
    return out
  }

  return { stream, connection: () => links[active].connection ?? '', links }
}
