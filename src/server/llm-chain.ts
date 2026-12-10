import type { StreamFn } from '@mariozechner/pi-agent-core'
import {
  type AssistantMessage,
  type AssistantMessageEvent,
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

const startsOutput = (event: AssistantMessageEvent) =>
  event.type === 'toolcall_start' ||
  ((event.type === 'text_delta' || event.type === 'thinking_delta') && event.delta !== '')

export function llmChain(llm: ResolvedLlm, now: () => number = Date.now): LlmChain {
  const links = [llm, ...(llm.fallbacks ?? [])]
  const coolUntil = new Map<number, number>()
  let active = 0

  const order = () => {
    const all = links.map((_, i) => i)
    const ready = all.filter((i) => (coolUntil.get(i) ?? 0) <= now())
    return ready.length > 0 ? ready : all
  }

  const stream: StreamFn = (_model, context, options) => {
    const out = createAssistantMessageEventStream()
    const tries = order()
    void (async () => {
      for (const [n, index] of tries.entries()) {
        const link = links[index]
        const last = n === tries.length - 1
        const inner = streamSimple(link.model, context, {
          ...options,
          apiKey: link.apiKey,
          ...(link.temperature === undefined ? {} : { temperature: link.temperature })
        })
        const held: AssistantMessageEvent[] = []
        let live = false
        let failed = false
        for await (const event of inner) {
          if (!live && event.type === 'error' && event.reason === 'error' && !last && !options?.signal?.aborted) {
            failed = true
            break
          }
          if (!live && !startsOutput(event) && event.type !== 'done' && event.type !== 'error') {
            held.push(event)
            continue
          }
          if (!live) {
            live = true
            active = index
            for (const h of held) out.push(h)
          }
          out.push(event)
        }
        if (failed) {
          coolUntil.set(index, now() + COOLDOWN_MS)
          continue
        }
        if (!live) {
          active = index
          for (const h of held) out.push(h)
        }
        out.end(await inner.result())
        return
      }
    })().catch((error: unknown) => {
      const link = links[active]
      const failure: AssistantMessage = {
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
      out.push({ type: 'error', reason: 'error', error: failure })
      out.end(failure)
    })
    return out
  }

  return { stream, connection: () => links[active].connection ?? '', links }
}
