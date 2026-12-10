import { fauxAssistantMessage, registerFauxProvider } from '@mariozechner/pi-ai'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { COOLDOWN_MS, llmChain } from './llm-chain'

let faux: ReturnType<typeof registerFauxProvider>

beforeEach(() => {
  faux = registerFauxProvider({ models: [{ id: 'primary' }, { id: 'backup' }] })
})

afterEach(() => {
  faux.unregister()
})

const context = { messages: [{ role: 'user' as const, content: 'hi', timestamp: 0 }] }
const failure = () => fauxAssistantMessage('', { stopReason: 'error', errorMessage: 'rate limited' })

function chain(now: () => number) {
  const primary = { connection: 'Primary', model: faux.getModel('primary') ?? faux.getModel(), apiKey: 'a' }
  const backup = { connection: 'Backup', model: faux.getModel('backup') ?? faux.getModel(), apiKey: 'b' }
  return llmChain({ ...primary, fallbacks: [backup] }, now)
}

const ask = async (c: ReturnType<typeof chain>) => (await c.stream(c.links[0].model, context, {})).result()

describe('model fallback chain', () => {
  test('moves to the next connection when one fails before answering, then rests it', async () => {
    let clock = 0
    const c = chain(() => clock)
    const seen: string[] = []
    faux.setResponses([
      failure(),
      (_ctx, _opts, _state, model) => {
        seen.push(model.id)
        return fauxAssistantMessage('from backup')
      },
      (_ctx, _opts, _state, model) => {
        seen.push(model.id)
        return fauxAssistantMessage('still backup')
      },
      (_ctx, _opts, _state, model) => {
        seen.push(model.id)
        return fauxAssistantMessage('primary again')
      }
    ])
    const first = await ask(c)
    expect(first.stopReason).toBe('stop')
    expect(c.connection()).toBe('Backup')
    await ask(c)
    clock = COOLDOWN_MS + 1
    await ask(c)
    expect(seen).toEqual(['backup', 'backup', 'primary'])
    expect(c.connection()).toBe('Primary')
  })

  test('returns the last error when every connection fails', async () => {
    const c = chain(() => 0)
    faux.setResponses([failure(), failure()])
    const result = await ask(c)
    expect(result.stopReason).toBe('error')
    expect(result.errorMessage).toBe('rate limited')
  })
})

describe('model fallback chain errors', () => {
  test('a connection that throws before answering also falls back', async () => {
    const broken = { connection: 'Broken', model: { ...faux.getModel(), api: 'no-such-api' }, apiKey: 'x' }
    const backup = { connection: 'Backup', model: faux.getModel(), apiKey: 'b' }
    const c = llmChain({ ...broken, fallbacks: [backup] }, () => 0)
    faux.setResponses([fauxAssistantMessage('ok')])
    const result = await (await c.stream(broken.model, context, {})).result()
    expect(result.stopReason).toBe('stop')
    expect(c.connection()).toBe('Backup')
  })

  test('the only connection throwing ends the stream with an error', async () => {
    const broken = { connection: 'Broken', model: { ...faux.getModel(), api: 'no-such-api' }, apiKey: 'x' }
    const c = llmChain(broken, () => 0)
    const result = await (await c.stream(broken.model, context, {})).result()
    expect(result.stopReason).toBe('error')
  })
})
