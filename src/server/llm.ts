import {
  completeSimple,
  getEnvApiKey,
  getModels,
  getProviders,
  type KnownProvider,
  type Model
} from '@mariozechner/pi-ai'
import { CUSTOM_PROVIDER, type LlmCheck, type LlmCheckRequest, type LlmSettings } from '@shared/api'
import type { AegisDb } from './db'
import { SecretTimeoutError, type Secrets } from './secrets'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

const DEFAULT_PROVIDER = 'anthropic'
const PREFERRED_MODELS: Record<string, string> = {
  anthropic: 'claude-sonnet-4-6',
  openai: 'gpt-5.5',
  google: 'gemini-3.1-pro-preview',
  xai: 'grok-4.3',
  deepseek: 'deepseek-v4-pro'
}
const CHECK_TIMEOUT_MS = 30_000
const MAX_KEY_LENGTH = 4096
const MAX_FIELD_LENGTH = 512
const MIN_HINT_KEY_LENGTH = 12
const KEYLESS = 'not-needed'
const CUSTOM_CONTEXT_WINDOW = 128_000
const CUSTOM_MAX_TOKENS = 8192

export class LlmNotConfiguredError extends AppError {}

export interface ResolvedLlm {
  model: Model<string>
  apiKey: string
}

export async function readLlmSettings(db: AegisDb, secrets: Secrets, providerOverride?: string): Promise<LlmSettings> {
  const provider = providerOverride ?? readSetting(db, 'llm.provider') ?? DEFAULT_PROVIDER
  const custom = provider === CUSTOM_PROVIDER
  const models = modelsOf(provider)
  const model = custom
    ? readSetting(db, 'llm.custom.model')
    : pickModel(provider, models, readSetting(db, 'llm.model'))?.id
  const keySource = readSetting(db, keySetting(provider)) ? 'stored' : getEnvApiKey(provider) ? 'env' : null
  return {
    provider,
    model: model ?? '',
    baseUrl: custom ? (readSetting(db, 'llm.custom.baseUrl') ?? '') : '',
    apiKeyFound: keySource !== null,
    keySource,
    keyHint: keySource === 'stored' ? (readSetting(db, hintSetting(provider)) ?? null) : null,
    keyStorage: await secrets.status(),
    providers: allProviders(),
    models: models.map((m) => ({ id: m.id, name: m.name }))
  }
}

export async function writeLlmSettings(
  db: AegisDb,
  secrets: Secrets,
  provider: string,
  model: string,
  baseUrl?: string
): Promise<LlmSettings> {
  if (provider === CUSTOM_PROVIDER) {
    const url = parseBaseUrl(baseUrl ?? '')
    const name = parseField(model, 'model')
    writeSetting(db, 'llm.custom.baseUrl', url)
    writeSetting(db, 'llm.custom.model', name)
    writeSetting(db, 'llm.provider', provider)
    return readLlmSettings(db, secrets)
  }
  if (!modelsOf(provider).some((m) => m.id === model)) {
    throw new LlmNotConfiguredError(message('llm.unknown_model', { provider, model }))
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
  if (!key) throw new LlmNotConfiguredError(message('llm.key_empty'))
  if (key.length > MAX_KEY_LENGTH) throw new LlmNotConfiguredError(message('llm.key_too_long'))
  if ((await secrets.status()) === 'unavailable') {
    throw new LlmNotConfiguredError(message('llm.cannot_encrypt'))
  }
  writeSetting(db, keySetting(provider), await secrets.encrypt(key))
  if (key.length >= MIN_HINT_KEY_LENGTH) writeSetting(db, hintSetting(provider), key.slice(-4))
  else db.prepare('DELETE FROM setting WHERE key = ?').run(hintSetting(provider))
  return readLlmSettings(db, secrets, provider)
}

export async function clearApiKey(db: AegisDb, secrets: Secrets, provider: string): Promise<LlmSettings> {
  knownProvider(provider)
  db.prepare('DELETE FROM setting WHERE key IN (?, ?)').run(keySetting(provider), hintSetting(provider))
  return readLlmSettings(db, secrets, provider)
}

export async function resolveLlm(db: AegisDb, secrets: Secrets): Promise<ResolvedLlm> {
  const provider = readSetting(db, 'llm.provider') ?? DEFAULT_PROVIDER
  if (provider === CUSTOM_PROVIDER) return resolveCustom(db, secrets)
  const model = pickModel(provider, modelsOf(provider), readSetting(db, 'llm.model'))
  if (!model) throw new LlmNotConfiguredError(message('llm.no_model', { provider }))
  return { model, apiKey: await apiKeyFor(db, secrets, provider) }
}

export async function checkLlm(db: AegisDb, secrets: Secrets, request: LlmCheckRequest): Promise<LlmCheck> {
  const started = Date.now()
  try {
    const { model, apiKey } = await draftLlm(db, secrets, request)
    const reply = await completeSimple(
      model,
      { messages: [{ role: 'user', content: 'Reply with the single word OK.', timestamp: Date.now() }] },
      { apiKey, maxTokens: 16, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) }
    )
    if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
      return { ok: false, error: message('llm.check_failed', { detail: reply.errorMessage ?? reply.stopReason }) }
    }
    return { ok: true, ms: Date.now() - started }
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.detail }
    return {
      ok: false,
      error: message('llm.check_failed', { detail: error instanceof Error ? error.message : String(error) })
    }
  }
}

