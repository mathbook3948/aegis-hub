import type { AegisDb } from '../db'
import { checkLlm, clearApiKey, readLlmSettings, storeApiKey, writeLlmSettings } from '../llm'
import type { HandlerMap } from '../rpc'
import type { Secrets } from '../secrets'

type LlmMethods = 'llm.get' | 'llm.set' | 'llm.setKey' | 'llm.clearKey' | 'llm.check'

export function llmHandlers(db: AegisDb, secrets: Secrets): Pick<HandlerMap, LlmMethods> {
  return {
    'llm.get': async ({ provider }) => readLlmSettings(db, secrets, provider),
    'llm.set': async ({ provider, model, baseUrl }) => writeLlmSettings(db, secrets, provider, model, baseUrl),
    'llm.setKey': async ({ provider, apiKey }) => storeApiKey(db, secrets, provider, apiKey),
    'llm.clearKey': async ({ provider }) => clearApiKey(db, secrets, provider),
    'llm.check': async (request) => checkLlm(db, secrets, request)
  }
}
