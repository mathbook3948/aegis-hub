import type { AegisDb } from '../db'
import { clearApiKey, readLlmSettings, storeApiKey, writeLlmSettings } from '../llm'
import type { HandlerMap } from '../rpc'
import type { Secrets } from '../secrets'

type LlmMethods = 'llm.get' | 'llm.set' | 'llm.setKey' | 'llm.clearKey'

export function llmHandlers(db: AegisDb, secrets: Secrets): Pick<HandlerMap, LlmMethods> {
  return {
    'llm.get': async ({ provider }) => readLlmSettings(db, secrets, provider),
    'llm.set': async ({ provider, model }) => writeLlmSettings(db, secrets, provider, model),
    'llm.setKey': async ({ provider, apiKey }) => storeApiKey(db, secrets, provider, apiKey),
    'llm.clearKey': async ({ provider }) => clearApiKey(db, secrets, provider)
  }
}
