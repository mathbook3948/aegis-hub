import { getEnvApiKey, getModels, getProviders, type KnownProvider, type Model } from '@mariozechner/pi-ai'
import type { LlmSettings } from '@shared/api'
import type { AegisDb } from './db'

const DEFAULT_PROVIDER = 'anthropic'
const DEFAULT_MODEL = 'claude-sonnet-4-6'

export class LlmNotConfiguredError extends Error {}

export interface ResolvedLlm {
  model: Model<string>
  apiKey: string
}

export function readLlmSettings(db: AegisDb, providerOverride?: string): LlmSettings {
  const provider = providerOverride ?? readSetting(db, 'llm.provider') ?? DEFAULT_PROVIDER
  const models = modelsOf(provider)
  const saved = readSetting(db, 'llm.model')
  const model =
    models.find((m) => m.id === saved)?.id ?? models.find((m) => m.id === DEFAULT_MODEL)?.id ?? models[0]?.id
  return {
    provider,
    model: model ?? '',
    apiKeyFound: Boolean(getEnvApiKey(provider)),
    providers: getProviders(),
    models: models.map((m) => ({ id: m.id, name: m.name }))
  }
}

export function writeLlmSettings(db: AegisDb, provider: string, model: string): LlmSettings {
  if (!modelsOf(provider).some((m) => m.id === model)) {
    throw new LlmNotConfiguredError(`unknown model ${model} for provider ${provider}`)
  }
  const upsert = db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
  upsert.run('llm.provider', provider)
  upsert.run('llm.model', model)
  return readLlmSettings(db)
}

export function resolveLlm(db: AegisDb): ResolvedLlm {
  const settings = readLlmSettings(db)
  const model = modelsOf(settings.provider).find((m) => m.id === settings.model)
  if (!model) throw new LlmNotConfiguredError(`no model is selected for provider ${settings.provider}`)
  const apiKey = getEnvApiKey(settings.provider)
  if (!apiKey) {
    throw new LlmNotConfiguredError(
      `no API key for ${settings.provider}: set its API key environment variable and restart the app`
    )
  }
  return { model, apiKey }
}

function modelsOf(provider: string): Model<string>[] {
  if (!(getProviders() as string[]).includes(provider)) return []
  return getModels(provider as KnownProvider) as Model<string>[]
}

function readSetting(db: AegisDb, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value
}