async function draftLlm(db: AegisDb, secrets: Secrets, request: LlmCheckRequest): Promise<ResolvedLlm> {
  const typed = request.apiKey?.trim()
  if (request.provider === CUSTOM_PROVIDER) {
    const model = customModel(parseBaseUrl(request.baseUrl ?? ''), parseField(request.model, 'model'))
    return { model, apiKey: typed || ((await storedKey(db, secrets, CUSTOM_PROVIDER)) ?? KEYLESS) }
  }
  knownProvider(request.provider)
  const model = modelsOf(request.provider).find((m) => m.id === request.model)
  if (!model)
    throw new LlmNotConfiguredError(message('llm.unknown_model', { provider: request.provider, model: request.model }))
  return { model, apiKey: typed || (await apiKeyFor(db, secrets, request.provider)) }
}

async function resolveCustom(db: AegisDb, secrets: Secrets): Promise<ResolvedLlm> {
  const baseUrl = readSetting(db, 'llm.custom.baseUrl')
  const id = readSetting(db, 'llm.custom.model')
  if (!baseUrl || !id) {
    throw new LlmNotConfiguredError(message('llm.custom_incomplete'))
  }
  return { model: customModel(baseUrl, id), apiKey: (await storedKey(db, secrets, CUSTOM_PROVIDER)) ?? KEYLESS }
}

function customModel(baseUrl: string, id: string): Model<'openai-completions'> {
  return {
    id,
    name: id,
    api: 'openai-completions',
    provider: CUSTOM_PROVIDER,
    baseUrl,
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: CUSTOM_CONTEXT_WINDOW,
    maxTokens: CUSTOM_MAX_TOKENS
  }
}

function parseBaseUrl(raw: string): string {
  const text = parseField(raw, 'base_url')
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new LlmNotConfiguredError(message('llm.bad_base_url', { value: text }))
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new LlmNotConfiguredError(message('llm.base_url_protocol'))
  }
  if (url.username || url.password) {
    throw new LlmNotConfiguredError(message('llm.base_url_credentials'))
  }
  return url.href.replace(/\/+$/, '')
}

function parseField(raw: string, what: 'model' | 'base_url'): string {
  const text = raw.trim()
  if (!text) throw new LlmNotConfiguredError(message('llm.field_empty', { field: what }))
  if (text.length > MAX_FIELD_LENGTH) throw new LlmNotConfiguredError(message('llm.field_too_long', { field: what }))
  return text
}

async function apiKeyFor(db: AegisDb, secrets: Secrets, provider: string): Promise<string> {
  const stored = await storedKey(db, secrets, provider)
  if (stored) return stored
  const fromEnv = getEnvApiKey(provider)
  if (fromEnv) return fromEnv
  throw new LlmNotConfiguredError(message('llm.no_key', { provider }))
}

async function storedKey(db: AegisDb, secrets: Secrets, provider: string): Promise<string | undefined> {
  const stored = readSetting(db, keySetting(provider))
  if (stored) {
    let decrypted
    try {
      decrypted = await secrets.decrypt(stored)
    } catch (error) {
      if (error instanceof SecretTimeoutError) throw error
      throw new LlmNotConfiguredError(message('llm.key_unreadable', { provider }))
    }
    if (decrypted.reencrypt) writeSetting(db, keySetting(provider), await secrets.encrypt(decrypted.text))
    return decrypted.text
  }
  return undefined
}

function pickModel(provider: string, models: Model<string>[], saved: string | undefined): Model<string> | undefined {
  return models.find((m) => m.id === saved) ?? models.find((m) => m.id === PREFERRED_MODELS[provider]) ?? models[0]
}

function hintSetting(provider: string): string {
  return `llm.keyhint.${provider}`
}

function keySetting(provider: string): string {
  return `llm.key.${provider}`
}

function allProviders(): string[] {
  return [...getProviders(), CUSTOM_PROVIDER]
}

function knownProvider(provider: string): void {
  if (!allProviders().includes(provider)) throw new LlmNotConfiguredError(message('llm.unknown_provider', { provider }))
}

function modelsOf(provider: string): Model<string>[] {
  if (!(getProviders() as string[]).includes(provider)) return []
  const models = getModels(provider as KnownProvider) as Model<string>[]
  return [...models].sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }))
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
