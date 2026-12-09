import { getEnvApiKey, getModels, getProviders, type KnownProvider, type Model } from '@mariozechner/pi-ai'
import type { LlmSettings } from '@shared/api'
import type { AegisDb } from './db'
import type { Secrets } from './secrets'

const DEFAULT_PROVIDER = 'anthropic'
const DEFAULT_MODEL = 'claude-sonnet-4-6'
const MAX_KEY_LENGTH = 4096

export class LlmNotConfiguredError extends Error {}

export interface ResolvedLlm {
  model: Model<string>
  apiKey: string
}

export async function readLlmSettings(db: AegisDb, secrets: Secrets, providerOverride?: string): Promise<LlmSettings> {
  const provider = providerOverride ?? readSetting(db, 'llm.provider') ?? DEFAULT_PROVIDER
  const models = modelsOf(provider)
  const saved = readSetting(db, 'llm.model')
  const model =
    models.find((m) => m.id === saved)?.id ?? models.find((m) => m.id === DEFAULT_MODEL)?.id ?? models[0]?.id
  const keySource = readSetting(db, keySetting(provider)) ? 'stored' : getEnvApiKey(provider) ? 'env' : null
  return {
    provider,
    model: model ?? '',
    apiKeyFound: keySource !== null,
    keySource,
    keyStorage: await secrets.status(),
    providers: getProviders(),
    models: models.map((m) => ({ id: m.id, name: m.name }))
  }
}

export async function writeLlmSettings(
  db: AegisDb,
  secrets: Secrets,
  provider: string,
  model: string
): Promise<LlmSettings> {
  if (!modelsOf(provider).some((m) => m.id === model)) {
    throw new LlmNotConfiguredError(`unknown model ${model} for provider ${provider}`)
  }
  writeSetting(db, 'llm.provider', provider)
  writeSetting(db, 'llm.model', model)
  return readLlmSettings(db, secrets)
}

export async function storeApiKey(
  db: AegisDb,
  secrets: Secrets,
  provider: string,
  apiKey: string
): Promise<LlmSettings> {
  knownProvider(provider)
  const key = apiKey.trim()
  if (!key) throw new LlmNotConfiguredError('the API key is empty')
  if (key.length > MAX_KEY_LENGTH) throw new LlmNotConfiguredError('the API key is too long')
  if ((await secrets.status()) === 'unavailable') {
    throw new LlmNotConfiguredError('this system cannot encrypt the key: set the environment variable instead')
  }
  writeSetting(db, keySetting(provider), await secrets.encrypt(key))
  return readLlmSettings(db, secrets, provider)
}

export async function clearApiKey(db: AegisDb, secrets: Secrets, provider: string): Promise<LlmSettings> {
  knownProvider(provider)
  db.prepare('DELETE FROM setting WHERE key = ?').run(keySetting(provider))
  return readLlmSettings(db, secrets, provider)
}

export async function resolveLlm(db: AegisDb, secrets: Secrets): Promise<ResolvedLlm> {
  const provider = readSetting(db, 'llm.provider') ?? DEFAULT_PROVIDER
  const settings = await readLlmSettings(db, secrets, provider)
  const model = modelsOf(provider).find((m) => m.id === settings.model)
  if (!model) throw new LlmNotConfiguredError(`no model is selected for provider ${provider}`)
  return { model, apiKey: await apiKeyFor(db, secrets, provider) }
}

async function apiKeyFor(db: AegisDb, secrets: Secrets, provider: string): Promise<string> {
  const stored = readSetting(db, keySetting(provider))
  if (stored) {
    try {
      return await secrets.decrypt(stored)
    } catch {
      throw new LlmNotConfiguredError(`the saved API key for ${provider} cannot be decrypted: enter it again`)
    }
  }
  const fromEnv = getEnvApiKey(provider)
  if (fromEnv) return fromEnv
  throw new LlmNotConfiguredError(`no API key for ${provider}: enter it in the Model card`)
}

function keySetting(provider: string): string {
  return `llm.key.${provider}`
}

function knownProvider(provider: string): void {
  if (!(getProviders() as string[]).includes(provider)) throw new LlmNotConfiguredError(`unknown provider ${provider}`)
}

function modelsOf(provider: string): Model<string>[] {
  if (!(getProviders() as string[]).includes(provider)) return []
  return getModels(provider as KnownProvider) as Model<string>[]
}

function readSetting(db: AegisDb, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value
}

function writeSetting(db: AegisDb, key: string, value: string): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value)
}
